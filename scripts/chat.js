// Simulateur : discutez avec l'agent dans le terminal, sans WhatsApp.
//   npm run chat            (nécessite ANTHROPIC_API_KEY)
// Tapez le numéro d'un bouton (1, 2, 3) pour « cliquer » dessus. /photo chemin.jpg pour envoyer une image.
import fs from "node:fs";
import readline from "node:readline/promises";
process.env.DATA_DIR ||= "./data/simulateur";
process.env.DEBOUNCE_MS = "0";
const { io, onIncoming, drain } = await import("../src/handler.js");

const PHONE = "212600000000";
let lastButtons = [];
let n = 0;

io.sendText = async (_to, text) => console.log(`\n🤖 ${text}\n`);
io.sendButtons = async (_to, body, buttons) => {
  lastButtons = buttons;
  console.log(`\n🤖 ${body}\n${buttons.map((b, i) => `   [${i + 1}] ${b.title}`).join("\n")}\n`);
};
io.markReadTyping = async () => {};
io.downloadMedia = async ({ url }) => ({ data: fs.readFileSync(url), mimeType: url.endsWith(".png") ? "image/png" : "image/jpeg" });

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log("Simulateur WhatsApp — Ctrl+C pour quitter.\n");
while (true) {
  const line = (await rl.question("👤 ")).trim();
  if (!line) continue;
  const msg = { id: `sim-${++n}`, from: PHONE, name: "Client Test", type: "text", text: line, buttonId: null, image: null };
  const idx = Number(line) - 1;
  if (/^[1-3]$/.test(line) && lastButtons[idx]) {
    Object.assign(msg, { type: "interactive", buttonId: lastButtons[idx].id, text: lastButtons[idx].title });
    lastButtons = [];
  } else if (line.startsWith("/photo ")) {
    const [, file, ...caption] = line.split(" ");
    Object.assign(msg, { type: "image", text: caption.join(" "), image: { url: file } });
  }
  onIncoming(msg);
  await drain();
}
