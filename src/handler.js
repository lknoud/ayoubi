// Orchestration : file d'attente par client, regroupement des messages, boutons de
// confirmation, transfert au vendeur et commandes du vendeur.
import { config } from "./config.js";
import { Stock } from "./stock.js";
import { io } from "./io.js";
import { loadConversation, saveConversation, maybeResetSession, alreadySeen } from "./store.js";
import { runAgent, buildUserContent } from "./agent.js";
import { saveOrder, notifySeller, orderNotification } from "./orders.js";

export const stock = new Stock(config.stockFile);

export { io };

const queues = new Map(); // phone → Promise (traitement séquentiel par client)
const buffers = new Map(); // phone → {messages, timer}

/** Point d'entrée pour chaque message entrant normalisé. */
export function onIncoming(msg) {
  if (alreadySeen(msg.id)) return;

  if (config.seller.phone && msg.from === config.seller.phone && msg.text.trim().startsWith("#")) {
    enqueue(msg.from, () => handleSellerCommand(msg));
    return;
  }

  const buf = buffers.get(msg.from) || { messages: [], timer: null };
  buf.messages.push(msg);
  clearTimeout(buf.timer);
  // Un clic sur un bouton est traité tout de suite ; le texte est regroupé quelques secondes
  const delay = msg.buttonId ? 0 : config.debounceMs;
  buf.timer = setTimeout(() => {
    buffers.delete(msg.from);
    enqueue(msg.from, () => handleCustomer(msg.from, buf.messages));
  }, delay);
  buffers.set(msg.from, buf);
}

function enqueue(phone, task) {
  const prev = queues.get(phone) || Promise.resolve();
  const next = prev
    .then(task)
    .catch((e) => console.error(`[handler] ${phone}:`, e))
    .finally(() => {
      if (queues.get(phone) === next) queues.delete(phone);
    });
  queues.set(phone, next);
  return next;
}

