// Parcours complet avec un faux serveur Claude (aucun appel réseau réel).
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const requests = [];
const script = []; // réponses successives du faux Claude
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    requests.push(JSON.parse(body));
    const next = script.shift();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_" + requests.length, type: "message", role: "assistant", model: "fake", usage: { input_tokens: 1, output_tokens: 1 }, ...next }));
  });
});
await new Promise((r) => server.listen(0, r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.ANTHROPIC_API_KEY = "test";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-"));
process.env.DEBOUNCE_MS = "0";
process.env.KAPSO_API_KEY = "";
process.env.SELLER_PHONE = "212699999999";

const { io, onIncoming, drain } = await import("../src/handler.js");
const sent = [];
io.sendText = async (to, text) => sent.push({ to, text });
io.sendButtons = async (to, body, buttons) => sent.push({ to, body, buttons });
io.markReadTyping = async () => {};

const tool = (id, name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
const say = (text) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const CLIENT = "212611111111";
let n = 0;
const msg = (extra) => onIncoming({ id: `m${++n}`, from: CLIENT, name: "Ahmed", type: "text", text: "", buttonId: null, image: null, ...extra });

test.after(() => server.close());

test("recherche → choix en boutons → récap → confirmation → notification vendeur", async () => {
  script.push(
    tool("t1", "search_stock", { query: "plaquettes frein", brand: "Dacia", model: "Logan", year: 2015 }),
    tool("t2", "send_buttons", { body: "3 choix dispo", buttons: [{ id: "0986494524", title: "Origine 320" }, { id: "FDB4050", title: "Adaptable 210" }, { id: "PF-LOG-ECO", title: "Éco 140" }] }),
    say(""),
  );
  msg({ text: "salam, bghit plakat dyal Logan 2015" });
  await drain();

  // Les paramètres attendus sont envoyés à l'API
  const r0 = requests[0];
  assert.equal(r0.model, "claude-opus-5-5");
  assert.equal(r0.fallbacks, "default");
  assert.equal(r0.output_config.effort, "low");
  assert.match(r0.messages[0].content.at(-1).text, /plakat/);
  // Le résultat de recherche contient les 4 plaquettes
  const toolResult = JSON.parse(requests[1].messages.at(-1).content[0].content);
  assert.equal(toolResult.resultats.length, 4);
  assert.equal(sent.at(-1).buttons.length, 3);

  // Clic « Adaptable » → Claude propose la commande
  script.push(
    tool("t3", "propose_order", { items: [{ reference: "FDB4050", quantity: 1 }], customer_name: "Ahmed Alaoui", delivery_mode: "livraison", city: "Casablanca", address: "12 rue X, Maarif", payment_mode: "Paiement à la livraison", vehicle: "Dacia Logan 2015" }),
    say(""),
  );
  msg({ type: "interactive", buttonId: "FDB4050", text: "Adaptable 210" });
  await drain();
  const recap = sent.at(-1);
  assert.match(recap.body, /Total : 230 MAD/);
  const confirmId = recap.buttons[0].id;
  assert.match(confirmId, /^confirm:/);

  // Clic « Confirmer » → enregistré sans appel à Claude, vendeur notifié
  const before = requests.length;
  msg({ type: "interactive", buttonId: confirmId, text: "✅ Confirmer" });
  await drain();
  assert.equal(requests.length, before);
  assert.match(sent.find((s) => s.to === CLIENT && /CMD-/.test(s.text ?? "")).text, /enregistrée/);
  const notif = sent.find((s) => s.to === "212699999999");
  assert.match(notif.text, /Nouvelle commande CMD-/);
  const orders = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "orders.json"), "utf8"));
  assert.equal(orders[0].total, 230);
});

test("transfert à l'humain puis pause du bot, puis #bot", async () => {
  script.push(tool("h1", "handoff_to_human", { reason: "photo_a_verifier", summary: "Photo d'une pièce non identifiée" }), say("Un conseiller va vous répondre 🙏"));
  msg({ text: "chof had la pièce" });
  await drain();
  assert.ok(sent.some((s) => s.to === "212699999999" && /Client à reprendre/.test(s.text)));

  const before = requests.length;
  msg({ text: "allo ?" });
  await drain();
  assert.equal(requests.length, before); // bot en pause

  onIncoming({ id: "seller1", from: "212699999999", name: "", type: "text", text: `#bot ${CLIENT}`, buttonId: null, image: null });
  await drain();
  assert.match(sent.at(-1).text, /Bot réactivé/);
  script.push(say("Mrhba bik !"));
  msg({ text: "rani hna" });
  await drain();
  assert.equal(sent.at(-1).text, "Mrhba bik !");
  // La note sur le message reçu pendant la pause est transmise à Claude
  assert.match(JSON.stringify(requests.at(-1).messages.at(-1)), /allo \?/);
});
