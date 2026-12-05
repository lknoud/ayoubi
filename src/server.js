import express from "express";
import { config } from "./config.js";
import { verifySignature, extractMessages } from "./webhook.js";
import { onIncoming, stock } from "./handler.js";

const app = express();

// Corps brut conservé pour vérifier la signature HMAC
app.use(express.json({ limit: "5mb", verify: (req, _res, buf) => (req.rawBody = buf) }));

app.get("/health", (_req, res) => res.json({ ok: true }));

// Vérification d'abonnement (uniquement si vous branchez Meta directement)
app.get("/webhook", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && config.kapso.metaVerifyToken && req.query["hub.verify_token"] === config.kapso.metaVerifyToken) {
    return res.send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

app.post("/webhook", (req, res) => {
  if (!verifySignature(req.rawBody || Buffer.from(""), req.headers, config.kapso.webhookSecret)) {
    console.warn("[webhook] signature invalide");
    return res.sendStatus(401);
  }
  // Réponse immédiate (Kapso/Meta attendent un 200 rapide), traitement en arrière-plan
  res.sendStatus(200);
  try {
    const event = req.headers["x-webhook-event"];
    if (event && event !== "whatsapp.message.received") return;
    for (const msg of extractMessages(req.body)) onIncoming(msg);
  } catch (e) {
    console.error("[webhook] traitement:", e);
  }
});

app.listen(config.port, async () => {
  console.log(`Agent WhatsApp « ${config.shop.shop.name} » à l'écoute sur :${config.port} (POST /webhook)`);
  try {
    await stock.ensureLoaded();
  } catch (e) {
    console.error("[stock]", e.message);
  }
  if (!config.kapso.apiKey) console.warn("⚠️  KAPSO_API_KEY absent : les messages seront affichés au lieu d'être envoyés.");
  if (!config.seller.phone) console.warn("⚠️  SELLER_PHONE absent : pas de notification vendeur.");
});
