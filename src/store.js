// Stockage simple sur disque (fichiers JSON). Suffisant pour un magasin ;
// remplaçable par une base de données plus tard sans toucher au reste.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const convDir = path.join(config.dataDir, "conversations");
fs.mkdirSync(convDir, { recursive: true });

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

const SESSION_IDLE_MS = 24 * 3600 * 1000; // nouvelle session après 24 h sans message
const SESSION_MAX_MESSAGES = 80; // ou quand l'historique devient trop long

export function newConversation(phone) {
  return {
    phone,
    name: "",
    profile: {}, // infos durables : nom, ville, adresse, véhicule
    messages: [], // historique Claude (format API, ajout uniquement)
    pendingNotes: [], // notes système à joindre au prochain message client
    drafts: {}, // récapitulatifs de commande en attente de confirmation
    status: "bot", // "bot" | "human"
    humanUntil: 0,
    lastActivity: 0,
  };
}

export function loadConversation(phone) {
  const file = path.join(convDir, `${phone}.json`);
  if (!fs.existsSync(file)) return newConversation(phone);
  try {
    return { ...newConversation(phone), ...JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (e) {
    console.error(`[store] conversation ${phone} illisible, on repart à zéro:`, e.message);
    return newConversation(phone);
  }
}

export function saveConversation(conv) {
  writeAtomic(path.join(convDir, `${conv.phone}.json`), JSON.stringify(conv));
}

/**
 * Démarre une nouvelle session (historique vidé) si la précédente est ancienne
 * ou trop longue. Le profil client est conservé et rappelé à Claude.
 */
export function maybeResetSession(conv, now = Date.now()) {
  const idle = conv.lastActivity && now - conv.lastActivity > SESSION_IDLE_MS;
  const tooLong = conv.messages.length > SESSION_MAX_MESSAGES;
  if (idle || tooLong) {
    conv.messages = [];
    conv.drafts = {};
    return true;
  }
  return false;
}

// ── Dédoublonnage des webhooks (Kapso/Meta peuvent renvoyer le même message) ──
const seen = new Map();
export function alreadySeen(id) {
  if (!id) return false;
  if (seen.has(id)) return true;
  seen.set(id, Date.now());
  if (seen.size > 5000) {
    const cutoff = Date.now() - 3600 * 1000;
    for (const [k, t] of seen) if (t < cutoff) seen.delete(k);
  }
  return false;
}
