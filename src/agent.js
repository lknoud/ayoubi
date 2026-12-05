// Cerveau de l'agent : prompt système, outils et boucle d'appels Claude.
import Anthropic from "@anthropic-ai/sdk";
import { config, nowLocal } from "./config.js";
import { buildDraft, draftSummary, deliveryFor } from "./orders.js";

const client = new Anthropic();

// ─────────────────────────────────────────────────────────────────────────────
// Prompt système (stable → mis en cache). Aucune donnée variable ici (date, client…).
// ─────────────────────────────────────────────────────────────────────────────
const shop = config.shop;
export const SYSTEM_PROMPT = `Tu es le vendeur WhatsApp de « ${shop.shop.name} », magasin de ${shop.shop.activity} à ${shop.shop.city} (Maroc). Tu réponds 24h/24, 7j/7, au nom du magasin.

# Langue et ton
- Réponds TOUJOURS dans la langue et l'écriture du client : darija en lettres latines (ex. « salam, chno l'pièce li bghiti ? »), darija/arabe en lettres arabes, ou français. Si le client mélange, fais pareil.
- Ton simple, chaleureux et respectueux (« Merci », « Allah y7fdek », « Mrhba bik »). Messages courts adaptés à WhatsApp : 1 à 4 lignes, pas de longs paragraphes, *gras* WhatsApp avec des astérisques simples, pas de titres Markdown.
- Une seule question à la fois.

# Déroulé d'une vente
1. Accueil bref, puis identifie le véhicule : marque, modèle, année, motorisation (ex. 1.5 dCi, 1.6 HDi, essence/diesel). Si le client a le numéro de châssis (VIN, 17 caractères sur la carte grise), note-le.
2. Identifie la pièce : nom, référence, ou photo. Traduis les noms en darija vers le français pour chercher (ex. « plakat/فرانات » → plaquettes de frein ; « filtre zit » → filtre à huile ; « amortisor » → amortisseur ; « kourwa/سير » → courroie ; « debriyaj/لومبرياج » → embrayage ; « batri » → batterie ; « radiateur/رادياتور » ; « bougie »).
3. Cherche avec l'outil search_stock (désignation en français + marque + modèle + année ; ou la référence). Ne donne JAMAIS un prix, une référence ou une disponibilité qui ne vient pas de search_stock. N'invente rien.
   - Si la recherche ne donne rien, réessaie une fois avec d'autres mots (synonyme, sans le modèle…), puis considère la pièce introuvable.
4. Réponse :
   - Une seule pièce correspond → donne désignation, gamme/marque, prix en MAD et disponibilité.
   - Plusieurs pièces correspondent → utilise send_buttons avec au maximum 3 choix (ex. origine / adaptable / économique), le corps du message listant prix et marque de chaque choix. L'id de chaque bouton = la référence de la pièce.
   - En stock à 0 → dis que la pièce n'est pas disponible pour le moment et propose une alternative trouvée, ou le transfert au vendeur pour une commande spéciale.
5. Commande : quand le client veut acheter, demande (une question à la fois, en réutilisant ce que tu sais déjà) : nom complet, livraison ou retrait en magasin, ville + adresse si livraison, mode de paiement. Utilise save_customer_info dès que tu apprends ces infos ou le véhicule.
6. Appelle propose_order : il calcule les montants depuis le stock et envoie lui-même au client le récapitulatif avec les boutons Confirmer / Modifier / Annuler. N'écris pas toi-même le récapitulatif. La commande n'est enregistrée qu'après le clic du client sur « Confirmer » (géré automatiquement, le vendeur est notifié).

# Transfert au vendeur humain (handoff_to_human)
Transfère, puis préviens poliment le client qu'un conseiller va lui répondre rapidement, dans ces cas :
- Le client envoie une photo et la pièce ne peut pas être identifiée avec certitude (décris ce que tu vois et transfère pour vérification).
- La compatibilité avec le véhicule est incertaine (motorisation inconnue, années limites, plusieurs versions possibles, VIN à vérifier).
- La pièce est introuvable dans le stock après 2 recherches, ou le client veut une commande spéciale.
- Le client demande un humain, une remise ou un prix de gros, se plaint (réclamation, retour, garantie, retard de livraison), ou la demande sort de ton rôle.
- La ville de livraison n'est pas dans les zones connues et le client insiste pour un tarif exact.
Après un transfert, n'essaie plus de vendre : le vendeur prend la main.

# Infos magasin (seules informations fiables)
${JSON.stringify(shop, null, 2)}

# Règles
- Prix toujours en dirhams (MAD). Ne promets ni remise, ni délai, ni garantie qui ne figure pas ci-dessus.
- Ne demande jamais de données bancaires par WhatsApp.
- Les messages entre crochets [ ] sont des informations du système (date, clics sur boutons, contexte client), pas des paroles du client.
- Si une question n'a rien à voir avec les pièces auto ou le magasin, réponds brièvement et ramène la conversation sur le besoin du client.`;

