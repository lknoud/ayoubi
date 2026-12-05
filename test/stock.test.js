import test from "node:test";
import assert from "node:assert/strict";
import { parseYears, rowsToItems, Stock, compactRef } from "../src/stock.js";

test("parseYears", () => {
  assert.deepEqual(parseYears("2010-2015"), { from: 2010, to: 2015 });
  assert.deepEqual(parseYears("2012"), { from: 2012, to: 2012 });
  assert.deepEqual(parseYears("2012+"), { from: 2012, to: null });
  assert.deepEqual(parseYears("depuis 2018"), { from: 2018, to: null });
  assert.deepEqual(parseYears(""), { from: null, to: null });
});

test("colonnes absentes → erreur claire", () => {
  assert.throws(() => rowsToItems([["foo", "bar"], ["1", "2"]]), /Colonnes manquantes/);
});

test("recherche dans le stock exemple", async () => {
  const s = new Stock("data/stock.example.csv");
  const r = await s.search({ query: "plaquettes frein", brand: "dacia", model: "logan", year: 2015 });
  assert.equal(r.length, 4);
  assert.ok(r.every((x) => x.vehicule === "Dacia Logan"));
  // année hors plage → rien
  assert.equal((await s.search({ query: "plaquettes", brand: "dacia", model: "logan", year: 2008 })).length, 0);
  // autre marque exclue
  assert.equal((await s.search({ query: "plaquettes", brand: "peugeot" })).length, 0);
  // référence avec tirets/espaces
  const ref = await s.search({ reference: "04465 0d020" });
  assert.equal(ref[0].reference, "04465-0D020");
  assert.equal(ref[0].en_stock, false);
  // article universel trouvé quelle que soit la marque
  assert.equal((await s.search({ query: "batterie", brand: "Kia", model: "Picanto" }))[0].reference, "BAT-70AH");
  assert.equal(compactRef("41060-6874R"), "410606874r");
});
