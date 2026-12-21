// Dev seulement : commandes envoyées par la page d'Owlbear (window.postMessage vers l'iframe), pour
// mesurer sans ouvrir la console de l'iframe. Réponse renvoyée à la page par postMessage.

import { lastShadowMode } from "./post";
import { journal } from "./shader-stats";

type Command = (...args: unknown[]) => unknown;

export function listenDevBridge(extra: Record<string, Command>) {
  const commands: Record<string, Command> = {
    ...extra,
    journal: () => journal.slice(-30),
    reset: () => (journal.length = 0),
    shadows: () => lastShadowMode,
  };
  window.addEventListener("message", async (event) => {
    const request = event.data?.tempestDev as { id: number; cmd: string; args?: unknown[] } | undefined;
    if (!request || event.source !== window.parent) return;
    const command = commands[request.cmd];
    let reply: unknown;
    try {
      reply = command ? await command(...(request.args ?? [])) : `commande inconnue : ${request.cmd}`;
    } catch (error) {
      reply = String(error);
    }
    window.parent.postMessage({ tempestDevReply: { id: request.id, frame: location.pathname, reply: JSON.parse(JSON.stringify(reply ?? null)) } }, "*");
  });
}
