// Calcul des commandes, enregistrement (orders.json + orders.csv) et notification du vendeur.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config, nowLocal, TZ } from "./config.js";
import { normalize } from "./stock.js";
import { io } from "./io.js";

const ordersJson = path.join(config.dataDir, "orders.json");
const ordersCsv = path.join(config.dataDir, "orders.csv");

/** Frais et délai de livraison pour une ville (selon shop.config.json). */
export function deliveryFor(city, subtotal = 0) {
  const d = config.shop.delivery;
  const c = normalize(city);
  const zone = d.zones.find((z) => z.cities.some((x) => normalize(x) === c)) || null;
  const base = zone || d.default;
  const free = d.free_above && subtotal >= d.free_above;
  return { price: free ? 0 : base.price, delay: base.delay, known_zone: !!zone, free };
}

/**
 * Prépare un brouillon de commande. Les prix viennent TOUJOURS du stock, jamais du modèle.
 * @returns {{ok:true, draft} | {ok:false, errors:string[]}}
 */
export async function buildDraft(stock, input, customerPhone) {
  const errors = [];
  const lines = [];
  for (const { reference, quantity } of input.items || []) {
    const item = await stock.findByReference(reference);
    const qty = Math.max(1, Math.floor(Number(quantity) || 1));
    if (!item) {
      errors.push(`Référence inconnue : ${reference}`);
      continue;
    }
    if (item.quantity < qty) {
      errors.push(`Stock insuffisant pour ${item.reference} (${item.designation}) : ${item.quantity} disponible(s)`);
      continue;
    }
    lines.push({
      reference: item.reference,
      designation: item.designation,
      vehicule: [item.brand, item.model].filter(Boolean).join(" "),
      gamme: item.range || "",
      unit_price: item.price,
      quantity: qty,
      total: item.price * qty,
    });
  }
  if (!lines.length) errors.push("Aucun article valide dans la commande.");
  if (!input.customer_name) errors.push("Nom du client manquant.");
  const pickup = input.delivery_mode === "retrait";
  if (!pickup && (!input.city || !input.address)) errors.push("Ville et adresse requises pour une livraison.");
  if (errors.length) return { ok: false, errors };

  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const delivery = pickup ? { price: 0, delay: "retrait en magasin", known_zone: true } : deliveryFor(input.city, subtotal);
  const draft = {
    draft_id: crypto.randomBytes(4).toString("hex"),
    customer_phone: customerPhone,
    customer_name: input.customer_name,
    city: input.city || config.shop.shop.city,
    address: pickup ? config.shop.shop.address : input.address,
    delivery_mode: pickup ? "retrait" : "livraison",
    payment_mode: input.payment_mode || config.shop.payment_methods[0],
    vehicle: input.vehicle || "",
    notes: input.notes || "",
    lines,
    subtotal,
    delivery_fee: delivery.price,
    delivery_delay: delivery.delay,
    delivery_zone_known: delivery.known_zone,
    total: subtotal + delivery.price,
    created_at: Date.now(),
  };
  return { ok: true, draft };
}

const mad = (n) => `${Number(n).toLocaleString("fr-FR")} MAD`;

/** Texte du récapitulatif envoyé au client (en français ; Claude ajoute une phrase dans la langue du client). */
export function draftSummary(d) {
  const lines = d.lines.map((l) => `• ${l.designation}${l.gamme ? ` (${l.gamme})` : ""}\n  Réf ${l.reference} — ${l.quantity} × ${mad(l.unit_price)} = ${mad(l.total)}`);
  return [
    "🧾 *Récapitulatif de votre commande*",
    ...lines,
    "",
    `Sous-total : ${mad(d.subtotal)}`,
    d.delivery_mode === "retrait"
      ? `Retrait en magasin : ${d.address}`
      : `Livraison ${d.city} : ${d.delivery_fee ? mad(d.delivery_fee) : "offerte"} (${d.delivery_delay})`,
    `*Total : ${mad(d.total)}*`,
    "",
    `👤 ${d.customer_name}${d.delivery_mode === "livraison" ? `\n📍 ${d.address}, ${d.city}` : ""}`,
    `💳 ${d.payment_mode}`,
    d.vehicle ? `🚗 ${d.vehicle}` : "",
  ]
    .filter((x) => x !== "")
    .join("\n");
}

