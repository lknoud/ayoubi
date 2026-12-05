// Client minimal pour l'API WhatsApp Cloud via le proxy Meta de Kapso.
// Le format des messages est celui de l'API officielle Meta (messaging_product: "whatsapp").
import { config } from "./config.js";

const { apiBase, apiKey, phoneNumberId } = config.kapso;

export class KapsoError extends Error {
  constructor(status, body) {
    super(`Kapso ${status}: ${typeof body === "string" ? body : JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
    this.code = body?.error?.code;
  }
}

async function call(pathname, { method = "POST", body } = {}) {
  if (!apiKey || !phoneNumberId) {
    // Mode hors-ligne (tests / simulateur) : on affiche au lieu d'envoyer
    console.log(`[kapso:dry-run] ${method} ${pathname}`, body ? JSON.stringify(body) : "");
    return { dryRun: true };
  }
  const res = await fetch(`${apiBase}${pathname}`, {
    method,
    headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = text;
  }
  if (!res.ok) throw new KapsoError(res.status, data);
  return data;
}

function sendRaw(payload) {
  return call(`/${phoneNumberId}/messages`, {
    body: { messaging_product: "whatsapp", recipient_type: "individual", ...payload },
  });
}

const clip = (s, n) => {
  s = String(s ?? "").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};

/** Découpe un texte long (> 4096 car.) en plusieurs messages. */
export function splitText(text, max = 4000) {
  const parts = [];
  let rest = String(text).trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export async function sendText(to, text) {
  let last;
  for (const part of splitText(text)) {
    last = await sendRaw({ to, type: "text", text: { body: part, preview_url: false } });
  }
  return last;
}

/**
 * Boutons de réponse (max 3, titre max 20 caractères, corps max 1024).
 * @param {{id:string,title:string}[]} buttons
 */
export function sendButtons(to, body, buttons, { header, footer } = {}) {
  const interactive = {
    type: "button",
    body: { text: clip(body, 1024) },
    action: {
      buttons: buttons.slice(0, 3).map((b) => ({
        type: "reply",
        reply: { id: clip(b.id, 256), title: clip(b.title, 20) },
      })),
    },
  };
  if (header) interactive.header = { type: "text", text: clip(header, 60) };
  if (footer) interactive.footer = { text: clip(footer, 60) };
  return sendRaw({ to, type: "interactive", interactive });
}

/** Message modèle (template) — nécessaire pour écrire hors de la fenêtre de 24 h. */
export function sendTemplate(to, name, lang, bodyParams = []) {
  return sendRaw({
    to,
    type: "template",
    template: {
      name,
      language: { code: lang },
      components: bodyParams.length
        ? [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: clip(t, 1000) })) }]
        : [],
    },
  });
}

/** Marque le message comme lu et affiche « en train d'écrire… » (best effort). */
export async function markReadTyping(messageId) {
  try {
    await sendRaw({ status: "read", message_id: messageId, typing_indicator: { type: "text" } });
  } catch (e) {
    console.warn("[kapso] typing indicator:", e.message);
  }
}

/**
 * Télécharge un média reçu. Utilise d'abord l'URL fournie par Kapso dans le webhook,
 * sinon passe par l'endpoint média de l'API Cloud (via le proxy Kapso).
 * @returns {Promise<{data: Buffer, mimeType: string}>}
 */
export async function downloadMedia({ id, url, mimeType }) {
  let mediaUrl = url;
  if (!mediaUrl && id) {
    const meta = await call(`/${id}?phone_number_id=${encodeURIComponent(phoneNumberId)}`, { method: "GET" });
    mediaUrl = meta.url;
    mimeType = mimeType || meta.mime_type;
  }
  if (!mediaUrl) throw new Error("Aucune URL de média disponible");
  // La clé Kapso n'est envoyée qu'aux domaines Kapso, jamais à un hôte tiers
  const host = new URL(mediaUrl).hostname;
  const headers = host === "kapso.ai" || host.endsWith(".kapso.ai") ? { "X-API-Key": apiKey } : {};
  const res = await fetch(mediaUrl, { headers });
  if (!res.ok) throw new Error(`Téléchargement média ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  return { data, mimeType: (mimeType || res.headers.get("content-type") || "image/jpeg").split(";")[0] };
}
