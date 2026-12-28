// Version d'essai seulement : remplit le journal (voir journal.ts) depuis la page de fond.

import OBR from "@owlbear-rodeo/sdk";
import { currentQuality, setMuted } from "../local";
import { shaderCost } from "../render/shader-cost";
import { EffectSet } from "../render/sync";
import { addEvent, frozeBefore, NO_WALLS_KEY, nextJournal, readJournal, writeJournal } from "./journal";

const PING_MS = 250;
/** Réponse d'Owlbear plus lente que cela : sa page était figée. */
const FREEZE_MS = 400;

function graphics() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return { gpu: "no webgl2" };
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const found = {
      gpu: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) as string,
      uniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number,
    };
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return found;
  } catch (error) {
    return { gpu: String(error) };
  }
}

/** `describe` : ce que la scène fait calculer, en nombres seulement (ni noms ni images). */
export function startRecorder(describe: () => Record<string, unknown>, render: () => void) {
  const journal = nextJournal(readJournal(), new Date().toISOString());
  const session = journal.current!;
  const start = performance.now();
  const log = (text: string) => {
    addEvent(session, (performance.now() - start) / 1000, text);
    writeJournal(journal);
  };
  session.env = { ...graphics(), browser: navigator.userAgent, cores: navigator.hardwareConcurrency, quality: currentQuality(), pixelRatio: devicePixelRatio };
  writeJournal(journal);

  if (frozeBefore(journal)) {
    // Sans cela, la scène figerait de nouveau la page avant qu'on puisse copier le rapport.
    setMuted(true);
    log("effects muted: the previous session froze");
    OBR.notification.show("Tempest! TEST: the last session froze, so effects are muted. Open the Tempest! panel to copy the report.", "WARNING").catch(console.error);
  }

  // La scène est décrite même quand rien ne se compile (effets coupés).
  setTimeout(() => {
    session.scene = describe();
    writeJournal(journal);
  }, 5000);

  /** Compilations demandées : la page a répondu depuis si un ping parti après elles est revenu. */
  let placedAt = 0;
  EffectSet.beforePlace = (set, effects) => {
    session.scene = describe();
    session.env.quality = currentQuality();
    const names = effects.map((effect) => `${set || "other"} ${shaderCost(effect.sksl).total} ops ${Math.round(effect.sksl.length / 1024)} KB`);
    session.pending = names.join(" + ");
    placedAt = performance.now();
    log(`compile ${session.pending}`);
  };

  /** Début du ping sans réponse, ou null : au moment de quitter la page, dit si elle répondait encore. */
  let waitingSince: number | null = null;
  const ping = async () => {
    const sent = performance.now();
    waitingSince = sent;
    const hiddenBefore = document.hidden;
    // L'appel échoue après quelques secondes sans réponse : on réessaie jusqu'à ce qu'elle vienne.
    for (;;) {
      try {
        await OBR.player.getRole();
        break;
      } catch {
        if (performance.now() - sent > 4000 && !document.hidden) log(`still frozen after ${Math.round((performance.now() - sent) / 1000)} s`);
        await new Promise((next) => setTimeout(next, PING_MS));
      }
    }
    waitingSince = null;
    const waited = Math.round(performance.now() - sent);
    // Un onglet caché est ralenti par le navigateur : ce n'est pas un gel.
    if (waited > FREEZE_MS && !hiddenBefore && !document.hidden) {
      session.worstFreezeMs = Math.max(session.worstFreezeMs, waited);
      log(`froze ${waited} ms`);
    }
    // Deux pings de marge : Owlbear répond avant de dessiner l'effet, donc avant de le compiler.
    if (session.pending && sent - placedAt > PING_MS * 3) {
      session.pending = null;
      writeJournal(journal);
    }
    setTimeout(ping, PING_MS);
  };
  void ping();

  // Page rechargée ou fermée alors qu'elle répondait (un réseau lent oblige parfois à recharger) : ce
  // n'est pas un gel, la session suivante ne doit pas couper les effets.
  window.addEventListener("pagehide", () => {
    if (!session.pending || (waitingSince !== null && performance.now() - waitingSince > FREEZE_MS)) return;
    session.pending = null;
    writeJournal(journal);
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== NO_WALLS_KEY) return;
    log(`wall shadows ${event.newValue === "1" ? "off" : "on"}`);
    render();
  });
}
