# Agent WhatsApp — vente de pièces détachées (Kapso + Claude)

Agent qui répond 24h/24 sur WhatsApp (API officielle Meta via **Kapso**) en darija, français ou arabe :
identifie le véhicule et la pièce, cherche dans votre fichier de stock, propose jusqu'à 3 choix en boutons,
prend la commande avec récapitulatif à confirmer, l'enregistre et vous prévient sur votre WhatsApp.
Il vous transfère la conversation quand c'est nécessaire.

```
Client WhatsApp ──► Kapso ──webhook──► ce serveur ──► Claude (outils: stock, boutons, commande, transfert)
                    ◄──── API Kapso (messages, boutons) ◄──┘        │
                                                                    ├─► data/orders.csv / orders.json
                                                                    └─► notification WhatsApp au vendeur
```

## 1. Ce que vous devez fournir

| Élément | Où le mettre |
|---|---|
| Nom, adresse, horaires du magasin | `shop.config.json` → `shop` |
| Villes de livraison, prix, délais, livraison gratuite | `shop.config.json` → `delivery` |
| Modes de paiement | `shop.config.json` → `payment_methods` |
| Fichier de stock | `data/stock.xlsx` (ou `.csv`), chemin dans `STOCK_FILE` |
| Clés Kapso et Claude, votre numéro vendeur | `.env` (copier `.env.example`) |

### Format du stock
Première ligne = en-têtes. Colonnes **obligatoires** : `référence`, `désignation`, `prix (MAD)`, `quantité`.
Recommandées : `marque véhicule`, `modèle`, `années` (ex. `2012-2020`, `2015`, `2018+`).
Optionnelles (améliorent les propositions) : `gamme` (origine / adaptable / économique), `marque pièce`, `motorisation`.
Mettez `Toutes` dans *marque véhicule* pour une pièce universelle (batterie, huile…).
Exemple complet : `data/stock.example.csv` (utilisé tant que votre vrai fichier n'est pas en place).

Le fichier est **relu automatiquement** dès qu'il est modifié : mettez-le simplement à jour.
Vérification : `npm run check-stock -- "plaquettes frein" Dacia Logan 2015`

## 2. Installation

```bash
npm install
cp .env.example .env      # puis remplissez les valeurs
npm test                  # tests hors ligne (aucun appel réel)
npm run chat              # discuter avec l'agent dans le terminal (nécessite la clé Claude)
npm start                 # serveur webhook sur le port 3000
```

Node.js 20 ou plus. Une image Docker est fournie (`docker build -t agent-pieces . && docker run --env-file .env -p 3000:3000 -v $PWD/data:/app/data agent-pieces`).
Hébergement possible : VPS, Railway, Render, Fly.io… **le dossier `data/` doit être persistant** (commandes et conversations).

### Clé Claude
Créez une clé API sur console.anthropic.com et mettez-la dans `ANTHROPIC_API_KEY`.
Modèle par défaut : `claude-opus-5-5` avec un effort `low` (réponses rapides adaptées au chat). Réglable avec
`AGENT_MODEL` / `AGENT_EFFORT` (`low`, `medium`, `high`).

### Kapso
1. **WhatsApp → Phone numbers** : connectez le numéro (numéro fourni par Kapso ou votre propre +212…). Copiez son *Phone number ID* dans `KAPSO_PHONE_NUMBER_ID`.
2. **Integrations → API keys** : créez une clé projet → `KAPSO_API_KEY`.
3. **Webhooks** : ajoutez `https://VOTRE-DOMAINE/webhook`, événement `whatsapp.message.received`, et copiez le secret dans `KAPSO_WEBHOOK_SECRET` (signature vérifiée sur chaque appel).
   Le regroupement des messages (« buffering ») de Kapso est accepté mais pas nécessaire : le serveur regroupe déjà les messages envoyés à la suite (`DEBOUNCE_MS`).

## 3. Fonctionnement

1. **Accueil + véhicule** : marque, modèle, année, motorisation, VIN si disponible (mémorisés pour les prochaines visites).
2. **Pièce** : nom (darija traduit en français pour la recherche), référence, ou photo (analysée par Claude).
3. **Stock** : prix et disponibilité viennent **uniquement** du fichier (l'agent n'invente aucun prix).
4. **Choix** : plusieurs pièces → jusqu'à 3 boutons (origine / adaptable / économique).
5. **Commande** : nom, livraison ou retrait, ville/adresse, paiement → récapitulatif calculé par le serveur avec boutons *Confirmer / Modifier / Annuler*.
6. **Confirmation** : le clic sur *Confirmer* est traité directement par le serveur (sans IA) : numéro `CMD-AAAAMMJJ-NNN`, enregistrement dans `data/orders.csv` (ouvrable dans Excel) et `data/orders.json`, message au client, **notification sur votre WhatsApp**.
7. **Transfert à vous** quand : photo à vérifier, compatibilité incertaine, pièce introuvable, demande d'un humain, remise / prix de gros, réclamation, ville hors zones. Vous recevez un résumé avec le lien `wa.me/…` ; le bot se tait pour ce client pendant `HANDOFF_HOURS` heures (12 h par défaut). Répondez au client depuis la boîte de réception Kapso.

### Commandes vendeur
Envoyez-les au numéro du bot **depuis `SELLER_PHONE`** :

| Commande | Effet |
|---|---|
| `#bot 2126XXXXXXXX` | Le bot reprend la conversation avec ce client |
| `#pause 2126XXXXXXXX` | Le bot se tait pour ce client |
| `#stock` | Recharge le stock et affiche le nombre d'articles |

### ⚠️ Règle WhatsApp des 24 h (notifications vendeur)
WhatsApp n'autorise un message libre que si le destinataire a écrit au numéro du bot dans les 24 dernières heures.
Deux solutions pour recevoir toujours les notifications :
- envoyez un message (ex. `#stock`) au bot chaque matin, **ou**
- créez dans Kapso un modèle (template) *Utility* approuvé, ex. `nouvelle_notification` avec le corps `{{1}}`, puis mettez son nom dans `SELLER_NOTIFY_TEMPLATE`. Le serveur l'utilise automatiquement si le texte libre est refusé.
En dernier recours, les notifications échouées sont écrites dans `data/notifications-echouees.log`.

## 4. Structure

| Fichier | Rôle |
|---|---|
| `src/server.js` | Serveur Express, webhook, vérification de signature |
| `src/webhook.js` | Lecture des formats Kapso v2 (et Meta brut) |
| `src/handler.js` | File par client, regroupement, boutons de confirmation, transfert, commandes vendeur |
| `src/agent.js` | Prompt système, outils et boucle Claude |
| `src/stock.js` | Lecture xlsx/csv et recherche tolérante (référence, marque, modèle, année) |
| `src/orders.js` | Calcul livraison/total, enregistrement, notification vendeur |
| `src/kapso.js` | Appels à l'API WhatsApp via Kapso |
| `scripts/chat.js` | Simulateur dans le terminal |

## 5. Points à vérifier au premier branchement
- Le format exact du webhook Kapso (`whatsapp.message.received`, v2) : le parseur accepte le message au format Meta dans `message`, les lots (`data: [...]`) et le format Meta brut. Regardez un premier appel dans les logs Kapso pour confirmer.
- Le téléchargement des photos utilise `message.kapso.media_url` si Kapso le fournit, sinon l'endpoint média de l'API (`GET /{media_id}`) via le proxy Kapso.
- Les conversations sont stockées en JSON dans `data/conversations/` ; pour un gros volume, passez sur une base de données.