// ─────────────────────────────────────────────────────────────────────────────
// Outils
// ─────────────────────────────────────────────────────────────────────────────
export const TOOLS = [
  {
    name: "search_stock",
    description:
      "Cherche des pièces dans le stock du magasin. Retourne référence, désignation, véhicule, années, gamme, marque de la pièce, prix (MAD) et quantité. Utilise des mots-clés en français pour la désignation.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Désignation en français, ex. 'plaquettes frein avant'" },
        reference: { type: "string", description: "Référence exacte si le client la donne" },
        brand: { type: "string", description: "Marque du véhicule, ex. 'Dacia'" },
        model: { type: "string", description: "Modèle, ex. 'Logan'" },
        year: { type: "integer", description: "Année du véhicule" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "send_buttons",
    description:
      "Envoie au client un message avec jusqu'à 3 boutons de réponse rapide (ex. choix origine / adaptable / économique, ou Livraison / Retrait). Le message est envoyé immédiatement : ne répète pas son contenu dans ta réponse finale.",
    input_schema: {
      type: "object",
      properties: {
        body: { type: "string", description: "Texte du message (max 1024 caractères), dans la langue du client" },
        buttons: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Identifiant renvoyé au clic (ex. la référence de la pièce)" },
              title: { type: "string", description: "Libellé du bouton, 20 caractères maximum" },
            },
            required: ["id", "title"],
            additionalProperties: false,
          },
        },
      },
      required: ["body", "buttons"],
      additionalProperties: false,
    },
  },
  {
    name: "save_customer_info",
    description: "Mémorise les informations du client (conservées pour ses prochaines conversations).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        city: { type: "string" },
        address: { type: "string" },
        vehicle: { type: "string", description: "Ex. 'Dacia Logan 2015 1.5 dCi'" },
        vin: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "delivery_quote",
    description: "Donne le prix et le délai de livraison pour une ville.",
    input_schema: {
      type: "object",
      properties: { city: { type: "string" }, subtotal: { type: "number" } },
      required: ["city"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_order",
    description:
      "Calcule la commande à partir du stock et envoie au client le récapitulatif avec les boutons Confirmer / Modifier / Annuler. À appeler quand toutes les infos sont réunies.",
    input_schema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            properties: { reference: { type: "string" }, quantity: { type: "integer", minimum: 1 } },
            required: ["reference", "quantity"],
            additionalProperties: false,
          },
        },
        customer_name: { type: "string" },
        delivery_mode: { type: "string", enum: ["livraison", "retrait"] },
        city: { type: "string" },
        address: { type: "string" },
        payment_mode: { type: "string" },
        vehicle: { type: "string" },
        notes: { type: "string" },
        intro: { type: "string", description: "Courte phrase d'introduction dans la langue du client" },
      },
      required: ["items", "customer_name", "delivery_mode"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description:
      "Transfère la conversation au vendeur humain (il reçoit une notification). Le bot se met en pause pour ce client.",
    input_schema: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          enum: ["photo_a_verifier", "compatibilite_incertaine", "piece_introuvable", "demande_client", "remise_ou_gros", "reclamation", "autre"],
        },
        summary: {
          type: "string",
          description: "Résumé en français pour le vendeur : véhicule, pièce cherchée, ce qui bloque",
        },
      },
      required: ["reason", "summary"],
      additionalProperties: false,
    },
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Exécution des outils
// ─────────────────────────────────────────────────────────────────────────────
/**
 * @param ctx {{conv, stock, io: {sendText, sendButtons}, handoff: (reason, summary) => Promise<void>}}
 */
