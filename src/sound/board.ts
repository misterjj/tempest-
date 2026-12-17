// La table de bruitages du MJ : les boutons qu'il a choisis, dans l'ordre. Elle reste dans son
// navigateur (pas dans la scène) : il la retrouve d'une partie à l'autre. La bibliothèque, ouverte
// dans une autre fenêtre du même site, la lit et la change aussi : l'évènement « storage » prévient.

import { DEFAULT_BOARD, MAX_BOARD, effectById } from "./effects";

const BOARD_KEY = "tempest/bruitages";

/** Identifiants connus, sans doublon, au plus MAX_BOARD. */
export function cleanBoard(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [...DEFAULT_BOARD];
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && !!effectById(id)))].slice(0, MAX_BOARD);
}

export function readBoard(): string[] {
  try {
    const raw = localStorage.getItem(BOARD_KEY);
    return cleanBoard(raw === null ? null : JSON.parse(raw));
  } catch {
    return [...DEFAULT_BOARD];
  }
}

const listeners = new Set<() => void>();

export function writeBoard(ids: string[]) {
  try {
    localStorage.setItem(BOARD_KEY, JSON.stringify(cleanBoard(ids)));
  } catch {
    // Sans stockage, la table ne dure que le temps de la page.
  }
  listeners.forEach((listener) => listener());
}

/** Le bruitage sur la table, ou retiré s'il y était. */
export function toggleOnBoard(id: string) {
  const board = readBoard();
  writeBoard(board.includes(id) ? board.filter((one) => one !== id) : [...board, id]);
}

export const boardFull = () => readBoard().length >= MAX_BOARD;

export function onBoardChange(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", (event) => {
    if (event.key === BOARD_KEY) listener();
  });
}
