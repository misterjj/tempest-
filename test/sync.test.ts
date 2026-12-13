import { beforeEach, describe, expect, it, vi } from "vitest";

/** Demandes faites à Owlbear, dans l'ordre où elles partent. */
const sent: string[] = [];
/** Ajouts pas encore confirmés par Owlbear : un test les confirme quand il veut. */
let confirmAdds: (() => void)[] = [];

vi.mock("@owlbear-rodeo/sdk", () => {
  // Constructeur d'effet : chaque réglage est noté sur l'objet construit.
  const buildEffect = () => {
    const item: Record<string, unknown> = {};
    const builder: Record<string, unknown> = new Proxy({}, { get: (_, key) => (key === "build" ? () => item : (value: unknown) => ((item[key as string] = value), builder)) });
    return builder;
  };
  const local = {
    addItems: vi.fn((items: { id: string }[]) => {
      sent.push(`ajout ${items.map((item) => item.id).join()}`);
      return new Promise<void>((resolve) => confirmAdds.push(resolve));
    }),
    deleteItems: vi.fn(async (ids: string[]) => void sent.push(`retrait ${ids.join()}`)),
    updateItems: vi.fn(async (ids: string[], update: (items: { id: string; uniforms?: unknown }[]) => void) => {
      sent.push(`réglages ${ids.join()}`);
      update(ids.map((id) => ({ id })));
    }),
  };
  return { default: { scene: { local } }, buildEffect, isEffect: () => true };
});

const { EffectSet } = await import("../src/render/sync");

const night = (code: string, hour = 23) => ({ id: "apres-rendu", sksl: code, layer: "POST_PROCESS" as const, uniforms: [{ name: "hour", value: hour }] });

/** Synchronise en confirmant les ajouts dès qu'ils sont demandés. */
async function settle(set: InstanceType<typeof EffectSet>, wanted: ReturnType<typeof night>[]) {
  const done = set.sync(wanted);
  await Promise.resolve();
  confirmAdds.forEach((confirm) => confirm());
  confirmAdds = [];
  await done;
}

beforeEach(() => {
  sent.length = 0;
  confirmAdds = [];
});

describe("effets tenus à jour", () => {
  it("posent le remplaçant d'un effet recréé avant de retirer l'ancien, sans attendre entre les deux", async () => {
    const set = new EffectSet();
    await settle(set, [night("code 1")]);
    sent.length = 0;
    const done = set.sync([night("code 2")]);
    await Promise.resolve();
    // L'ajout n'est pas encore confirmé, et le retrait est déjà parti : aucune image sans l'effet.
    expect(sent).toEqual(["ajout apres-rendu~2", "retrait apres-rendu"]);
    confirmAdds.forEach((confirm) => confirm());
    await done;
  });

  it("alternent entre deux identifiants au fil des recréations", async () => {
    const set = new EffectSet();
    await settle(set, [night("code 1")]);
    await settle(set, [night("code 2")]);
    await settle(set, [night("code 3")]);
    expect(sent.filter((request) => request.startsWith("ajout"))).toEqual(["ajout apres-rendu", "ajout apres-rendu~2", "ajout apres-rendu"]);
  });

  it("changent seulement les réglages de l'objet posé quand le code ne change pas", async () => {
    const set = new EffectSet();
    await settle(set, [night("code 1")]);
    await settle(set, [night("code 2")]);
    sent.length = 0;
    await settle(set, [night("code 2", 22)]);
    expect(sent).toEqual(["réglages apres-rendu~2"]);
  });

  it("retirent l'objet d'un effet qui n'est plus voulu", async () => {
    const set = new EffectSet();
    await settle(set, [night("code 1")]);
    await settle(set, [night("code 2")]);
    sent.length = 0;
    await settle(set, []);
    expect(sent).toEqual(["retrait apres-rendu~2"]);
  });
});
