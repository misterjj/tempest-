// Page de la fenêtre « Abonnement » (voir premium-modal.ts).

import OBR from "@owlbear-rodeo/sdk";
import "./premium-page.css";
import { t, currentLanguage, htmlLang, type Key } from "../i18n";
import { icon, type IconName } from "../panel/icons";
import { isPremium, onPremiumChange, startPremium } from "../premium";
import type { UnlockResult } from "../premium-unlock";
import { SUBSCRIPTIONS, formatPrice, type Subscription } from "../subscriptions";
import { PREMIUM_FEATURES, PREMIUM_MODAL, type PremiumFeature } from "../premium-modal";

const ICONS: Record<PremiumFeature, IconName> = { sources: "speaker", ears: "ear", walls: "wall", zones: "zone", links: "link", effects: "sparkle" };
/** Les cartes : ce qui se débloque, puis le soutien (une carte de plus, pour la grille de 2 × 3). */
const CARDS: { id: string; icon: IconName }[] = [...PREMIUM_FEATURES.map((id) => ({ id, icon: ICONS[id] })), { id: "support", icon: "heart" }];

const app = document.querySelector<HTMLDivElement>("#app")!;
const wanted = new URLSearchParams(location.search).get("f") as PremiumFeature | null;
const feature = wanted && PREMIUM_FEATURES.includes(wanted) ? wanted : undefined;
/** Service choisi dans le sélecteur */
let chosen = SUBSCRIPTIONS[0];
/** Service en cours de liaison */
let linking: string | undefined;
/** Services où le MJ est parti s'abonner : lier son compte devient l'action principale. */
const joined = new Set<string>();
let message: { text: string; kind: "warning" | "error" } | undefined;

const k = (key: string, vars?: Record<string, string>) => t(key as Key, vars);

function render() {
  document.documentElement.lang = htmlLang(currentLanguage());
  if (isPremium()) {
    app.innerHTML = `
      <main class="done">
        <div class="hero-icon">${icon("sparkle")}</div>
        <h1>${t("premium.modal.thanks")}</h1>
        <p>${t("premium.unlocked")}</p>
        <button type="button" class="primary small" data-close>${t("premium.modal.close")}</button>
      </main>`;
    return;
  }
  const sub = chosen;
  const after = joined.has(sub.id);
  const join = (primary: boolean) =>
    `<a class="${primary ? "primary" : "link-account"}" data-join="${sub.id}" href="${sub.join}" target="_blank" rel="noopener">${k("premium.modal.join", { name: sub.name })}</a>`;
  const link = (primary: boolean) =>
    `<button type="button" class="${primary ? "primary" : "link-account"}" data-link="${sub.id}" ${linking ? "disabled" : ""}>${
      linking === sub.id ? t("premium.opening") : k(after ? "premium.modal.linkAfter" : "premium.modal.link", { name: sub.name })
    }</button>`;
  app.innerHTML = `
    <main>
      <header class="hero">
        <div class="hero-row">
          <div class="hero-icon">${icon("speaker")}</div>
          <div><p class="kicker">${t("premium.modal.title")}</p><h1>${t("premium.modal.tagline")}</h1></div>
        </div>
        ${feature ? `<p class="reason">${icon("lock")}<span>${k(`premium.modal.reason.${feature}`)}</span></p>` : `<p class="lead">${t("premium.modal.lead")}</p>`}
      </header>
      <ul class="cards">
        ${CARDS.map(
          (card) => `
          <li class="${card.id === feature ? "wanted" : ""} ${card.id === "support" ? "support" : ""}">
            <span class="card-icon">${icon(card.icon)}</span>
            <strong>${k(`premium.modal.f.${card.id}`)}</strong>
          </li>`,
        ).join("")}
      </ul>
      <footer>
        ${
          SUBSCRIPTIONS.length > 1
            ? `<div class="switcher" role="tablist" aria-label="${t("premium.modal.service")}">${SUBSCRIPTIONS.map(
                (candidate) => `<button type="button" role="tab" data-service="${candidate.id}" aria-selected="${candidate === sub}">${candidate.name}</button>`,
              ).join("")}</div>`
            : ""
        }
        ${message ? `<p class="message ${message.kind}">${message.text}</p>` : ""}
        ${after ? link(true) : join(true)}
        <p class="fine">${sub.price ? k("premium.modal.fineFrom", { price: formatPrice(sub.price), tier: sub.tier }) : k("premium.modal.fine", { tier: sub.tier })}</p>
        <div class="row">
          ${after ? join(false) : link(false)}
          <button type="button" class="later" data-close>${t("premium.modal.later")}</button>
        </div>
      </footer>
    </main>`;
}

async function linkAccount(sub: Subscription) {
  linking = sub.id;
  message = undefined;
  render();
  const result: UnlockResult = await sub.link().catch((error) => {
    console.error("[Tempest!]", error);
    return "patreon" as const;
  });
  linking = undefined;
  const messages: Partial<Record<UnlockResult, { text: string; kind: "warning" | "error" }>> = {
    "pas-abonne": { text: t("premium.notMember"), kind: "warning" },
    patreon: { text: t("premium.patreonError"), kind: "error" },
    bloque: { text: t("premium.popupBlocked"), kind: "warning" },
  };
  message = messages[result];
  render();
}

app.addEventListener("click", (event) => {
  const target = event.target as Element;
  const sub = (id?: string) => SUBSCRIPTIONS.find((candidate) => candidate.id === id);
  if (target.closest("[data-close]")) void OBR.modal.close(PREMIUM_MODAL);
  else if (target.closest<HTMLElement>("[data-link]")) {
    const chosen = sub(target.closest<HTMLElement>("[data-link]")!.dataset.link);
    if (chosen) void linkAccount(chosen);
  } else if (target.closest<HTMLElement>("[data-service]")) {
    chosen = sub(target.closest<HTMLElement>("[data-service]")!.dataset.service) ?? chosen;
    message = undefined;
    render();
  } else if (target.closest("[data-join]")) {
    // La page s'ouvre (lien) ; au retour, lier le compte passe en premier.
    joined.add(chosen.id);
    setTimeout(render);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") void OBR.modal.close(PREMIUM_MODAL);
});

OBR.onReady(async () => {
  const theme = await OBR.theme.getTheme();
  document.documentElement.dataset.theme = theme.mode === "LIGHT" ? "light" : "dark";
  OBR.theme.onChange((next) => (document.documentElement.dataset.theme = next.mode === "LIGHT" ? "light" : "dark"));
  onPremiumChange(render);
  await startPremium();
  render();
});
