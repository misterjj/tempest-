// Version d'essai seulement (vite build --mode debug) : journal des compilations et des gels, gardé
// dans ce navigateur. Il est écrit AVANT chaque compilation : si la page se fige pour de bon, il dit
// encore laquelle était en cours. Rien n'est envoyé : le testeur copie le rapport lui-même.
// Ce fichier ne dépend pas d'Owlbear.

const JOURNAL_KEY = "tempest/diagnostic";
export const NO_WALLS_KEY = "tempest/diagnostic-sans-murs";
const MAX_EVENTS = 150;

export interface Session {
  started: string;
  env: Record<string, unknown>;
  scene: Record<string, unknown>;
  /** Compilation en cours : encore là à l'ouverture suivante, la page s'est figée ou a été fermée pendant elle. */
  pending: string | null;
  worstFreezeMs: number;
  events: string[];
}

export interface Journal {
  current: Session | null;
  previous: Session | null;
}

export function parseJournal(text: string | null): Journal {
  try {
    const value = JSON.parse(text ?? "") as Journal;
    if (value && typeof value === "object" && "current" in value) return value;
  } catch {
    // Absent ou abîmé : on repart de zéro.
  }
  return { current: null, previous: null };
}

export const readJournal = () => {
  try {
    return parseJournal(localStorage.getItem(JOURNAL_KEY));
  } catch {
    return parseJournal(null);
  }
};

export function writeJournal(journal: Journal) {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal));
  } catch {
    // Sans stockage, pas de rapport.
  }
}

/** Nouvelle session : la dernière devient la précédente. */
export const nextJournal = (journal: Journal, started: string): Journal => ({
  previous: journal.current,
  current: { started, env: {}, scene: {}, pending: null, worstFreezeMs: 0, events: [] },
});

/** Un gel plus long que cela rend la scène inutilisable, même si la page finit par répondre. */
const LONG_FREEZE_MS = 15000;
export const frozeBefore = ({ previous }: Journal) => previous !== null && (previous.pending !== null || previous.worstFreezeMs > LONG_FREEZE_MS);

export function addEvent(session: Session, seconds: number, text: string) {
  session.events.push(`${seconds.toFixed(1)}s ${text}`);
  // Les premières comptent autant que les dernières : l'ouverture de la scène est au début.
  if (session.events.length > MAX_EVENTS) session.events.splice(MAX_EVENTS / 2, 1);
}

const sessionText = (title: string, session: Session | null) =>
  session
    ? [
        `== ${title} (${session.started}) ==`,
        `frozen while compiling: ${session.pending ?? "no"}`,
        `worst freeze: ${session.worstFreezeMs} ms`,
        `system: ${JSON.stringify(session.env)}`,
        `scene: ${JSON.stringify(session.scene)}`,
        ...session.events,
      ].join("\n")
    : `== ${title}: none ==`;

export const reportText = (journal: Journal, version: string) =>
  [`Tempest! test report ${version}`, sessionText("this session", journal.current), sessionText("previous session", journal.previous)].join("\n\n");

export const wallsDisabled = () => {
  try {
    return localStorage.getItem(NO_WALLS_KEY) === "1";
  } catch {
    return false;
  }
};
