import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { extractMessages, verifySignature } from "../src/webhook.js";

test("signature Kapso (hex) et Meta (sha256=)", () => {
  const body = Buffer.from('{"a":1}');
  const sig = crypto.createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.ok(verifySignature(body, { "x-webhook-signature": sig }, "s3cret"));
  assert.ok(verifySignature(body, { "x-hub-signature-256": "sha256=" + sig }, "s3cret"));
  assert.ok(!verifySignature(body, { "x-webhook-signature": "00" }, "s3cret"));
  assert.ok(!verifySignature(body, {}, "s3cret"));
  assert.ok(verifySignature(body, {}, "")); // pas de secret → accepté
});

test("format Kapso v2 (texte, bouton, image, sortant ignoré, lot)", () => {
  const single = {
    message: { id: "wamid.1", from: "212611111111", timestamp: "1700000000", type: "text", text: { body: "salam" }, kapso: { direction: "inbound" } },
    conversation: { contact_name: "Ahmed" },
    phone_number_id: "123",
  };
  const [m] = extractMessages(single);
  assert.equal(m.text, "salam");
  assert.equal(m.name, "Ahmed");

  const batch = {
    type: "whatsapp.message.received",
    batch: true,
    data: [
      { message: { id: "w2", from: "212611111111", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "confirm:ab12", title: "✅ Confirmer" } } } },
      { message: { id: "w3", from: "212611111111", type: "image", image: { id: "media1", mime_type: "image/jpeg", caption: "had l'pièce" }, kapso: { direction: "inbound", media_url: "https://api.kapso.ai/media/x" } } },
      { message: { id: "w4", from: "212611111111", type: "text", text: { body: "echo" }, kapso: { direction: "outbound" } } },
    ],
  };
  const out = extractMessages(batch);
  assert.equal(out.length, 2);
  assert.equal(out[0].buttonId, "confirm:ab12");
  assert.equal(out[1].image.url, "https://api.kapso.ai/media/x");
  assert.equal(out[1].text, "had l'pièce");
});

test("format Meta brut", () => {
  const body = {
    entry: [{ changes: [{ value: { contacts: [{ wa_id: "212622222222", profile: { name: "Sara" } }], messages: [{ id: "x", from: "212622222222", type: "text", text: { body: "bonjour" } }] } }] }],
  };
  const [m] = extractMessages(body);
  assert.equal(m.name, "Sara");
  assert.equal(m.text, "bonjour");
});
