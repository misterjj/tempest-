// Version d'essai seulement : bandeau du panneau, pour copier le rapport et couper l'ombre des murs.

import "./report-bar.css";
import { isMuted, setMuted } from "../local";
import { NO_WALLS_KEY, readJournal, reportText, wallsDisabled } from "./journal";

export function showReportBar(version: string) {
  const bar = document.createElement("details");
  bar.className = "report-bar";
  bar.innerHTML = `
    <summary>TEST ${version} · Report</summary>
    <p hidden>Effects are muted: the last session froze. Copy the report first. <button type="button" data-unmute>Turn effects back on</button></p>
    <button type="button" data-copy>Copy report</button>
    <label><input type="checkbox" ${wallsDisabled() ? "checked" : ""}/> Disable wall shadows</label>
    <textarea readonly rows="6" aria-label="Report"></textarea>`;
  const text = bar.querySelector("textarea")!;
  const button = bar.querySelector<HTMLButtonElement>("[data-copy]")!;
  const refresh = () => (text.value = reportText(readJournal(), version));
  bar.addEventListener("toggle", refresh);
  const muted = bar.querySelector("p")!;
  muted.hidden = !isMuted();
  bar.open = isMuted();
  bar.querySelector<HTMLButtonElement>("[data-unmute]")!.addEventListener("click", () => {
    setMuted(false);
    muted.hidden = true;
  });
  button.addEventListener("click", async () => {
    refresh();
    text.select();
    // La fenêtre d'Owlbear peut refuser le presse-papiers : le texte reste alors sélectionné.
    let copied = document.execCommand("copy");
    if (!copied) copied = await navigator.clipboard.writeText(text.value).then(() => true, () => false);
    button.textContent = copied ? "Copied!" : "Press Ctrl+C to copy";
    setTimeout(() => (button.textContent = "Copy report"), 2500);
  });
  bar.querySelector("input")!.addEventListener("change", (event) => {
    const off = (event.target as HTMLInputElement).checked;
    if (off) localStorage.setItem(NO_WALLS_KEY, "1");
    else localStorage.removeItem(NO_WALLS_KEY);
  });
  document.body.prepend(bar);
}