function readOrders() {
  try {
    return JSON.parse(fs.readFileSync(ordersJson, "utf8"));
  } catch {
    return [];
  }
}

function csvCell(v) {
  const s = String(v ?? "");
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Enregistre la commande confirmée. Retourne l'objet commande avec son numéro. */
export function saveOrder(draft) {
  const orders = readOrders();
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date()).replace(/-/g, "");
  const seq = orders.filter((o) => o.order_id.includes(day)).length + 1;
  const order = {
    ...draft,
    order_id: `CMD-${day}-${String(seq).padStart(3, "0")}`,
    status: "nouvelle",
    confirmed_at: new Date().toISOString(),
    confirmed_at_local: nowLocal(),
  };
  orders.push(order);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(ordersJson, JSON.stringify(orders, null, 2));

  // CSV (ouvrable dans Excel) : une ligne par article
  const header = "numero;date;client;telephone;ville;adresse;mode;paiement;vehicule;reference;designation;quantite;prix_unitaire;total_ligne;livraison;total_commande\n";
  if (!fs.existsSync(ordersCsv)) fs.writeFileSync(ordersCsv, "﻿" + header);
  const rows = order.lines
    .map((l) =>
      [order.order_id, order.confirmed_at_local, order.customer_name, order.customer_phone, order.city, order.address, order.delivery_mode, order.payment_mode, order.vehicle, l.reference, l.designation, l.quantity, l.unit_price, l.total, order.delivery_fee, order.total]
        .map(csvCell)
        .join(";"),
    )
    .join("\n");
  fs.appendFileSync(ordersCsv, rows + "\n");
  return order;
}

/**
 * Envoie une notification au vendeur. Hors fenêtre de 24 h, WhatsApp refuse le texte libre
 * (erreur 131047) : on bascule alors sur le modèle SELLER_NOTIFY_TEMPLATE s'il est configuré.
 */
export async function notifySeller(text) {
  const to = config.seller.phone;
  if (!to) {
    console.warn("[seller] SELLER_PHONE non configuré — notification:\n" + text);
    return;
  }
  try {
    await io.sendText(to, text);
  } catch (e) {
    console.error("[seller] envoi texte échoué:", e.message);
    if (config.seller.template) {
      try {
        await io.sendTemplate(to, config.seller.template, config.seller.templateLang, [text.replace(/\n+/g, " | ")]);
        return;
      } catch (e2) {
        console.error("[seller] envoi modèle échoué:", e2.message);
      }
    }
    // Dernier recours : journal sur disque
    fs.appendFileSync(path.join(config.dataDir, "notifications-echouees.log"), `${new Date().toISOString()}\n${text}\n\n`);
  }
}

export function orderNotification(o) {
  return [
    `🛒 *Nouvelle commande ${o.order_id}*`,
    `Client : ${o.customer_name} — wa.me/${o.customer_phone}`,
    o.vehicle ? `Véhicule : ${o.vehicle}` : "",
    ...o.lines.map((l) => `• ${l.quantity} × ${l.designation} (réf ${l.reference}) = ${mad(l.total)}`),
    o.delivery_mode === "retrait" ? "Mode : retrait en magasin" : `Livraison : ${o.address}, ${o.city} (${mad(o.delivery_fee)}${o.delivery_zone_known ? "" : " — ville hors zones, tarif à vérifier"})`,
    `Paiement : ${o.payment_mode}`,
    `*Total : ${mad(o.total)}*`,
    o.notes ? `Note : ${o.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