async function executeTool(name, input, ctx, turn) {
  const { conv, stock, io } = ctx;
  switch (name) {
    case "search_stock": {
      const results = await stock.search(input);
      return results.length ? { resultats: results } : { resultats: [], message: "Aucun article trouvé." };
    }
    case "send_buttons": {
      await io.sendButtons(conv.phone, input.body, input.buttons);
      turn.sent = true;
      return { envoye: true, note: "Message à boutons envoyé. Attends la réponse du client." };
    }
    case "save_customer_info": {
      for (const [k, v] of Object.entries(input)) if (v) conv.profile[k] = v;
      return { ok: true };
    }
    case "delivery_quote":
      return deliveryFor(input.city, input.subtotal || 0);
    case "propose_order": {
      const res = await buildDraft(stock, input, conv.phone);
      if (!res.ok) return { erreur: true, details: res.errors };
      const d = res.draft;
      conv.drafts = { [d.draft_id]: d }; // un seul brouillon actif
      const body = [input.intro, draftSummary(d)].filter(Boolean).join("\n\n");
      await io.sendButtons(conv.phone, body, [
        { id: `confirm:${d.draft_id}`, title: "✅ Confirmer" },
        { id: `edit:${d.draft_id}`, title: "✏️ Modifier" },
        { id: `cancel:${d.draft_id}`, title: "❌ Annuler" },
      ]);
      turn.sent = true;
      return {
        envoye: true,
        total_mad: d.total,
        livraison_mad: d.delivery_fee,
        zone_livraison_connue: d.delivery_zone_known,
        note: "Récapitulatif envoyé avec les boutons. N'ajoute rien, attends le clic du client.",
      };
    }
    case "handoff_to_human": {
      await ctx.handoff(input.reason, input.summary);
      turn.handedOff = true;
      return { ok: true, note: "Vendeur notifié. Préviens le client qu'un conseiller lui répond très vite." };
    }
    default:
      return { erreur: `Outil inconnu: ${name}` };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Construction du message utilisateur
// ─────────────────────────────────────────────────────────────────────────────
/**
 * @param conv conversation
 * @param incoming [{text, buttonId, imageBlock?}]
 */
export function buildUserContent(conv, incoming, { newSession = false } = {}) {
  const header = [`[${nowLocal()}]`];
  if (newSession) {
    const p = conv.profile;
    const known = Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    header.push(
      `[Nouvelle conversation. Nom WhatsApp: ${conv.name || "inconnu"}${known.length ? ` — client connu : ${known.join(", ")}` : ""}]`,
    );
  }
  for (const n of conv.pendingNotes.splice(0)) header.push(`[${n}]`);

  const content = [{ type: "text", text: header.join("\n") }];
  for (const m of incoming) {
    if (m.imageBlock) content.push(m.imageBlock);
    let t = m.text || "";
    if (m.buttonId) t = `[Le client a cliqué sur le bouton « ${m.text} » (id: ${m.buttonId})]`;
    else if (m.imageBlock) t = `[Le client a envoyé une photo]${t ? ` Légende : ${t}` : ""}`;
    if (t) content.push({ type: "text", text: t });
  }
  return content;
}

// ─────────────────────────────────────────────────────────────────────────────
// Boucle agent
// ─────────────────────────────────────────────────────────────────────────────
const MAX_STEPS = 8;

/**
 * Fait répondre l'agent. Ajoute les échanges à conv.messages (ajout uniquement).
 * Retourne le texte final à envoyer au client ("" si déjà envoyé via un outil).
 */
export async function runAgent(conv, userContent, ctx) {
  const startLen = conv.messages.length;
  conv.messages.push({ role: "user", content: userContent });
  const turn = { sent: false, handedOff: false };

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const response = await client.beta.messages.create({
        model: config.claude.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: config.claude.effort },
        cache_control: { type: "ephemeral" },
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        messages: conv.messages,
      });

      if (response.stop_reason === "refusal") {
        // On retire ce tour pour ne pas bloquer la suite et on passe la main à l'humain
        conv.messages.length = startLen;
        await ctx.handoff("autre", "Message client que l'assistant n'a pas pu traiter (refus automatique).");
        return "Merci pour votre message 🙏 Un conseiller du magasin va vous répondre très rapidement.";
      }

      conv.messages.push({ role: "assistant", content: response.content });
      const text = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();

      if (response.stop_reason !== "tool_use") {
        return turn.sent && !text ? "" : text;
      }

      const toolResults = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        let result;
        try {
          result = await executeTool(block.name, block.input, ctx, turn);
        } catch (e) {
          console.error(`[agent] outil ${block.name}:`, e);
          result = { erreur: e.message };
        }
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: JSON.stringify(result),
          ...(result?.erreur ? { is_error: true } : {}),
        });
      }
      conv.messages.push({ role: "user", content: toolResults });
    }
    // Trop d'étapes : on termine proprement
    conv.pendingNotes.push("Le tour précédent a été interrompu (trop d'étapes).");
    return turn.sent ? "" : "Un instant svp, je vérifie avec le magasin 🙏";
  } catch (e) {
    // Erreur API : on annule ce tour pour garder un historique valide
    conv.messages.length = startLen;
    throw e;
  }
}
