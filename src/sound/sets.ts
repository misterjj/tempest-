// Les ambiances sonores : des prises professionnelles (lots GDC 2020, 2024 et 2026 de Sonniss :
// usage commercial permis dans un projet, sans attribution ; interdit de les revendre telles quelles
// ou de s'en servir pour entraîner une IA). Rien n'est transformé : chaque curseur règle une prise.
// Trois sortes de curseurs :
//  - fond : le volume d'une prise jouée sans fin ;
//  - intensité (blend) : un fondu entre prises d'une même série, de la plus calme à la plus forte ;
//  - ponctuel (shots) : la fréquence de sons découpés dans les prises et tirés au hasard.
// Fichier de données pur : l'état de la scène le lit sans charger le moteur audio.
// Chaque son a son nom en trois langues, ses univers et sa catégorie : le navigateur de sons
// (sons.html) les trie et les cherche avec.

import type { ShotSource } from "./analysis";
import { currentLanguage, type Language } from "../i18n";

/** Un texte dans chaque langue de l'interface. */
export type Text = Record<Language, string>;
/** Le texte dans la langue de l'interface. */
export const say = (text: Text) => text[currentLanguage()] ?? text.fr;

/**
 * Univers de jeu : « universal » va partout (la nature, la météo) ; les autres se cumulent. Le
 * navigateur n'affiche que ceux qui ont des sons.
 */
