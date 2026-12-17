// Aides du panneau : un « ? » dans un cercle, à côté de ce qu'il explique, et son texte en
// infobulle au survol (ou au toucher, et au clavier). L'infobulle est posée par-dessus la page :
// dans la zone qui défile, elle serait coupée au bord.

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Le « ? » d'une aide. À poser hors d'un <label> : un toucher cocherait sa case. */
export const help = (text: string) => `<span class="help" tabindex="0" role="img" aria-label="${escape(text)}" data-help="${escape(text)}">?</span>`;

/** Montre l'infobulle de chaque « ? » survolé ou touché, dans `root`. */
export function startHelpTips(root: HTMLElement) {
  const tip = document.createElement("div");
  tip.className = "help-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);
  let shownFor: HTMLElement | undefined;

  const show = (anchor: HTMLElement) => {
    shownFor = anchor;
    tip.textContent = anchor.dataset.help ?? "";
    tip.hidden = false;
    const box = anchor.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth - 16);
    tip.style.width = `${width}px`;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, box.left + box.width / 2 - width / 2));
    tip.style.left = `${left}px`;
    // Sous le « ? », ou au-dessus s'il n'y a pas la place.
    const below = box.bottom + 6;
    const height = tip.offsetHeight;
    tip.style.top = `${below + height > window.innerHeight - 8 ? Math.max(8, box.top - height - 6) : below}px`;
  };
  const hide = () => {
    shownFor = undefined;
    tip.hidden = true;
  };
  const anchorOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("[data-help]") : null);

  root.addEventListener("pointerover", (event) => {
    const anchor = anchorOf(event.target);
    if (anchor && anchor !== shownFor) show(anchor);
  });
  root.addEventListener("pointerout", (event) => {
    if (anchorOf(event.target) && !anchorOf(event.relatedTarget)) hide();
  });
  root.addEventListener("focusin", (event) => {
    const anchor = anchorOf(event.target);
    if (anchor) show(anchor);
  });
  root.addEventListener("focusout", (event) => {
    if (anchorOf(event.target)) hide();
  });
  // Un redessin ou un défilement déplace le « ? » : l'infobulle se range.
  root.addEventListener("scroll", hide, true);
  new MutationObserver(() => shownFor && !shownFor.isConnected && hide()).observe(root, { childList: true, subtree: true });
}