/** Attend la fin de tous les traitements (utile pour les tests et le simulateur). */
export async function drain() {
  while (buffers.size || queues.size) {
    await Promise.all([...queues.values()]);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function handoff(conv, reason, summary) {
  conv.status = "human";
  conv.humanUntil = Date.now() + config.handoffHours * 3600 * 1000;
  const p = conv.profile;
  await notifySeller(
    [
      `🙋 *Client à reprendre* (${reason.replace(/_/g, " ")})`,
      `${conv.name || p.name || "Client"} — wa.me/${conv.phone}`,
      p.vehicle ? `Véhicule : ${p.vehicle}${p.vin ? ` (VIN ${p.vin})` : ""}` : "",
      `Résumé : ${summary}`,
      "",
      `Le bot est en pause pour ce client ${config.handoffHours} h. Pour le réactiver : #bot ${conv.phone}`,
    ]
      .filter((l) => l !== "")
      .join("\n"),
  );
}

async function handleCustomer(phone, messages) {
  const conv = loadConversation(phone);
  const last = messages[messages.length - 1];
  if (last.name) conv.name = last.name;

  const now = Date.now();
  // Bot en pause (vendeur humain en charge) : on garde une trace pour plus tard
  if (conv.status === "human") {
    if (now < conv.humanUntil) {
      for (const m of messages) conv.pendingNotes.push(`Message reçu pendant la prise en charge humaine : « ${m.text || "[photo]"} »`);
      conv.pendingNotes = conv.pendingNotes.slice(-20);
      conv.lastActivity = now;
      saveConversation(conv);
      return;
    }
    conv.status = "bot";
    conv.pendingNotes.push("Le vendeur humain a eu la main sur cette conversation ; tu peux reprendre normalement.");
  }

  const newSession = maybeResetSession(conv, now) || conv.messages.length === 0;
  conv.lastActivity = now;
  io.markReadTyping(last.id);

  // ── Boutons de commande : traités sans passer par Claude ──
  const action = messages.find((m) => /^(confirm|edit|cancel):/.test(m.buttonId || ""));
  if (action) {
    const [kind, draftId] = action.buttonId.split(":");
    const draft = conv.drafts?.[draftId];
    if (kind === "confirm") {
      if (!draft) {
        await io.sendText(phone, "Ce récapitulatif n'est plus valable. Dites-moi si vous souhaitez refaire la commande 🙏");
      } else {
        const order = saveOrder(draft);
        conv.drafts = {};
        await io.sendText(
          phone,
          `✅ Commande *${order.order_id}* enregistrée, merci ${order.customer_name} !\n` +
            (order.delivery_mode === "retrait"
              ? `Vous pouvez la retirer au magasin : ${order.address}. Nous vous confirmons quand elle est prête.`
              : `Livraison prévue sous ${order.delivery_delay}. Nous vous appelons avant l'envoi.`) +
            "\nشكرا على ثقتكم 🙏",
        );
        await notifySeller(orderNotification(order));
        conv.pendingNotes.push(`Le client a confirmé la commande ${order.order_id} (total ${order.total} MAD). Elle est enregistrée et le vendeur est notifié.`);
      }
      // Autres messages éventuels du même lot → Claude
      messages = messages.filter((m) => m !== action);
      if (!messages.length) return saveConversation(conv);
    } else if (kind === "cancel") {
      conv.drafts = {};
    }
  }

  // ── Photos : téléchargement pour que Claude puisse les voir ──
  const incoming = [];
  for (const m of messages) {
    const item = { text: m.text, buttonId: m.buttonId };
    if (m.image) {
      try {
        const { data, mimeType } = await io.downloadMedia(m.image);
        const mt = ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mimeType) ? mimeType : "image/jpeg";
        if (data.length < 4.5 * 1024 * 1024) {
          item.imageBlock = { type: "image", source: { type: "base64", media_type: mt, data: data.toString("base64") } };
        } else item.text = `[Photo trop lourde pour être analysée] ${m.text || ""}`;
      } catch (e) {
        console.error("[handler] média:", e.message);
        item.text = `[Le client a envoyé une photo qui n'a pas pu être téléchargée] ${m.text || ""}`;
      }
    }
    incoming.push(item);
  }

  const ctx = {
    conv,
    stock,
    io,
    handoff: (reason, summary) => handoff(conv, reason, summary),
  };

  try {
    const reply = await runAgent(conv, buildUserContent(conv, incoming, { newSession }), ctx);
    if (reply) await io.sendText(phone, reply);
  } catch (e) {
    console.error("[handler] agent:", e);
    await io.sendText(phone, "Désolé, petit souci technique 🙏 Un conseiller va vous répondre rapidement.");
    await handoff(conv, "autre", `Erreur technique de l'assistant (${e.message?.slice(0, 120)}). Dernier message : « ${last.text} »`);
  }
  saveConversation(conv);
}

/**
 * Commandes que le vendeur envoie au numéro du bot depuis SELLER_PHONE :
 *   #bot 2126XXXXXXXX    → réactive le bot pour ce client
 *   #pause 2126XXXXXXXX  → met le bot en pause pour ce client
 *   #stock               → recharge et compte le stock
 */
async function handleSellerCommand(msg) {
  const [cmd, arg] = msg.text.trim().split(/\s+/);
  const phone = (arg || "").replace(/\D/g, "");
  const reply = (t) => io.sendText(msg.from, t);
  switch (cmd.toLowerCase()) {
    case "#bot": {
      if (!phone) return reply("Usage : #bot 2126XXXXXXXX");
      const conv = loadConversation(phone);
      conv.status = "bot";
      conv.humanUntil = 0;
      conv.pendingNotes.push("Le vendeur humain a terminé ; tu reprends la conversation.");
      saveConversation(conv);
      return reply(`🤖 Bot réactivé pour ${phone}`);
    }
    case "#pause": {
      if (!phone) return reply("Usage : #pause 2126XXXXXXXX");
      const conv = loadConversation(phone);
      conv.status = "human";
      conv.humanUntil = Date.now() + config.handoffHours * 3600 * 1000;
      saveConversation(conv);
      return reply(`⏸️ Bot en pause ${config.handoffHours} h pour ${phone}`);
    }
    case "#stock": {
      const items = await stock.ensureLoaded();
      return reply(`📦 ${items.length} articles dans le stock (${items.filter((i) => i.quantity > 0).length} disponibles)`);
    }
    default:
      return reply("Commandes : #bot <numéro>, #pause <numéro>, #stock");
  }
}
