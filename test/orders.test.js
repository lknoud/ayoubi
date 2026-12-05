import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "orders-"));
const { buildDraft, deliveryFor, saveOrder, draftSummary } = await import("../src/orders.js");
const { Stock } = await import("../src/stock.js");

test("livraison par ville", () => {
  assert.equal(deliveryFor("casablanca").price, 20);
  assert.equal(deliveryFor("Salé").price, 35);
  assert.equal(deliveryFor("Agadir").known_zone, false);
  assert.equal(deliveryFor("Agadir", 5000).price, 0); // gratuite au-delà du seuil
});

test("brouillon : prix du stock, contrôles et enregistrement", async () => {
  const stock = new Stock("data/stock.example.csv");
  const bad = await buildDraft(stock, { items: [{ reference: "04465-0D020", quantity: 1 }], customer_name: "A", delivery_mode: "retrait" }, "2126");
  assert.equal(bad.ok, false); // rupture de stock
  const res = await buildDraft(
    stock,
    { items: [{ reference: "fdb4050", quantity: 2 }], customer_name: "Ahmed", delivery_mode: "livraison", city: "Casablanca", address: "12 rue X" },
    "212611111111",
  );
  assert.ok(res.ok);
  assert.equal(res.draft.subtotal, 420);
  assert.equal(res.draft.total, 440);
  assert.match(draftSummary(res.draft), /Total : 440 MAD/);
  const order = saveOrder(res.draft);
  assert.match(order.order_id, /^CMD-\d{8}-001$/);
  assert.ok(fs.readFileSync(path.join(process.env.DATA_DIR, "orders.csv"), "utf8").includes("FDB4050"));
});
