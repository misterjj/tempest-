// Page de la fenêtre « Quoi de neuf » (voir news.ts).

import OBR from "@owlbear-rodeo/sdk";
import "./news-page.css";
import { t, currentLanguage, htmlLang, onLanguageChange, type Key } from "../i18n";
import { icon } from "../panel/icons";
import { NEWS_MODAL } from "../news";
import { latestRelease, newsKey } from "../news-list";
import { PATREON_URL } from "../links";
import { openPremium } from "../premium-modal";

const app = document.querySelector<HTMLDivElement>("#app")!;
const k = (key: string) => t(key as Key);

function render() {
  document.documentElement.lang = htmlLang(currentLanguage());
  const release = latestRelease();
  app.innerHTML = `
    <main>
      <header class="hero">
        <div class="hero-icon">${icon("sparkle")}</div>
        <div><p class="kicker">${t("news.version", { version: release.version })}</p><h1>${t("news.title")}</h1></div>
      </header>
      ${release.lead ? `<p class="lead">${k(`news.${release.version.replaceAll(".", "_")}.lead`)}</p>` : ""}
      <ul class="items">
        ${release.items
          .map(
            (item) => `
          <li class="${item.premium ? "premium" : ""}">
            <span class="item-icon">${icon(item.icon)}</span>
            <div>
              <strong>${k(newsKey(release.version, item.id, "title"))}${item.free ? ` <span class="badge">${t("news.free")}</span>` : ""}</strong>
              <p>${k(newsKey(release.version, item.id, "text"))}</p>
              ${item.premium ? `<button type="button" class="see-premium" data-premium>${t("news.seePremium")}</button>` : ""}
            </div>
          </li>`,
          )
          .join("")}
      </ul>
      <footer>
        ${
          // Une version qui présente l'abonnement le fait déjà : pas de second appel au soutien.
          release.items.some((item) => item.premium)
            ? ""
            : `<div class="support">
          <span class="item-icon">${icon("heart")}</span>
          <p>${t("news.support")}</p>
          <a class="patreon" href="${PATREON_URL}" target="_blank" rel="noopener">${t("settings.patreon")}</a>
        </div>`
        }
        <button type="button" class="primary" data-close>${t("news.close")}</button>
      </footer>
    </main>`;
}

app.addEventListener("click", (event) => {
  const target = event.target as Element;
  if (target.closest("[data-close]")) void OBR.modal.close(NEWS_MODAL);
  // La fenêtre Abonnement prend la place de celle-ci.
  else if (target.closest("[data-premium]")) void OBR.modal.close(NEWS_MODAL).then(() => openPremium());
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") void OBR.modal.close(NEWS_MODAL);
});

OBR.onReady(async () => {
  const theme = await OBR.theme.getTheme();
  document.documentElement.dataset.theme = theme.mode === "LIGHT" ? "light" : "dark";
  OBR.theme.onChange((next) => (document.documentElement.dataset.theme = next.mode === "LIGHT" ? "light" : "dark"));
  onLanguageChange(render);
  render();
});
