// Point unique d'envoi vers WhatsApp. Le simulateur et les tests remplacent ces fonctions.
import * as kapso from "./kapso.js";

export const io = {
  sendText: kapso.sendText,
  sendButtons: kapso.sendButtons,
  sendTemplate: kapso.sendTemplate,
  markReadTyping: kapso.markReadTyping,
  downloadMedia: kapso.downloadMedia,
};
