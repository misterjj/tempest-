import { afterEach, describe, expect, it, vi } from "vitest";
import { DICTIONARIES, browserLanguage, htmlLang } from "../src/i18n";

afterEach(() => vi.unstubAllGlobals());

describe("langues", () => {
  it("prend le chinois simplifié pour toutes les variantes du chinois", () => {
    for (const language of ["zh-CN", "zh-TW", "zh", "zh-Hans-SG"]) {
      vi.stubGlobal("navigator", { language });
      expect(browserLanguage()).toBe("zh");
    }
    vi.stubGlobal("navigator", { language: "fr-CA" });
    expect(browserLanguage()).toBe("fr");
    vi.stubGlobal("navigator", { language: "de-DE" });
    expect(browserLanguage()).toBe("en");
  });

  it("donne zh-CN à la page en chinois, pour ses polices", () => {
    expect(htmlLang("zh")).toBe("zh-CN");
    expect(htmlLang("en")).toBe("en");
  });

  it("garde les mêmes variables et la même forme d'aide dans chaque traduction", () => {
    const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    // Les aides des outils : « geste=effet », séparés par « | ».
    const shape = (text: string) => text.split("|").map((part) => part.includes("=")).join();
    for (const [key, text] of Object.entries(DICTIONARIES.fr)) {
      for (const language of ["en", "zh"] as const) {
        const other = DICTIONARIES[language][key as keyof typeof DICTIONARIES.fr];
        expect(vars(other), `${language} ${key}`).toBe(vars(text));
        expect(shape(other), `${language} ${key}`).toBe(shape(text));
      }
    }
  });
});
