// Chargement et recherche dans le stock (stock.xlsx ou stock.csv).
// Le fichier est rechargé automatiquement quand il est modifié.
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { parse as parseCsv } from "csv-parse/sync";

// Noms de colonnes acceptés (comparés après normalisation)
const COLUMN_ALIASES = {
  reference: ["reference", "ref", "référence", "code", "code article", "oem"],
  designation: ["designation", "désignation", "libelle", "libellé", "article", "piece", "pièce", "description"],
  brand: ["marque vehicule", "marque véhicule", "marque", "constructeur"],
  model: ["modele", "modèle", "model", "vehicule", "véhicule"],
  years: ["annees", "années", "annee", "année", "years"],
  price: ["prix", "prix (mad)", "prix mad", "prix ttc", "price"],
  quantity: ["quantite", "quantité", "qte", "qté", "stock", "quantity"],
  // Colonnes optionnelles
  range: ["gamme", "qualite", "qualité", "type"],
  partBrand: ["marque piece", "marque pièce", "fabricant", "equipementier", "équipementier"],
  engine: ["motorisation", "moteur", "engine"],
};

const UNIVERSAL = new Set(["toutes", "tous", "universel", "universelle", "toutes marques"]);

export function normalize(s) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9؀-ۿ]+/g, " ")
    .trim();
}

/** Référence sans espaces/tirets/points, pour comparer "04465-0D020" et "044650d020". */
export function compactRef(s) {
  return normalize(s).replace(/\s+/g, "");
}

function mapHeaders(headers) {
  const map = {};
  headers.forEach((h, i) => {
    const n = normalize(h);
    for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
      if (map[key] === undefined && aliases.some((a) => normalize(a) === n)) map[key] = i;
    }
  });
  const missing = ["reference", "designation", "price", "quantity"].filter((k) => map[k] === undefined);
  if (missing.length) {
    throw new Error(
      `Colonnes manquantes dans le fichier stock: ${missing.join(", ")}. En-têtes trouvés: ${headers.join(" | ")}`,
    );
  }
  return map;
}

function toNumber(v) {
  if (typeof v === "number") return v;
  const n = Number(String(v ?? "").replace(/\s/g, "").replace(",", ".").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/** "2010-2015", "2012", "2010+", "depuis 2012", "2008/2014", "" → {from, to} */
export function parseYears(v) {
  const s = String(v ?? "").trim();
  if (!s) return { from: null, to: null };
  const nums = (s.match(/\d{4}/g) || []).map(Number);
  if (nums.length >= 2) return { from: Math.min(...nums), to: Math.max(...nums) };
  if (nums.length === 1) {
    if (/\+|depuis|apres|après|>|-\s*$/i.test(s)) return { from: nums[0], to: null };
    if (/avant|<|^\s*-/i.test(s)) return { from: null, to: nums[0] };
    return { from: nums[0], to: nums[0] };
  }
  return { from: null, to: null };
}

function cellText(v) {
  if (v == null) return "";
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((r) => r.text).join("");
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    if (v instanceof Date) return String(v.getFullYear());
  }
  return String(v);
}

async function readRows(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".csv") {
    let text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
    const firstLine = text.split(/\r?\n/)[0];
    const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
    return parseCsv(text, { delimiter, skip_empty_lines: true, relax_column_count: true });
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = [];
    for (let c = 1; c <= ws.columnCount; c++) values.push(cellText(row.getCell(c).value));
    rows.push(values);
  });
  return rows;
}

export function rowsToItems(rows) {
  if (!rows.length) return [];
  const map = mapHeaders(rows[0].map(cellText));
  const get = (r, k) => (map[k] === undefined ? "" : cellText(r[map[k]]).trim());
  return rows
    .slice(1)
    .map((r) => {
      const item = {
        reference: get(r, "reference"),
        designation: get(r, "designation"),
        brand: get(r, "brand"),
        model: get(r, "model"),
        years: get(r, "years"),
        price: toNumber(get(r, "price")),
        quantity: toNumber(get(r, "quantity")),
        range: get(r, "range"),
        partBrand: get(r, "partBrand"),
        engine: get(r, "engine"),
      };
      const y = parseYears(item.years);
      item._from = y.from;
      item._to = y.to;
      item._ref = compactRef(item.reference);
      item._text = normalize(
        [item.designation, item.brand, item.model, item.range, item.partBrand, item.engine, item.reference].join(" "),
      );
      return item;
    })
    .filter((i) => i.reference || i.designation);
}