export const GENRES = ["universal", "fantasy", "horror", "scifi", "modern", "western", "cyberpunk"] as const;
export type Genre = (typeof GENRES)[number];
/** Catégorie : une par son, dans cet ordre dans le navigateur. */
export const CATEGORIES = [
  "weather", "water", "nature", "fire", "animals", "places", "crowds", "machines", "magic", "combat", "eerie",
  // Bruitages (effects.ts)
  "explosions", "creatures", "doors", "impacts", "signals", "people",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Ce que le navigateur de sons sait d'un son. */
export interface Catalogued {
  id: string;
  name: Text;
  genres: Genre[];
  category: Category;
  /** Mots de plus pour la recherche, toutes langues mêlées */
  tags?: string;
}

interface LayerBase {
  key: string;
  label: Text;
  /** Position de départ du curseur, 0 à 1 */
  value: number;
}
export type LayerDef =
  | (LayerBase & { file: string })
  | (LayerBase & { blend: string[]; /** volume de l'ensemble, 0 à 1 */ level?: number })
  | (LayerBase & { shots: [string, ShotSource][]; /** à fond */ perMinute: number; thunder?: boolean; wet?: number });

export interface SetDef extends Catalogued {
  text: Text;
  /** Piste seule (voir TRACK) : l'ambiance d'où elle vient */
  parent?: string;
  /** Correction de niveau (dB) mesurée : toutes les ambiances sortent autour de -27 dB par défaut */
  gain?: number;
  layers: LayerDef[];
}

/** Fichier de la bibliothèque (voir tempest-sons/sources.json pour son origine). */
const f = (n: number) => `s${String(n).padStart(4, "0")}.m4a`;

export const SETS: SetDef[] = [
  {
    id: "pluie", genres: ["universal"], category: "weather",
    name: { fr: "Pluie", en: "Rain", zh: "雨" },
    tags: "averse drizzle shower 下雨",
    text: {
      fr: "Pluie fine, sous l'avancée d'une cabane, sur une tente, une longue pluie de nuit, une averse sur une vitre.",
      en: "Light rain, under a cabin's eaves, on a tent, a long night rain, a downpour on a window.",
      zh: "细雨、小屋屋檐下、帐篷上、漫长的夜雨、打在窗上的阵雨。",
    },
    layers: [
      { key: "fine", label: { fr: "Pluie fine", en: "Light rain", zh: "细雨" }, file: f(55), value: 0 },
      { key: "porche", label: { fr: "Sous l'avancée", en: "Under the eaves", zh: "屋檐下" }, file: f(265), value: 0.8 },
      { key: "tente", label: { fr: "Sur une tente", en: "On a tent", zh: "帐篷上" }, file: f(141), value: 0 },
      { key: "nuit", label: { fr: "Longue pluie de nuit", en: "Long night rain", zh: "漫长夜雨" }, file: f(388), value: 0.3 },
      { key: "vitre", label: { fr: "Averse sur la vitre", en: "Downpour on the window", zh: "阵雨打窗" }, file: f(624), value: 0 },
    ],
  },
  {
    id: "orage", genres: ["universal"], category: "weather",
    name: { fr: "Orage", en: "Thunderstorm", zh: "雷暴" },
    tags: "tonnerre tempête pluie thunder rain storm 雷 雨",
    text: {
      fr: "Deux prises d'orage dans un jardin, un vent de tempête, des rafales, et des coups de tonnerre découpés dans cinq prises.",
      en: "Two storm recordings in a garden, a gale, gusts, and thunderclaps cut from five recordings.",
      zh: "花园里的两段雷雨录音、狂风、阵风，以及从五段录音中剪出的雷声。",
    },
    layers: [
      { key: "jardin", label: { fr: "Orage au jardin", en: "Storm in the garden", zh: "花园雷雨" }, file: f(629), value: 0.8 },
      { key: "jardin2", label: { fr: "Orage, autre prise", en: "Storm, another take", zh: "雷雨（另一段）" }, file: f(630), value: 0 },
      { key: "tempete", label: { fr: "Vent de tempête", en: "Gale", zh: "狂风" }, file: f(547), value: 0 },
      { key: "rafales", label: { fr: "Rafales", en: "Gusts", zh: "阵风" }, file: f(653), value: 0.3 },
      {
        key: "tonnerre", label: { fr: "Coups de tonnerre", en: "Thunderclaps", zh: "雷声" }, value: 0.35, perMinute: 8, thunder: true,
        shots: [[f(572), { above: 14 }], [f(56), { above: 12 }], [f(57), { above: 12 }], [f(282), { above: 14, len: 12 }], [f(387), { above: 16, len: 12 }]],
      },
    ],
  },
  {
    id: "abri", genres: ["universal"], category: "places",
    name: { fr: "À l'abri pendant l'orage", en: "Sheltering from the storm", zh: "避雨屋内" },
    tags: "maison intérieur orage pluie house indoors storm rain 室内 雷 雨",
    text: {
      fr: "La pluie sur la vitre et le tonnerre à travers les murs, le vent dans la cheminée et au grenier.",
      en: "Rain on the window and thunder through the walls, wind in the chimney and the attic.",
      zh: "雨打窗户，雷声穿墙而来，风吹过烟囱和阁楼。",
    },
    layers: [
      { key: "vitre", label: { fr: "Pluie sur la vitre", en: "Rain on the window", zh: "雨打窗户" }, file: f(624), value: 0.8 },
      { key: "cheminee", label: { fr: "Vent dans la cheminée", en: "Wind in the chimney", zh: "烟囱里的风" }, file: f(631), value: 0.35 },
      { key: "grenier", label: { fr: "Vent au grenier", en: "Wind in the attic", zh: "阁楼里的风" }, file: f(307), value: 0 },
      { key: "tonnerre", label: { fr: "Tonnerre étouffé", en: "Muffled thunder", zh: "沉闷的雷声" }, value: 0.3, perMinute: 6, thunder: true, shots: [[f(625), { above: 12, len: 12 }]] },
    ],
  },
  {
    id: "vent", genres: ["universal"], category: "weather",
    name: { fr: "Vent", en: "Wind", zh: "风" },
    tags: "brise rafale breeze gust 微风", gain: 7,
    text: {
      fr: "Brise dans les pins, vent dans les feuillus et les cyprès, vent fort en montagne, sifflement sous une porte.",
      en: "A breeze in the pines, wind in broadleaf trees and cypresses, strong mountain wind, whistling under a door.",
      zh: "松林微风、阔叶林与柏树间的风、山间强风、门缝下的呼啸。",
    },
    layers: [
      { key: "pins", label: { fr: "Brise dans les pins", en: "Breeze in the pines", zh: "松间微风" }, file: f(277), value: 0.6 },
      { key: "feuillus", label: { fr: "Vent dans les feuillus", en: "Wind in broadleaf trees", zh: "阔叶林中的风" }, file: f(437), value: 0 },
      { key: "cypres", label: { fr: "Vent dans les cyprès", en: "Wind in the cypresses", zh: "柏树间的风" }, file: f(305), value: 0.3 },
      { key: "montagne", label: { fr: "Vent fort en montagne", en: "Strong mountain wind", zh: "山间强风" }, file: f(150), value: 0 },
      { key: "porte", label: { fr: "Sifflement sous la porte", en: "Whistling under the door", zh: "门缝呼啸" }, file: f(148), value: 0 },
    ],
  },
  {
    id: "taverne", genres: ["fantasy"], category: "places",
    name: { fr: "Taverne", en: "Tavern", zh: "酒馆" },
    tags: "auberge bar foule inn pub crowd 旅店 人群", gain: 3,
    text: {
      fr: "Une salle animée, une salle calme, une salle feutrée, un autre bar, un poêle, et parfois une bouteille ou un fût.",
      en: "A lively room, a quiet room, a hushed room, another bar, a stove, and now and then a bottle or a barrel.",
      zh: "热闹的大厅、安静的大厅、低语的大厅、另一间酒吧、火炉，偶尔还有酒瓶或酒桶声。",
    },
    layers: [
      { key: "foule", label: { fr: "Salle animée", en: "Lively room", zh: "热闹大厅" }, file: f(622), value: 0.75 },
      { key: "calme", label: { fr: "Salle calme", en: "Quiet room", zh: "安静大厅" }, file: f(621), value: 0.3 },
      { key: "feutre", label: { fr: "Salle feutrée", en: "Hushed room", zh: "低语大厅" }, file: f(430), value: 0 },
      { key: "bar", label: { fr: "Autre bar", en: "Another bar", zh: "另一间酒吧" }, file: f(636), value: 0 },
      { key: "poele", label: { fr: "Poêle", en: "Stove", zh: "火炉" }, file: f(242), value: 0.3 },
      { key: "comptoir", label: { fr: "Bruits de comptoir", en: "Bar counter noises", zh: "吧台声响" }, value: 0.3, perMinute: 6, shots: [[f(275), { whole: true }], [f(276), { whole: true }]] },
    ],
  },
  {
    id: "camp", genres: ["universal"], category: "nature",
    name: { fr: "Feu de camp la nuit", en: "Campfire at night", zh: "夜晚篝火" },
    tags: "feu nuit fire night 火 夜", gain: 3,
    text: {
      fr: "Un feu de camp, un feu de chaudron, des insectes de nuit, un grillon tout proche, des chouettes.",
      en: "A campfire, a fire under a cauldron, night insects, a cricket close by, owls.",
      zh: "篝火、锅下的火、夜虫、近处的蟋蟀、猫头鹰。",
    },
    layers: [
      { key: "feu", label: { fr: "Feu de camp", en: "Campfire", zh: "篝火" }, file: f(615), value: 0.7 },
      { key: "chaudron", label: { fr: "Feu de chaudron", en: "Cauldron fire", zh: "锅下之火" }, file: f(551), value: 0.35 },
      { key: "insectes", label: { fr: "Insectes de nuit", en: "Night insects", zh: "夜虫" }, file: f(362), value: 0.45 },
      { key: "grillon", label: { fr: "Grillon proche", en: "Cricket close by", zh: "近处的蟋蟀" }, file: f(318), value: 0.25 },
      { key: "chouettes", label: { fr: "Chouettes", en: "Owls", zh: "猫头鹰" }, file: f(438), value: 0 },
    ],
  },
  {
    id: "riviere", genres: ["universal"], category: "water",
    name: { fr: "Rivière", en: "River", zh: "河流" },
    tags: "cascade ruisseau eau waterfall stream water 瀑布 溪 水",
    text: {
      fr: "Le débit passe d'une prise à l'autre d'une même série : rivière au loin, proche, rapides, cascade.",
      en: "The flow fades from one recording to the next of the same series: distant river, close river, rapids, waterfall.",
      zh: "水流在同一系列录音间渐变：远处的河、近处的河、急流、瀑布。",
    },
    layers: [
      { key: "debit", label: { fr: "Débit", en: "Flow", zh: "水流" }, blend: [f(261), f(260), f(259), f(258)], value: 0.3 },
      { key: "ruisseau", label: { fr: "Ruisseau", en: "Stream", zh: "小溪" }, file: f(391), value: 0 },
    ],
  },
  {
    id: "mer", genres: ["universal"], category: "water",
    name: { fr: "Mer", en: "Sea", zh: "大海" },
    tags: "océan vagues plage ocean waves beach 海浪 海滩",
    text: {
      fr: "La houle passe des vagues entre les rochers aux vagues fortes contre la falaise. Plus une plage et une grotte marine.",
      en: "The swell goes from waves between rocks to strong waves against a cliff. Plus a beach and a sea cave.",
      zh: "海浪从礁石间的波浪渐变为拍打悬崖的巨浪。另有海滩和海蚀洞。",
    },
    layers: [
      { key: "houle", label: { fr: "Houle", en: "Swell", zh: "海浪" }, blend: [f(319), f(322)], value: 0.2 },
      { key: "plage", label: { fr: "Plage calme", en: "Calm beach", zh: "平静海滩" }, file: f(80), value: 0 },
      { key: "falaise", label: { fr: "Ressac au pied des falaises", en: "Surf at the foot of the cliffs", zh: "崖下拍岸浪" }, file: f(628), value: 0.3 },
      { key: "grotte", label: { fr: "Grotte marine", en: "Sea cave", zh: "海蚀洞" }, file: f(41), value: 0 },
      { key: "rivage", label: { fr: "Rivage au loin", en: "Distant shoreline", zh: "远处海岸" }, file: f(1071), value: 0 },
    ],
  },
  {
    id: "foret", genres: ["universal"], category: "nature",
    name: { fr: "Forêt de jour", en: "Forest by day", zh: "白天的森林" },
    tags: "bois oiseaux woods birds 树林 鸟", gain: 4,
    text: {
      fr: "Feuillus à midi avec merle, lisière avec bruants, conifères avec mésanges, vent dans les pins.",
      en: "Broadleaf trees at noon with a blackbird, a woodland edge with buntings, conifers with tits, wind in the pines.",
      zh: "正午阔叶林里的乌鸫、林边的鹀、针叶林里的山雀、松间的风。",
    },
    layers: [
      { key: "feuillus", label: { fr: "Feuillus, merle", en: "Broadleaf trees, blackbird", zh: "阔叶林与乌鸫" }, file: f(437), value: 0.7 },
      { key: "lisiere", label: { fr: "Lisière, bruants", en: "Woodland edge, buntings", zh: "林边与鹀" }, file: f(436), value: 0.3 },
      { key: "coniferes", label: { fr: "Conifères, mésanges", en: "Conifers, tits", zh: "针叶林与山雀" }, file: f(439), value: 0 },
      { key: "pins", label: { fr: "Vent dans les pins", en: "Wind in the pines", zh: "松间的风" }, file: f(277), value: 0.2 },
    ],
  },
  {
    id: "grotte", genres: ["universal"], category: "nature",
    name: { fr: "Grotte", en: "Cave", zh: "洞穴" },
    tags: "caverne souterrain donjon gouttes cavern underground dungeon drips 地下 地牢 滴水", gain: 9,
    text: {
      fr: "L'entrée d'une grotte sous la pluie, un écoulement souterrain, des gouttes au hasard, une résonance marine.",
      en: "A cave mouth in the rain, an underground stream, random drips, a sea resonance.",
      zh: "雨中的洞口、地下水流、随机的滴水、海水的回响。",
    },
    layers: [
      { key: "entree", label: { fr: "Entrée, gouttes", en: "Mouth, drips", zh: "洞口滴水" }, file: f(263), value: 0.6 },
      { key: "ecoulement", label: { fr: "Écoulement souterrain", en: "Underground stream", zh: "地下水流" }, file: f(372), value: 0.3 },
      { key: "resonance", label: { fr: "Résonance marine", en: "Sea resonance", zh: "海水回响" }, file: f(41), value: 0 },
      { key: "gouttes", label: { fr: "Gouttes isolées", en: "Single drips", zh: "零星滴水" }, value: 0.4, perMinute: 30, wet: 0.7, shots: [[f(373), { whole: true }], [f(301), { above: 10, minGap: 0.5, pre: 0.01, len: 0.6 }]] },
    ],
  },
  {
    id: "village", genres: ["fantasy"], category: "places",
    name: { fr: "Village", en: "Village", zh: "村庄" },
    tags: "campagne ferme countryside farm 乡村 农场", gain: 6,
    text: {
      fr: "Un matin de village avec des chèvres au loin, un vignoble, des oiseaux et des gens, un pâturage, des cloches.",
      en: "A village morning with distant goats, a vineyard, birds and people, a pasture, bells.",
      zh: "村庄的清晨与远处的山羊、葡萄园、鸟与人声、牧场、钟声。",
    },
    layers: [
      { key: "matin", label: { fr: "Matin, chèvres", en: "Morning, goats", zh: "清晨与山羊" }, file: f(85), value: 0.6 },
      { key: "vignoble", label: { fr: "Vignoble, voix", en: "Vineyard, voices", zh: "葡萄园人声" }, file: f(84), value: 0.3 },
      { key: "gens", label: { fr: "Oiseaux et gens", en: "Birds and people", zh: "鸟与人声" }, file: f(361), value: 0 },
      { key: "chevaux", label: { fr: "Pâturage à chevaux", en: "Horse pasture", zh: "马场" }, file: f(510), value: 0 },
      { key: "cloches", label: { fr: "Cloches au loin", en: "Distant bells", zh: "远处钟声" }, file: f(618), value: 0 },
    ],
  },
  {
    id: "hante", genres: ["horror", "fantasy"], category: "eerie",
    name: { fr: "Lieu hanté", en: "Haunted place", zh: "闹鬼之地" },
    tags: "fantôme peur ghost fear spooky 鬼 恐怖", gain: 10,
    text: {
      fr: "Des textures sinistres, une angoisse sourde, une nuit inquiétante, une respiration, une présence spectrale.",
      en: "Sinister textures, a dull dread, an eerie night, breathing, a ghostly presence.",
      zh: "阴森的质感、隐隐的恐惧、诡异的夜、呼吸声、幽灵般的存在。",
    },
    layers: [
      { key: "sinistre", label: { fr: "Texture sinistre", en: "Sinister texture", zh: "阴森质感" }, file: f(382), value: 0.5 },
      { key: "angoisse", label: { fr: "Angoisse sourde", en: "Dull dread", zh: "隐隐恐惧" }, file: f(49), value: 0.3 },
      { key: "nuit", label: { fr: "Nuit inquiétante", en: "Eerie night", zh: "诡异之夜" }, file: f(125), value: 0 },
      { key: "souffle", label: { fr: "Respiration", en: "Breathing", zh: "呼吸声" }, file: f(552), value: 0 },
      { key: "spectre", label: { fr: "Présence spectrale", en: "Ghostly presence", zh: "幽灵存在" }, value: 0.2, perMinute: 3, wet: 0.5, shots: [[f(165), { above: 10, len: 8, minGap: 6 }]] },
      { key: "sortilege", label: { fr: "Sortilège maléfique", en: "Evil spell", zh: "邪恶咒语" }, file: f(1053), value: 0 },
    ],
  },
  {
    id: "volcan", genres: ["universal"], category: "nature",
    name: { fr: "Volcan", en: "Volcano", zh: "火山" },
    tags: "lave feu lava fire 岩浆 火", gain: 8,
    text: {
      fr: "Un grondement d'éruption, une rumeur grave, une marmite qui bout, des bulles, un feu.",
      en: "A rumbling eruption, a deep roar, a boiling pot, bubbles, a fire.",
      zh: "隆隆的喷发、低沉的轰鸣、沸腾的锅、气泡、火。",
    },
    layers: [
      { key: "eruption", label: { fr: "Grondement d'éruption", en: "Rumbling eruption", zh: "隆隆喷发" }, file: f(40), value: 0.5 },
      { key: "rumeur", label: { fr: "Rumeur grave", en: "Deep roar", zh: "低沉轰鸣" }, file: f(378), value: 0.3 },
      { key: "bouillon", label: { fr: "Bouillonnement", en: "Boiling", zh: "沸腾" }, file: f(323), value: 0.4 },
      { key: "bulles", label: { fr: "Bulles", en: "Bubbles", zh: "气泡" }, file: f(445), value: 0 },
      { key: "feu", label: { fr: "Feu", en: "Fire", zh: "火" }, file: f(551), value: 0.2 },
    ],
  },

  // --- Science-fiction et moderne (lots GDC 2020, 2024 et 2026, prises s1001 à s1027) ---------
  {
    id: "vaisseau", genres: ["scifi"], category: "places",
    name: { fr: "Passerelle de vaisseau", en: "Starship bridge", zh: "飞船舰桥" },
    tags: "espace navire cockpit space ship spaceship 太空 飞船 驾驶舱",
    text: {
      fr: "L'intérieur feutré d'un vaisseau, son réacteur, le grondement de la coque.",
      en: "The muffled interior of a ship, its reactor, the rumble of the hull.",
      zh: "飞船内部的低沉氛围、反应堆、船体的轰鸣。",
    },
    layers: [
      { key: "interieur", label: { fr: "Intérieur feutré", en: "Muffled interior", zh: "低沉的舱内" }, file: f(1001), value: 0.7 },
      { key: "reacteur", label: { fr: "Réacteur", en: "Reactor", zh: "反应堆" }, file: f(1002), value: 0.3 },
      { key: "coque", label: { fr: "Grondement de coque", en: "Hull rumble", zh: "船体轰鸣" }, file: f(1003), value: 0 },
      { key: "ordinateurs", label: { fr: "Ordinateurs", en: "Computers", zh: "计算机" }, file: f(1028), value: 0 },
      { key: "moteur", label: { fr: "Moteur", en: "Engine", zh: "引擎" }, file: f(1029), value: 0 },
    ],
  },
  {
    id: "machines", genres: ["scifi", "cyberpunk"], category: "machines",
    name: { fr: "Salle des machines", en: "Engine room", zh: "轮机舱" },
    tags: "moteur réacteur industriel engine reactor industrial 引擎 工业",
    text: {
      fr: "Une machinerie sombre et le souffle d'une ventilation lourde.",
      en: "Dark machinery and the breath of heavy ventilation.",
      zh: "幽暗的机械与沉重通风系统的气流声。",
    },
    layers: [
      { key: "machinerie", label: { fr: "Machinerie sombre", en: "Dark machinery", zh: "幽暗机械" }, file: f(1004), value: 0.7 },
      { key: "ventilation", label: { fr: "Ventilation", en: "Ventilation", zh: "通风" }, file: f(1005), value: 0.3 },
      { key: "transformateur", label: { fr: "Transformateur", en: "Transformer", zh: "变压器" }, file: f(1030), value: 0 },
      { key: "cliquetis", label: { fr: "Cliquetis", en: "Clicking", zh: "咔嗒声" }, file: f(1031), value: 0 },
    ],
  },
  {
    id: "planete", genres: ["scifi", "horror"], category: "eerie",
    name: { fr: "Planète inconnue", en: "Unknown planet", zh: "未知星球" },
    tags: "alien extraterrestre espace étrange space strange 外星 太空 诡异",
    text: {
      fr: "Une résonance étrange et des profondeurs qui grondent, sur un monde qui n'est pas le nôtre.",
      en: "A strange resonance and rumbling depths, on a world that is not ours.",
      zh: "异样的共鸣与轰鸣的深处，在一个不属于我们的世界。",
    },
    layers: [
      { key: "resonance", label: { fr: "Résonance étrange", en: "Strange resonance", zh: "异样共鸣" }, file: f(1006), value: 0.6 },
      { key: "profondeurs", label: { fr: "Profondeurs", en: "Depths", zh: "深处" }, file: f(1007), value: 0.3 },
      { key: "vide", label: { fr: "Vide hostile", en: "Hostile void", zh: "敌意虚空" }, file: f(1032), value: 0 },
    ],
  },
  {
    id: "rue", genres: ["modern", "cyberpunk"], category: "places",
    name: { fr: "Rue de ville", en: "City street", zh: "城市街道" },
    tags: "ville circulation voitures city traffic cars urban 城市 交通 汽车",
    text: {
      fr: "Une rue calme avec la circulation au loin, une rue animée la nuit, un chantier.",
      en: "A calm street with distant traffic, a lively street at night, a building site.",
      zh: "远处有车流的安静街道、夜晚热闹的街道、工地。",
    },
    layers: [
      { key: "calme", label: { fr: "Rue calme", en: "Calm street", zh: "安静街道" }, file: f(1008), value: 0.7 },
      { key: "nuit", label: { fr: "Rue animée la nuit", en: "Lively street at night", zh: "夜晚热闹街道" }, file: f(1009), value: 0 },
      { key: "chantier", label: { fr: "Chantier", en: "Building site", zh: "工地" }, file: f(1010), value: 0 },
      { key: "circulation", label: { fr: "Circulation", en: "Traffic", zh: "车流" }, file: f(1033), value: 0 },
      { key: "sirene", label: { fr: "Sirène au loin", en: "Distant siren", zh: "远处警笛" }, file: f(1034), value: 0 },
    ],
  },
  {
    id: "pluie-ville", genres: ["modern", "cyberpunk"], category: "weather",
    name: { fr: "Pluie sur la ville", en: "Rain over the city", zh: "城市雨夜" },
    tags: "averse orage néon rain storm neon 雨 霓虹",
    text: {
      fr: "Une averse sur la chaussée avec la circulation, des tôles qui battent dans le vent.",
      en: "A downpour on the road with traffic, metal sheets rattling in the wind.",
      zh: "雨水打在车流穿行的路面上，铁皮在风中作响。",
    },
    layers: [
      { key: "averse", label: { fr: "Averse et circulation", en: "Downpour and traffic", zh: "大雨与车流" }, file: f(1011), value: 0.7 },
      { key: "toles", label: { fr: "Tôles dans le vent", en: "Metal sheets in the wind", zh: "风中铁皮" }, file: f(1012), value: 0 },
      { key: "ruelle", label: { fr: "Ruelle vide", en: "Empty back street", zh: "空荡小巷" }, file: f(1035), value: 0 },
      { key: "orage", label: { fr: "Orage sur la ville", en: "Storm over the city", zh: "城市雷雨" }, file: f(1036), value: 0 },
      { key: "neon", label: { fr: "Bourdonnement électrique", en: "Electric hum", zh: "电流嗡鸣" }, file: f(1037), value: 0 },
    ],
  },
  {
    id: "metro", genres: ["modern", "cyberpunk"], category: "places",
    name: { fr: "Métro et gare", en: "Subway and station", zh: "地铁与车站" },
    tags: "train quai subway underground platform 火车 站台",
    text: {
      fr: "Un quai de métro, un hall de gare, le hall d'une station, l'intérieur d'une rame, un train qui passe.",
      en: "A subway platform, a station concourse, a metro entrance hall, inside a carriage, a passing train.",
      zh: "地铁站台、火车站大厅、地铁站入口大厅、车厢内部、驶过的列车。",
    },
    layers: [
      { key: "quai", label: { fr: "Station de métro", en: "Subway station", zh: "地铁站" }, file: f(1013), value: 0.7 },
      { key: "gare", label: { fr: "Hall de gare", en: "Station concourse", zh: "车站大厅" }, file: f(1014), value: 0 },
      { key: "hall", label: { fr: "Hall du métro", en: "Metro entrance hall", zh: "地铁入口大厅" }, file: f(1015), value: 0 },
      { key: "rame", label: { fr: "Dans la rame", en: "Inside the carriage", zh: "车厢内" }, file: f(1016), value: 0 },
      { key: "passage", label: { fr: "Passage d'un train", en: "Passing train", zh: "列车驶过" }, file: f(1017), value: 0.3 },
    ],
  },
  {
    id: "bureau", genres: ["modern"], category: "places",
    name: { fr: "Bureau", en: "Office", zh: "办公室" },
    tags: "open space entreprise travail office work 工作 公司",
    text: {
      fr: "Un open space, une fenêtre ouverte sur la rue, la climatisation, une fontaine à eau.",
      en: "An open-plan office, a window open on the street, air conditioning, a water cooler.",
      zh: "开放式办公室、朝街的开着的窗、空调、饮水机。",
    },
    layers: [
      { key: "openspace", label: { fr: "Open space", en: "Open-plan office", zh: "开放式办公区" }, file: f(1018), value: 0.7 },
      { key: "fenetre", label: { fr: "Fenêtre sur rue", en: "Window on the street", zh: "临街窗户" }, file: f(1019), value: 0 },
      { key: "clim", label: { fr: "Climatisation", en: "Air conditioning", zh: "空调" }, file: f(1020), value: 0.3 },
      { key: "fontaine", label: { fr: "Fontaine à eau", en: "Water cooler", zh: "饮水机" }, file: f(1021), value: 0 },
      { key: "clavier", label: { fr: "Clavier", en: "Keyboard", zh: "键盘" }, file: f(1038), value: 0 },
    ],
  },
  {
    id: "hopital", genres: ["modern", "horror"], category: "places",
    name: { fr: "Hôpital", en: "Hospital", zh: "医院" },
    tags: "morgue clinique laboratoire clinic lab 太平间 诊所 实验室",
    text: {
      fr: "Un couloir d'hôpital, l'accueil d'une morgue, le bourdonnement d'une chambre froide, un respirateur.",
      en: "A hospital corridor, a morgue's reception, the hum of a cold room, a respirator.",
      zh: "医院走廊、太平间接待处、冷藏室的嗡嗡声、呼吸机。",
    },
    layers: [
      { key: "couloir", label: { fr: "Couloir d'hôpital", en: "Hospital corridor", zh: "医院走廊" }, file: f(1039), value: 0.7 },
      { key: "accueil", label: { fr: "Accueil de la morgue", en: "Morgue reception", zh: "太平间接待处" }, file: f(1022), value: 0 },
      { key: "froid", label: { fr: "Chambre froide", en: "Cold room", zh: "冷藏室" }, file: f(1023), value: 0.3 },
      { key: "respirateur", label: { fr: "Respirateur", en: "Respirator", zh: "呼吸机" }, file: f(1047), value: 0 },
    ],
  },
  {
    id: "cafeteria", genres: ["modern"], category: "crowds",
    name: { fr: "Bar et cantine", en: "Bar and canteen", zh: "酒吧与食堂" },
    tags: "pub bar cantine école restaurant foule canteen school crowd 学校 餐厅 人群",
    text: {
      fr: "Un pub animé, une cantine d'école pleine de monde.",
      en: "A lively pub, a crowded school canteen.",
      zh: "热闹的酒吧、人声鼎沸的学校食堂。",
    },
    layers: [
      { key: "pub", label: { fr: "Pub animé", en: "Lively pub", zh: "热闹酒吧" }, file: f(1040), value: 0.7 },
      { key: "cantine", label: { fr: "Cantine", en: "Canteen", zh: "食堂" }, file: f(1024), value: 0 },
    ],
  },
  {
    id: "usine", genres: ["modern", "cyberpunk"], category: "machines",
    name: { fr: "Usine", en: "Factory", zh: "工厂" },
    tags: "atelier industriel entrepôt workshop industrial warehouse 车间 工业 仓库",
    text: {
      fr: "Un atelier en pleine activité avec ses alarmes, un entrepôt en chantier, un pont roulant.",
      en: "A busy workshop with its alarms, a warehouse under construction, an overhead crane.",
      zh: "忙碌的车间与警报声、施工中的仓库、桥式起重机。",
    },
    layers: [
      { key: "atelier", label: { fr: "Atelier en activité", en: "Busy workshop", zh: "忙碌车间" }, file: f(1025), value: 0.7 },
      { key: "entrepot", label: { fr: "Entrepôt en chantier", en: "Warehouse under construction", zh: "施工中的仓库" }, file: f(1026), value: 0.3 },
      { key: "pont", label: { fr: "Pont roulant", en: "Overhead crane", zh: "桥式起重机" }, file: f(1027), value: 0 },
      { key: "vapeur", label: { fr: "Machines à vapeur", en: "Steam machines", zh: "蒸汽机械" }, file: f(1072), value: 0 },
    ],
  },
  // --- Horreur, magie, western (même lots, prises s1041 à s1058) -------------------------------
  {
    id: "cauchemar", genres: ["horror"], category: "eerie",
    name: { fr: "Cauchemar", en: "Nightmare", zh: "梦魇" },
    tags: "peur angoisse sinistre horreur fear dread sinister horror 恐惧 恐怖",
    text: {
      fr: "Des textures sinistres, une chaufferie et un tunnel inquiétants, une résonance sombre, un souffle qui pulse, une horloge.",
      en: "Sinister textures, an eerie boiler room and tunnel, a dark resonance, a pulsing breath, a clock.",
      zh: "阴森的质感、诡异的锅炉房和隧道、幽暗的共鸣、脉动的呼吸、时钟。",
    },
    layers: [
      { key: "texture", label: { fr: "Texture sinistre", en: "Sinister texture", zh: "阴森质感" }, file: f(1041), value: 0.6 },
      { key: "chaufferie", label: { fr: "Chaufferie", en: "Boiler room", zh: "锅炉房" }, file: f(1042), value: 0 },
      { key: "resonance", label: { fr: "Résonance sombre", en: "Dark resonance", zh: "幽暗共鸣" }, file: f(1043), value: 0.3 },
      { key: "souffle", label: { fr: "Souffle qui pulse", en: "Pulsing breath", zh: "脉动呼吸" }, file: f(1044), value: 0 },
      { key: "horloge", label: { fr: "Horloge", en: "Clock", zh: "时钟" }, file: f(1045), value: 0 },
      { key: "tunnel", label: { fr: "Tunnel inquiétant", en: "Eerie tunnel", zh: "诡异隧道" }, file: f(1046), value: 0 },
    ],
  },
  {
    id: "arcanes", genres: ["fantasy"], category: "magic",
    name: { fr: "Sanctuaire arcanique", en: "Arcane sanctum", zh: "奥术圣所" },
    tags: "magie sort sorcier mage portail magic spell wizard portal 魔法 法师 传送门",
    text: {
      fr: "Un flux d'énergie, un scintillement de clochettes, des cristaux, un envoûtement.",
      en: "A flow of energy, a shimmer of small bells, crystals, a spell being woven.",
      zh: "能量的流动、小铃铛的闪烁声、水晶、正在施展的魔咒。",
    },
    layers: [
      { key: "flux", label: { fr: "Flux d'énergie", en: "Energy flow", zh: "能量流动" }, file: f(1048), value: 0.6 },
      { key: "scintillement", label: { fr: "Scintillement", en: "Shimmer", zh: "闪烁" }, file: f(1049), value: 0.3 },
      { key: "cristaux", label: { fr: "Cristaux", en: "Crystals", zh: "水晶" }, file: f(1050), value: 0 },
      { key: "envoutement", label: { fr: "Envoûtement", en: "Spellbound", zh: "魔咒" }, file: f(1051), value: 0 },
    ],
  },
  {
    id: "foret-enchantee", genres: ["fantasy"], category: "magic",
    name: { fr: "Forêt enchantée", en: "Enchanted forest", zh: "魔法森林" },
    tags: "fée elfe magie bois fairy elf magic woods 精灵 魔法 树林",
    text: {
      fr: "Une nappe mystique sous les feuillus, un scintillement, des chouettes.",
      en: "A mystic drone beneath broadleaf trees, a shimmer, owls.",
      zh: "阔叶林下的神秘音色、闪烁声、猫头鹰。",
    },
    layers: [
      { key: "mystique", label: { fr: "Nappe mystique", en: "Mystic drone", zh: "神秘音色" }, file: f(1052), value: 0.6 },
      { key: "feuillus", label: { fr: "Feuillus", en: "Broadleaf trees", zh: "阔叶林" }, file: f(437), value: 0.4 },
      { key: "scintillement", label: { fr: "Scintillement", en: "Shimmer", zh: "闪烁" }, file: f(1049), value: 0.2 },
      { key: "chouettes", label: { fr: "Chouettes", en: "Owls", zh: "猫头鹰" }, file: f(438), value: 0 },
    ],
  },
  {
    id: "desert", genres: ["western", "universal"], category: "nature",
    name: { fr: "Désert", en: "Desert", zh: "沙漠" },
    tags: "sable dunes canyon sand dunes 沙 沙丘 峡谷",
    text: {
      fr: "Le vent du désert, un vent fort, des rafales.",
      en: "The desert wind, a strong wind, gusts.",
      zh: "沙漠之风、强风、阵风。",
    },
    layers: [
      { key: "vent", label: { fr: "Vent du désert", en: "Desert wind", zh: "沙漠之风" }, file: f(1054), value: 0.7 },
      { key: "fort", label: { fr: "Vent fort", en: "Strong wind", zh: "强风" }, file: f(150), value: 0.2 },
      { key: "rafales", label: { fr: "Rafales", en: "Gusts", zh: "阵风" }, file: f(653), value: 0 },
    ],
  },
  {
    id: "ranch", genres: ["western"], category: "places",
    name: { fr: "Ranch", en: "Ranch", zh: "牧场" },
    tags: "chevaux far west cowboy horses wild west 马 西部 牛仔",
    text: {
      fr: "Des chevaux au ranch, un pâturage, un train à vapeur qui passe.",
      en: "Horses at the ranch, a pasture, a passing steam train.",
      zh: "牧场上的马、草场、驶过的蒸汽火车。",
    },
    layers: [
      { key: "ranch", label: { fr: "Chevaux au ranch", en: "Horses at the ranch", zh: "牧场马匹" }, file: f(1055), value: 0.7 },
      { key: "paturage", label: { fr: "Pâturage", en: "Pasture", zh: "草场" }, file: f(510), value: 0.3 },
      { key: "vapeur", label: { fr: "Train à vapeur", en: "Steam train", zh: "蒸汽火车" }, file: f(1056), value: 0 },
    ],
  },
  {
    id: "temple", genres: ["fantasy", "universal"], category: "places",
    name: { fr: "Cour du temple", en: "Temple courtyard", zh: "寺院庭院" },
    tags: "monastère sanctuaire cloches monastery shrine bells 寺庙 钟",
    text: {
      fr: "La cour d'un temple en journée, des cloches au loin.",
      en: "A temple courtyard by day, distant bells.",
      zh: "白天的寺院庭院、远处的钟声。",
    },
    layers: [
      { key: "cour", label: { fr: "Cour du temple", en: "Temple courtyard", zh: "寺院庭院" }, file: f(1058), value: 0.7 },
      { key: "cloches", label: { fr: "Cloches au loin", en: "Distant bells", zh: "远处钟声" }, file: f(618), value: 0.2 },
    ],
  },
  // --- Fantasy : lieux courants (mêmes lots, prises s1059 à s1072) -----------------------------
  {
    id: "marche", genres: ["fantasy", "modern"], category: "crowds",
    name: { fr: "Marché", en: "Market", zh: "集市" },
    tags: "foule place ville bazar crowd square town bazaar 人群 广场 城镇",
    text: {
      fr: "Une grand-place animée, un marché de nuit, une place de village, des cloches au loin.",
      en: "A busy main square, a night market, a village square, distant bells.",
      zh: "热闹的大广场、夜市、村庄广场、远处的钟声。",
    },
    layers: [
      { key: "place", label: { fr: "Grand-place animée", en: "Busy main square", zh: "热闹大广场" }, file: f(1059), value: 0.7 },
      { key: "nuit", label: { fr: "Marché de nuit", en: "Night market", zh: "夜市" }, file: f(1060), value: 0 },
      { key: "village", label: { fr: "Place de village", en: "Village square", zh: "村庄广场" }, file: f(1061), value: 0 },
      { key: "cloches", label: { fr: "Cloches au loin", en: "Distant bells", zh: "远处钟声" }, file: f(618), value: 0 },
    ],
  },
  {
    id: "grande-salle", genres: ["fantasy"], category: "places",
    name: { fr: "Grande salle", en: "Great hall", zh: "大厅" },
    tags: "château église cathédrale abbaye trône castle church cathedral abbey throne 城堡 教堂 王座",
    text: {
      fr: "Des murmures sous une voûte, les cloches de la tour, un feu dans la cheminée.",
      en: "Murmurs beneath a vault, the tower bells, a fire in the hearth.",
      zh: "穹顶下的低语、塔楼的钟声、壁炉里的火。",
    },
    layers: [
      { key: "murmures", label: { fr: "Murmures sous la voûte", en: "Murmurs beneath the vault", zh: "穹顶下的低语" }, file: f(1062), value: 0.7 },
      { key: "cloches", label: { fr: "Cloches de la tour", en: "Tower bells", zh: "塔楼钟声" }, file: f(1063), value: 0 },
      { key: "cheminee", label: { fr: "Feu de cheminée", en: "Hearth fire", zh: "壁炉之火" }, file: f(615), value: 0.3 },
    ],
  },
  {
    id: "egouts", genres: ["fantasy", "modern"], category: "places",
    name: { fr: "Égouts", en: "Sewers", zh: "下水道" },
    tags: "souterrain canal donjon gouttes underground sewer dungeon drips 地下 地牢 滴水",
    text: {
      fr: "Des gouttes sur le métal, un écoulement souterrain, un tunnel inquiétant.",
      en: "Drips on metal, an underground stream, an eerie tunnel.",
      zh: "滴在金属上的水、地下水流、诡异的隧道。",
    },
    layers: [
      { key: "gouttes", label: { fr: "Gouttes sur le métal", en: "Drips on metal", zh: "金属上的滴水" }, file: f(1064), value: 0.6 },
      { key: "ecoulement", label: { fr: "Écoulement souterrain", en: "Underground stream", zh: "地下水流" }, file: f(372), value: 0.5 },
      { key: "tunnel", label: { fr: "Tunnel inquiétant", en: "Eerie tunnel", zh: "诡异隧道" }, file: f(1046), value: 0 },
    ],
  },
  {
    id: "jungle", genres: ["universal"], category: "nature",
    name: { fr: "Jungle", en: "Jungle", zh: "丛林" },
    tags: "forêt tropicale cigales insectes rainforest tropical cicadas insects 热带 雨林 蝉",
    text: {
      fr: "Les cigales au matin, les grillons le soir, une nuit humide pleine d'insectes.",
      en: "Cicadas in the morning, crickets in the evening, a humid night full of insects.",
      zh: "清晨的蝉鸣、傍晚的蟋蟀、虫鸣不断的潮湿夜晚。",
    },
    layers: [
      { key: "matin", label: { fr: "Jungle au matin", en: "Jungle in the morning", zh: "清晨丛林" }, file: f(1065), value: 0.7 },
      { key: "soir", label: { fr: "Jungle le soir", en: "Jungle in the evening", zh: "傍晚丛林" }, file: f(1066), value: 0 },
      { key: "nuit", label: { fr: "Nuit humide", en: "Humid night", zh: "潮湿之夜" }, file: f(1067), value: 0 },
    ],
  },
  {
    id: "blizzard", genres: ["universal"], category: "weather",
    name: { fr: "Blizzard", en: "Blizzard", zh: "暴风雪" },
    tags: "neige hiver glace froid tempête snow winter ice cold storm 雪 冬 冰",
    text: {
      fr: "Un vent d'hiver qui siffle, la glace qui craque, une tempête, le vent sous la porte.",
      en: "A whistling winter wind, cracking ice, a gale, wind under the door.",
      zh: "呼啸的冬风、冰层的碎裂声、狂风、门缝下的风。",
    },
    layers: [
      { key: "hiver", label: { fr: "Vent d'hiver", en: "Winter wind", zh: "冬风" }, file: f(1068), value: 0.7 },
      { key: "glace", label: { fr: "Glace qui craque", en: "Cracking ice", zh: "冰层碎裂" }, file: f(1069), value: 0 },
      { key: "tempete", label: { fr: "Vent de tempête", en: "Gale", zh: "狂风" }, file: f(547), value: 0.3 },
      { key: "porte", label: { fr: "Sifflement sous la porte", en: "Whistling under the door", zh: "门缝呼啸" }, file: f(148), value: 0 },
    ],
  },
  {
    id: "forge", genres: ["fantasy", "western"], category: "places",
    name: { fr: "Forge", en: "Forge", zh: "铁匠铺" },
    tags: "forgeron enclume marteau atelier blacksmith anvil hammer smithy 铁匠 铁砧 锤",
    text: {
      fr: "Des coups de marteau dans l'atelier, le feu de la forge.",
      en: "Hammer blows in the workshop, the forge fire.",
      zh: "作坊里的锤击声、锻炉的火。",
    },
    layers: [
      { key: "marteau", label: { fr: "Coups de marteau", en: "Hammer blows", zh: "锤击声" }, file: f(1070), value: 0.6 },
      { key: "feu", label: { fr: "Feu de forge", en: "Forge fire", zh: "锻炉之火" }, file: f(551), value: 0.5 },
    ],
  },
  {
    id: "bataille", genres: ["fantasy"], category: "combat",
    name: { fr: "Champ de bataille", en: "Battlefield", zh: "战场" },
    tags: "guerre armée mêlée soldats épées war army melee soldiers swords 战争 军队 混战 士兵",
    text: {
      fr: "La mêlée, une armée qui approche, des troupes en marche, le fer qui s'entrechoque, puis les blessés ou la victoire.",
      en: "The melee, an approaching army, marching troops, clashing steel, then the wounded or the victory.",
      zh: "混战、逼近的军队、行进的部队、兵刃相交，然后是伤者或胜利。",
    },
    layers: [
      { key: "melee", label: { fr: "Mêlée", en: "Melee", zh: "混战" }, file: f(1074), value: 0.7 },
      { key: "approche", label: { fr: "Armée qui approche", en: "Approaching army", zh: "逼近的军队" }, file: f(1075), value: 0 },
      { key: "marche", label: { fr: "Troupes en marche", en: "Marching troops", zh: "行进的部队" }, file: f(1076), value: 0 },
      { key: "fer", label: { fr: "Fer contre fer", en: "Clashing steel", zh: "兵刃相交" }, value: 0.4, perMinute: 30, wet: 0.2,
        shots: [["b0001.m4a", { above: 12, minGap: 1.5, pre: 0.05, len: 1.8 }], ["b0006.m4a", { above: 12, minGap: 1.0, pre: 0.05, len: 1.2 }], ["b0005.m4a", { above: 12, minGap: 1.5, pre: 0.05, len: 2.2 }]] },
      { key: "cris", label: { fr: "Cris de guerre", en: "War cries", zh: "战吼" }, value: 0, perMinute: 4, wet: 0.2, shots: [["b0108.m4a", { above: 3, minGap: 2.5, pre: 0.2, len: 4 }]] },
      { key: "blesses", label: { fr: "Blessés", en: "The wounded", zh: "伤者" }, file: f(1077), value: 0 },
      { key: "victoire", label: { fr: "Victoire", en: "Victory", zh: "胜利" }, file: f(1078), value: 0 },
      { key: "camp", label: { fr: "Camp inquiet", en: "Uneasy camp", zh: "不安的营地" }, file: f(1079), value: 0 },
    ],
  },
  {
    id: "navire", genres: ["fantasy", "western"], category: "water",
    name: { fr: "Navire", en: "Sailing ship", zh: "帆船" },
    tags: "bateau voilier pont mer pirates cordages bateau ship boat deck sea pirates rigging 船 甲板 海 海盗",
    text: {
      fr: "La mer contre la coque, le bois qui craque, les poulies et les cordages, le vent dans les voiles, des mouettes, des coups de canon.",
      en: "The sea against the hull, creaking wood, pulleys and rigging, wind in the sails, gulls, cannon fire.",
      zh: "拍打船身的海浪、吱嘎作响的木头、滑轮和缆绳、风中的船帆、海鸥、炮声。",
    },
    layers: [
      { key: "mer", label: { fr: "Mer contre la coque", en: "Sea against the hull", zh: "拍打船身的海浪" }, file: f(1080), value: 0.7 },
      { key: "coque", label: { fr: "Coque qui craque", en: "Creaking hull", zh: "吱嘎作响的船身" }, file: f(1081), value: 0.5 },
      { key: "poulies", label: { fr: "Poulies et cordages", en: "Pulleys and rigging", zh: "滑轮和缆绳" }, file: f(1082), value: 0.3 },
      { key: "voiles", label: { fr: "Vent dans les voiles", en: "Wind in the sails", zh: "风中的船帆" }, file: f(1083), value: 0 },
      { key: "mouettes", label: { fr: "Mouettes", en: "Gulls", zh: "海鸥" }, file: f(1084), value: 0 },
      { key: "canons", label: { fr: "Coups de canon", en: "Cannon fire", zh: "炮声" }, value: 0, perMinute: 4, wet: 0.3, shots: [["b0119.m4a", { whole: true }], ["b0120.m4a", { whole: true }], ["b0018.m4a", { whole: true }], ["b0017.m4a", { whole: true }]] },
    ],
  },
  {
    id: "marais", genres: ["universal", "horror"], category: "nature",
    name: { fr: "Marais", en: "Swamp", zh: "沼泽" },
    tags: "marécage grenouilles crapauds mangrove bayou swamp marsh frogs toads 沼泽 青蛙 红树林",
    text: {
      fr: "Un chœur de grenouilles au crépuscule, une mangrove inquiétante, une nuit humide.",
      en: "A chorus of frogs at dusk, an eerie mangrove, a humid night.",
      zh: "黄昏时的蛙鸣合唱、诡异的红树林、潮湿的夜晚。",
    },
    layers: [
      { key: "grenouilles", label: { fr: "Grenouilles au crépuscule", en: "Frogs at dusk", zh: "黄昏蛙鸣" }, file: f(1085), value: 0.7 },
      { key: "mangrove", label: { fr: "Mangrove inquiétante", en: "Eerie mangrove", zh: "诡异的红树林" }, file: f(1086), value: 0.4 },
      { key: "nuit", label: { fr: "Nuit au marais", en: "Night in the swamp", zh: "沼泽之夜" }, file: f(1087), value: 0 },
      { key: "insectes", label: { fr: "Insectes", en: "Insects", zh: "虫鸣" }, file: f(1067), value: 0 },
    ],
  },
  {
    id: "prison", genres: ["fantasy", "horror"], category: "places",
    name: { fr: "Prison et cachots", en: "Prison and dungeon cells", zh: "监狱与地牢" },
    tags: "cachot geôle donjon cellule chaînes jail dungeon cell chains 监狱 地牢 牢房 锁链",
    text: {
      fr: "Une salle de pierre vide, des gouttes, des chaînes qui traînent, une porte de fer qui grince, des prisonniers qui gémissent.",
      en: "An empty stone room, drips, dragging chains, a creaking iron door, moaning prisoners.",
      zh: "空荡的石室、滴水、拖动的锁链、吱嘎作响的铁门、呻吟的囚犯。",
    },
    layers: [
      { key: "cachot", label: { fr: "Salle de pierre", en: "Stone room", zh: "石室" }, file: f(1088), value: 0.6 },
      { key: "gouttes", label: { fr: "Gouttes et courant d'air", en: "Drips and draught", zh: "滴水与穿堂风" }, file: f(1089), value: 0.5 },
      { key: "grotte", label: { fr: "Cachot souterrain", en: "Underground cell", zh: "地下牢房" }, file: f(1090), value: 0 },
      { key: "chaines", label: { fr: "Chaînes", en: "Chains", zh: "锁链" }, value: 0.4, perMinute: 4, wet: 0.4,
        shots: [["b0102.m4a", { above: 12, minGap: 1.0, pre: 0.05, len: 1.2 }], ["b0103.m4a", { whole: true }], ["b0104.m4a", { whole: true }]] },
      { key: "portes", label: { fr: "Portes de fer", en: "Iron doors", zh: "铁门" }, value: 0.3, perMinute: 1.5, wet: 0.4,
        shots: [["b0109.m4a", { whole: true }], ["b0110.m4a", { whole: true }], ["b0105.m4a", { above: 12, minGap: 2, pre: 0.05, len: 2.2 }]] },
      { key: "prisonniers", label: { fr: "Prisonniers qui gémissent", en: "Moaning prisoners", zh: "呻吟的囚犯" }, file: f(1077), value: 0 },
    ],
  },
  {
    id: "route", genres: ["fantasy", "western"], category: "animals",
    name: { fr: "Sur la route", en: "On the road", zh: "旅途中" },
    tags: "voyage chevaux charrette attelage cavalier galop travel horses cart wagon rider gallop 旅行 马 马车",
    text: {
      fr: "Un cheval au pas, un trot sur les pavés, une charrette qui roule, un galop ; de temps en temps, un cheval qui s'ébroue.",
      en: "A horse at a walk, a trot on cobbles, a rolling cart, a gallop; now and then, a snorting horse.",
      zh: "缓行的马、石板路上的小跑、滚动的马车、疾驰；不时传来马的响鼻。",
    },
    layers: [
      { key: "pas", label: { fr: "Cheval au pas", en: "Horse at a walk", zh: "缓行的马" }, file: f(1091), value: 0.7 },
      { key: "charrette", label: { fr: "Charrette", en: "Cart", zh: "马车" }, file: f(1093), value: 0.5 },
      { key: "trot", label: { fr: "Trot sur les pavés", en: "Trot on cobbles", zh: "石板路上的小跑" }, file: f(1092), value: 0 },
      { key: "galop", label: { fr: "Galop", en: "Gallop", zh: "疾驰" }, file: f(1094), value: 0 },
      { key: "ebrouements", label: { fr: "Chevaux qui s'ébrouent", en: "Snorting horses", zh: "马打响鼻" }, value: 0.3, perMinute: 2,
        shots: [["b0143.m4a", { whole: true }], ["b0067.m4a", { whole: true }], ["b0068.m4a", { whole: true }], ["b0135.m4a", { whole: true }]] },
    ],
  },
  {
    id: "souk", genres: ["fantasy"], category: "crowds",
    name: { fr: "Souk", en: "Souk", zh: "露天集市" },
    tags: "marché oriental bazar désert caravane market bazaar desert caravan 集市 沙漠 商队",
    text: {
      fr: "Les marchands qui crient dans le souk, un village dans un canyon, l'appel à la prière la nuit, le silence du désert.",
      en: "Merchants calling in the souk, a village in a canyon, the night call to prayer, the silent desert.",
      zh: "集市里叫卖的商人、峡谷中的村庄、夜晚的祷告声、寂静的沙漠。",
    },
    layers: [
      { key: "souk", label: { fr: "Souk animé", en: "Busy souk", zh: "热闹的集市" }, file: f(1095), value: 0.7 },
      { key: "village", label: { fr: "Village du canyon", en: "Canyon village", zh: "峡谷村庄" }, file: f(1096), value: 0 },
      { key: "priere", label: { fr: "Appel à la prière, la nuit", en: "Night call to prayer", zh: "夜晚的祷告声" }, file: f(1097), value: 0 },
      { key: "canyon", label: { fr: "Canyon désert", en: "Empty canyon", zh: "空旷的峡谷" }, file: f(1098), value: 0 },
    ],
  },
];

// --- Pistes à la carte : chaque piste d'une ambiance s'ajoute seule, ou se pose sur la carte ------

/** Identifiant d'une piste seule : « piste:<ambiance>/<curseur> ». */
export const TRACK = "piste:";
export const trackId = (set: string, key: string) => `${TRACK}${set}/${key}`;
/** Volume de départ d'une piste ajoutée seule */
const TRACK_VALUE = 0.8;
/** Portée proposée d'une piste posée sur la carte, en cases */
const TRACK_RADIUS = 8;

/** La piste et son ambiance, si l'identifiant en désigne une. */
function trackOf(id: string) {
  if (!id.startsWith(TRACK)) return undefined;
  const [setId, key] = id.slice(TRACK.length).split("/");
  const parent = SETS.find((set) => set.id === setId);
  const layer = parent?.layers.find((candidate) => candidate.key === key);
  return parent && layer ? { parent, layer } : undefined;
}

// Une piste donne toujours le même objet : le moteur garde ainsi ce qu'il joue.
const trackSets = new Map<string, SetDef | undefined>();
const trackSounds = new Map<string, (SourceSound & Catalogued & { name: Text }) | undefined>();

/** Une piste seule, vue comme une ambiance d'un seul curseur. */
function trackSet(id: string) {
  if (!trackSets.has(id)) {
    const found = trackOf(id);
    trackSets.set(
      id,
      found && {
        id, parent: found.parent.id, name: found.layer.label, text: found.parent.name, genres: found.parent.genres,
        category: found.parent.category, tags: found.parent.tags, gain: found.parent.gain, layers: [{ ...found.layer, value: TRACK_VALUE }],
      },
    );
  }
  return trackSets.get(id);
}

/** Une piste qui joue un fichier en continu, vue comme un son à poser (les ponctuels n'en sont pas). */
function trackSound(id: string) {
  if (!trackSounds.has(id)) {
    const found = trackOf(id);
    trackSounds.set(
      id,
      found && "file" in found.layer
        ? { id, name: found.layer.label, genres: found.parent.genres, category: found.parent.category, tags: found.parent.tags, file: found.layer.file, gain: found.parent.gain, radius: TRACK_RADIUS }
        : undefined,
    );
  }
  return trackSounds.get(id);
}

export const setById = (id: string) => (id.startsWith(TRACK) ? trackSet(id) : SETS.find((set) => set.id === id));

/** Les curseurs d'une ambiance et leur position de départ (le tonnerre a aussi sa distance). */
export function defaultValues(set: SetDef): Record<string, number> {
  const values: Record<string, number> = {};
  for (const layer of set.layers) {
    values[layer.key] = layer.value;
    if ("thunder" in layer && layer.thunder) values.distance = 0.4;
  }
  return values;
}

/** Fichiers d'une ambiance, chacun une fois. */
export const setFiles = (set: SetDef) => [...new Set(set.layers.flatMap((layer) => ("file" in layer ? [layer.file] : "blend" in layer ? layer.blend : layer.shots.map(([file]) => file))))];

// --- Sons de la météo : chaque météo de Tempest! a son fond, plus fort quand elle est intense ----

/** Fond de chaque météo qui s'entend (les autres sont muettes), et correction de niveau en dB. */
export const WEATHER_BEDS: Partial<Record<string, { file: string; gain?: number }>> = {
  rain: { file: f(265) },
  hail: { file: f(624) },
  snow: { file: f(305), gain: -8 },
  wind: { file: f(277) },
  sand: { file: f(150) },
  embers: { file: f(551), gain: -4 },
  leaves: { file: f(437), gain: -3 },
  fireflies: { file: f(362), gain: -4 },
  bubbles: { file: f(445), gain: -4 },
};

/** Coups de tonnerre des éclairs : ceux de l'ambiance Orage. */
export const THUNDER_SOURCES: [string, ShotSource][] = (() => {
  const layer = SETS.find((set) => set.id === "orage")!.layers.find((candidate) => candidate.key === "tonnerre")!;
  return "shots" in layer ? layer.shots : [];
})();

// --- Sources sonores : un son posé sur un objet de la carte, entendu selon la distance ----------

export interface SourceSound extends Partial<Omit<Catalogued, "id" | "name">> {
  id: string;
  /** Un son de la bibliothèque a son nom dans chaque langue ; un lien direct, celui que lui donne le MJ. */
  name: Text | string;
  file: string;
  /** Correction de niveau, en dB */
  gain?: number;
  /** Rayon proposé, en cases */
  radius: number;
  /** Son par lien direct : `file` est l'adresse du fichier, lu en continu (voir linkSound). */
  link?: boolean;
}

export const SOURCE_SOUNDS: (SourceSound & Catalogued & { name: Text })[] = [
  { id: "feu", genres: ["universal"], category: "fire", name: { fr: "Feu de camp", en: "Campfire", zh: "篝火" }, file: f(615), radius: 6 },
  { id: "chaudron", genres: ["universal"], category: "fire", name: { fr: "Feu sous un chaudron", en: "Fire under a cauldron", zh: "锅下之火" }, file: f(551), radius: 5 },
  { id: "poele", genres: ["universal"], category: "fire", name: { fr: "Poêle", en: "Stove", zh: "火炉" }, file: f(242), radius: 4, gain: 3 },
  { id: "marmite", genres: ["universal"], category: "fire", name: { fr: "Marmite qui bout", en: "Boiling pot", zh: "沸腾的锅" }, file: f(323), radius: 4 },
  { id: "ruisseau", genres: ["universal"], category: "water", name: { fr: "Ruisseau", en: "Stream", zh: "小溪" }, file: f(391), radius: 8 },
  { id: "cascade", genres: ["universal"], category: "water", name: { fr: "Cascade", en: "Waterfall", zh: "瀑布" }, file: f(258), radius: 14 },
  { id: "ressac", genres: ["universal"], category: "water", name: { fr: "Ressac", en: "Surf", zh: "拍岸浪" }, file: f(628), radius: 16 },
  { id: "taverne", genres: ["fantasy"], category: "places", name: { fr: "Salle animée", en: "Lively room", zh: "热闹大厅" }, file: f(622), radius: 8 },
  { id: "cloches", genres: ["fantasy"], category: "places", name: { fr: "Cloches", en: "Bells", zh: "钟声" }, file: f(618), radius: 20 },
  { id: "ruche", genres: ["universal"], category: "animals", name: { fr: "Ruche", en: "Beehive", zh: "蜂巢" }, file: f(1099), radius: 4 },
  { id: "grillon", genres: ["universal"], category: "animals", name: { fr: "Grillon", en: "Cricket", zh: "蟋蟀" }, file: f(318), radius: 4 },
  { id: "chouettes", genres: ["universal"], category: "animals", name: { fr: "Chouettes", en: "Owls", zh: "猫头鹰" }, file: f(438), radius: 12 },
  { id: "souffle", genres: ["horror", "fantasy"], category: "eerie", name: { fr: "Respiration", en: "Breathing", zh: "呼吸声" }, file: f(552), radius: 5, gain: 6 },
  { id: "sinistre", genres: ["horror", "fantasy"], category: "eerie", name: { fr: "Présence sinistre", en: "Sinister presence", zh: "阴森存在" }, file: f(382), radius: 8, gain: 6 },
  { id: "eruption", genres: ["universal"], category: "nature", name: { fr: "Grondement de volcan", en: "Volcano rumble", zh: "火山轰鸣" }, file: f(40), radius: 20, gain: 4 },
  { id: "reacteur", genres: ["scifi"], category: "machines", name: { fr: "Réacteur", en: "Reactor", zh: "反应堆" }, file: f(1002), radius: 8 },
  { id: "ventilation", genres: ["scifi", "modern", "cyberpunk"], category: "machines", name: { fr: "Ventilation", en: "Ventilation", zh: "通风" }, file: f(1005), radius: 6 },
  { id: "fontaine", genres: ["modern"], category: "machines", name: { fr: "Fontaine à eau", en: "Water cooler", zh: "饮水机" }, file: f(1021), radius: 3 },
  { id: "train", genres: ["modern", "cyberpunk"], category: "places", name: { fr: "Train qui passe", en: "Passing train", zh: "驶过的列车" }, file: f(1017), radius: 25 },
  { id: "transformateur", genres: ["scifi", "modern", "cyberpunk"], category: "machines", name: { fr: "Transformateur", en: "Transformer", zh: "变压器" }, file: f(1030), radius: 4 },
  { id: "horloge", genres: ["horror", "fantasy", "modern"], category: "eerie", name: { fr: "Horloge", en: "Clock", zh: "时钟" }, file: f(1045), radius: 4 },
  { id: "cristal", genres: ["fantasy"], category: "magic", name: { fr: "Cristal magique", en: "Magic crystal", zh: "魔法水晶" }, file: f(1050), radius: 4 },
  { id: "energie", genres: ["fantasy"], category: "magic", name: { fr: "Énergie magique", en: "Magic energy", zh: "魔法能量" }, file: f(1048), radius: 6 },
  { id: "cheval", genres: ["western", "fantasy"], category: "animals", name: { fr: "Cheval au trot", en: "Trotting horse", zh: "小跑的马" }, file: f(1057), radius: 6 },
  { id: "vapeur", genres: ["western"], category: "places", name: { fr: "Train à vapeur", en: "Steam train", zh: "蒸汽火车" }, file: f(1056), radius: 25 },
  { id: "cerf", genres: ["universal"], category: "animals", name: { fr: "Cerf qui brame", en: "Roaring stag", zh: "鸣叫的雄鹿" }, file: f(1073), radius: 15 },
];

export const sourceSoundById = (id: string) => (id.startsWith(TRACK) ? trackSound(id) : SOURCE_SOUNDS.find((sound) => sound.id === id));
/** Nom affiché d'un son posé. */
export const soundName = (sound: SourceSound) => (typeof sound.name === "string" ? sound.name : say(sound.name));

/** Le dossier des prises : /sons/ en dev (voir vite.config.ts), ou leur hébergement. */
export const SOUNDS_URL: string = import.meta.env.VITE_SONS_URL ?? "/sons/";

// --- Sons par lien direct (abonnés) : un fichier audio hébergé ailleurs, choisi par le MJ ---------

/** Le « son » ou l'« ambiance » d'une entrée qui joue un lien direct. */
export const LINK = "lien";
/**
 * Niveau d'un lien à plein volume, en dB : une musique du commerce sort bien plus fort que nos
 * prises (normalisées autour de -20 dB) ; le MJ ajuste ensuite au curseur.
 */
export const LINK_GAIN = -12;
/** Plus long lien gardé : la place de la scène est comptée. */
export const MAX_LINK = 500;

/** Le lien, s'il est utilisable : une adresse https (Owlbear refuse le http). */
export function cleanLink(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > MAX_LINK) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Nom proposé pour un lien : celui du fichier, sans extension (ou le site). */
export function linkName(url: string) {
  try {
    const parsed = new URL(url);
    const file = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_-]+/g, " ").trim();
    return (file || parsed.hostname).slice(0, 40);
  } catch {
    return url.slice(0, 40);
  }
}

/** Nom affiché d'un fond sonore : celui de son ambiance, ou celui de son lien. */
export function ambienceName(entry: { set: string; url?: string; name?: string }) {
  if (entry.set === LINK) return entry.name || linkName(entry.url ?? "");
  const set = setById(entry.set);
  return set ? say(set.name) : "";
}

/** Son posé par lien direct, défini à la volée. */
export const linkSound = (url: string, name: string): SourceSound => ({ id: `${LINK}:${url}`, name, file: url, radius: 8, link: true });
