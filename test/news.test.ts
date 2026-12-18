import { describe, expect, it } from "vitest";
import { NEWS, latestRelease, newsKey, shouldShowNews } from "../src/news-list";
import { DICTIONARIES, LANGUAGES, type Key } from "../src/i18n";

describe("quoi de neuf", () => {
  it("montre la dernière version au MJ qui ne l'a pas vue", () => {
    expect(shouldShowNews("1.3.0", "1.3.1", false)).toBe(true);
    expect(shouldShowNews("1.3.1", "1.3.1", true)).toBe(false);
  });

  it("ne la montre pas à la toute première installation, mais à qui se servait déjà de Tempest!", () => {
    expect(shouldShowNews(null, "1.3.1", false)).toBe(false);
    expect(shouldShowNews(null, "1.3.1", true)).toBe(true);
  });

  it("a ses textes dans toutes les langues", () => {
    for (const release of NEWS)
      for (const item of release.items)
        for (const part of ["title", "text"] as const)
          for (const language of LANGUAGES) {
            const key = newsKey(release.version, item.id, part) as Key;
            expect(DICTIONARIES[language][key], `${language} ${key}`).toBeTruthy();
          }
  });

  it("a sa phrase d'introduction dans toutes les langues, quand la version en a une", () => {
    for (const release of NEWS.filter((candidate) => candidate.lead))
      for (const language of LANGUAGES) expect(DICTIONARIES[language][`news.${release.version.replaceAll(".", "_")}.lead` as Key], language).toBeTruthy();
  });

  it("range les versions de la plus récente à la plus ancienne", () => {
    const versions = NEWS.map((release) => release.version);
    expect(versions).toEqual([...versions].sort((a, b) => b.localeCompare(a, "en", { numeric: true })));
    expect(latestRelease()).toBe(NEWS[0]);
  });
});