export class Stock {
  constructor(file) {
    this.file = file;
    this.items = [];
    this.mtime = 0;
  }

  async ensureLoaded() {
    let stat;
    try {
      stat = fs.statSync(this.file);
    } catch {
      // Repli sur le fichier exemple si le vrai stock n'est pas encore fourni
      const fallback = path.resolve("data/stock.example.csv");
      if (this.file !== fallback && fs.existsSync(fallback)) {
        console.warn(`[stock] ${this.file} introuvable — utilisation de ${fallback}`);
        this.file = fallback;
        return this.ensureLoaded();
      }
      throw new Error(`Fichier stock introuvable: ${this.file}`);
    }
    if (stat.mtimeMs !== this.mtime) {
      this.items = rowsToItems(await readRows(this.file));
      this.mtime = stat.mtimeMs;
      console.log(`[stock] ${this.items.length} articles chargés depuis ${path.basename(this.file)}`);
    }
    return this.items;
  }

  async findByReference(ref) {
    await this.ensureLoaded();
    const r = compactRef(ref);
    return this.items.find((i) => i._ref === r) || null;
  }

  /**
   * Recherche tolérante. Retourne les meilleurs résultats triés par pertinence.
   * @param {{query?:string, reference?:string, brand?:string, model?:string, year?:number, limit?:number}} q
   */
  async search(q) {
    await this.ensureLoaded();
    const limit = Math.min(q.limit || 8, 15);

    if (q.reference) {
      const r = compactRef(q.reference);
      const exact = this.items.filter((i) => i._ref === r || (r.length >= 5 && i._ref.includes(r)));
      if (exact.length) return exact.slice(0, limit).map(publicItem);
    }

    const words = normalize(q.query).split(" ").filter((w) => w.length > 1);
    const brand = normalize(q.brand);
    const model = normalize(q.model);
    const year = q.year ? Number(q.year) : null;

    const scored = [];
    for (const it of this.items) {
      let score = 0;
      if (words.length) {
        let hits = 0;
        for (const w of words) {
          if (it._text.includes(w)) hits++;
          else if (w.length >= 5 && it._text.includes(w.slice(0, -1))) hits += 0.7; // pluriel / faute légère
        }
        if (hits === 0) continue;
        score += (hits / words.length) * 10;
      }
      if (brand) {
        const b = normalize(it.brand);
        const universal = !b || UNIVERSAL.has(b);
        if (!universal && !(b.includes(brand) || brand.includes(b))) continue; // autre marque → exclu
        if (!universal) score += 2;
      }
      if (model) {
        const m = normalize(it.model);
        if (m && !UNIVERSAL.has(m)) {
          const mw = model.split(" ");
          const ok = mw.some((w) => w.length > 1 && m.includes(w)) || model.includes(m);
          if (!ok) continue;
          score += 2;
        }
      }
      if (year && (it._from || it._to)) {
        if ((it._from && year < it._from) || (it._to && year > it._to)) continue;
        score += 1;
      }
      if (it.quantity > 0) score += 0.5;
      scored.push({ it, score });
    }
    scored.sort((a, b) => b.score - a.score || a.it.price - b.it.price);
    return scored.slice(0, limit).map((s) => publicItem(s.it));
  }
}

export function publicItem(i) {
  return {
    reference: i.reference,
    designation: i.designation,
    vehicule: [i.brand, i.model].filter(Boolean).join(" "),
    annees: i.years || "toutes",
    motorisation: i.engine || undefined,
    gamme: i.range || undefined,
    marque_piece: i.partBrand || undefined,
    prix_mad: i.price,
    en_stock: i.quantity > 0,
    quantite: i.quantity,
  };
}
