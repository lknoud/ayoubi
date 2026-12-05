import fs from "node:fs";
import path from "node:path";

// Charge .env sans dépendance (Node >= 20.12 a process.loadEnvFile)
if (fs.existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

const env = process.env;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const shopConfigPath = env.SHOP_CONFIG || "./shop.config.json";

export const config = {
  port: Number(env.PORT || 3000),
  dataDir: path.resolve(env.DATA_DIR || "./data"),
  stockFile: path.resolve(env.STOCK_FILE || "./data/stock.xlsx"),
  debounceMs: Number(env.DEBOUNCE_MS ?? 2500),
  handoffHours: Number(env.HANDOFF_HOURS || 12),

  claude: {
    model: env.AGENT_MODEL || "claude-opus-5-5",
    effort: env.AGENT_EFFORT || "low",
  },

  kapso: {
    apiKey: env.KAPSO_API_KEY || "",
    phoneNumberId: env.KAPSO_PHONE_NUMBER_ID || "",
    apiBase: (env.KAPSO_API_BASE || "https://api.kapso.ai/meta/whatsapp/v24.0").replace(/\/+$/, ""),
    webhookSecret: env.KAPSO_WEBHOOK_SECRET || "",
    metaVerifyToken: env.META_VERIFY_TOKEN || "",
  },

  seller: {
    phone: (env.SELLER_PHONE || "").replace(/\D/g, ""),
    template: env.SELLER_NOTIFY_TEMPLATE || "",
    templateLang: env.SELLER_NOTIFY_TEMPLATE_LANG || "fr",
  },

  shop: readJson(shopConfigPath),
};

export const TZ = config.shop.shop?.timezone || "Africa/Casablanca";

export function nowLocal(date = new Date()) {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: TZ,
    dateStyle: "full",
    timeStyle: "short",
  }).format(date);
}
