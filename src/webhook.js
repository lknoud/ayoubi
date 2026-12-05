// Vérification de signature et normalisation des webhooks entrants.
// Accepte le format Kapso (événement whatsapp.message.received, v2, éventuellement en lot)
// ainsi que le format brut Meta (entry[].changes[].value.messages[]).
import crypto from "node:crypto";

/** Signature Kapso : HMAC-SHA256 hex du corps brut, en-tête X-Webhook-Signature. */
export function verifySignature(rawBody, headers, secret) {
  if (!secret) return true; // pas de secret configuré → pas de vérification
  const given = String(headers["x-webhook-signature"] || headers["x-hub-signature-256"] || "")
    .replace(/^sha256=/, "")
    .trim();
  if (!given) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(given, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Transforme un message au format Meta en objet simple.
 * @returns {null | {id, from, name, type, text, buttonId, image, timestamp}}
 */
export function normalizeMessage(m, extra = {}) {
  if (!m || !m.from) return null;
  const out = {
    id: m.id,
    from: String(m.from).replace(/\D/g, ""),
    name: extra.name || "",
    type: m.type,
    text: "",
    buttonId: null,
    image: null,
    timestamp: Number(m.timestamp || Date.now() / 1000),
  };
  const kapsoMediaUrl = m.kapso?.media_url || m.kapso?.mediaUrl || null;

  switch (m.type) {
    case "text":
      out.text = m.text?.body || "";
      break;
    case "interactive": {
      const r = m.interactive?.button_reply || m.interactive?.list_reply;
      out.buttonId = r?.id || null;
      out.text = r?.title || "";
      break;
    }
    case "button": // réponse à un bouton de template
      out.buttonId = m.button?.payload || null;
      out.text = m.button?.text || "";
      break;
    case "image":
    case "sticker":
      out.type = "image";
      out.image = { id: m[m.type]?.id, mimeType: m[m.type]?.mime_type, url: kapsoMediaUrl };
      out.text = m.image?.caption || "";
      break;
    case "document":
      out.text = `[Document envoyé : ${m.document?.filename || "fichier"}] ${m.document?.caption || ""}`;
      if (/^image\//.test(m.document?.mime_type || "")) {
        out.type = "image";
        out.image = { id: m.document.id, mimeType: m.document.mime_type, url: kapsoMediaUrl };
      }
      break;
    case "audio":
      out.text = m.kapso?.transcript?.text
        ? `[Message vocal transcrit] ${m.kapso.transcript.text}`
        : "[Le client a envoyé un message vocal]";
      break;
    case "location":
      out.text = `[Localisation] ${m.location?.name || ""} ${m.location?.address || ""} (${m.location?.latitude}, ${m.location?.longitude})`;
      break;
    case "video":
      out.text = "[Le client a envoyé une vidéo]";
      break;
    case "contacts":
      out.text = "[Le client a partagé un contact]";
      break;
    case "reaction":
      return null; // on ignore les réactions emoji
    default:
      out.text = `[Message de type ${m.type}]`;
  }
  return out;
}

/** Extrait tous les messages entrants d'un corps de webhook (Kapso ou Meta). */
export function extractMessages(body) {
  const results = [];
  if (!body || typeof body !== "object") return results;

  // Meta brut
  if (Array.isArray(body.entry)) {
    for (const entry of body.entry) {
      for (const change of entry.changes || []) {
        const v = change.value || {};
        const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
        for (const m of v.messages || []) {
          const n = normalizeMessage(m, { name: names[m.from] });
          if (n) results.push(n);
        }
      }
    }
    return results;
  }

  // Kapso : lot (batch) ou événement unique
  const events = Array.isArray(body.data) ? body.data : [body];
  for (const ev of events) {
    const m = ev.message || ev.data?.message;
    if (!m) continue;
    const direction = m.kapso?.direction || ev.direction;
    if (direction && direction !== "inbound") continue; // ignore nos propres envois
    const name =
      ev.conversation?.contact_name ||
      ev.contact?.profile_name ||
      ev.contact?.name ||
      m.kapso?.contact_name ||
      "";
    const n = normalizeMessage(m, { name });
    if (n) results.push(n);
  }
  return results;
}
