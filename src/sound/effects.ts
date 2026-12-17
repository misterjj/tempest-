// Bruitages : des sons joués une fois, quand le MJ appuie sur leur bouton, chez tous les joueurs.
// Chacun tire au hasard une variante parmi ses prises (découpées comme le tonnerre, voir analysis.ts),
// pour ne pas sonner deux fois pareil. Prises « b0001.m4a »… (lots GDC de Sonniss, voir sets.ts).
// Fichier de données pur.

import type { ShotSource } from "./analysis";
import type { Catalogued } from "./sets";

export interface EffectDef extends Catalogued {
  shots: [string, ShotSource][];
  /** Correction de niveau, en dB */
  gain?: number;
}

const b = (n: number) => `b${String(n).padStart(4, "0")}.m4a`;

export const EFFECTS: EffectDef[] = [
  { id: "epee", category: "combat", genres: ["fantasy"], name: { fr: "Coup d'épée", en: "Sword strike", zh: "剑击" },
    shots: [[b(1), { above: 12, minGap: 1.5, pre: 0.05, len: 1.8 }], [b(2), { whole: true }]] },
  { id: "hache", category: "combat", genres: ["fantasy"], name: { fr: "Coup de hache", en: "Axe blow", zh: "斧击" },
    shots: [[b(3), { above: 12, minGap: 1.5, pre: 0.05, len: 2.2 }]] },
  { id: "baton", category: "combat", genres: ["fantasy"], name: { fr: "Coup de bâton", en: "Staff blow", zh: "棍击" },
    shots: [[b(4), { above: 12, minGap: 0.5, pre: 0.05, len: 0.6 }]] },
  { id: "bouclier", category: "combat", genres: ["fantasy"], name: { fr: "Coup sur un bouclier", en: "Shield block", zh: "盾牌格挡" },
    shots: [[b(5), { above: 12, minGap: 1.5, pre: 0.05, len: 2.2 }]] },
  { id: "coup-lourd", category: "combat", genres: ["fantasy", "universal"], name: { fr: "Coup lourd", en: "Heavy blow", zh: "重击" },
    shots: [[b(6), { above: 12, minGap: 1.0, pre: 0.05, len: 1.2 }]] },
  { id: "poing", category: "combat", genres: ["universal"], name: { fr: "Coup de poing", en: "Punch", zh: "拳击" },
    shots: [[b(7), { above: 12, minGap: 0.7, pre: 0.05, len: 0.9 }], [b(8), { whole: true }], [b(9), { whole: true }]] },
  { id: "fouet", category: "combat", genres: ["universal"], name: { fr: "Coup de fouet", en: "Whip crack", zh: "鞭响" },
    shots: [[b(10), { whole: true }]] },
  { id: "os", category: "combat", genres: ["universal", "horror"], name: { fr: "Os brisé", en: "Bone break", zh: "骨折" },
    shots: [[b(11), { above: 12, minGap: 2.0, pre: 0.05, len: 2.8 }], [b(12), { whole: true }]] },
  { id: "fleche", category: "combat", genres: ["fantasy"], name: { fr: "Flèche qui file", en: "Arrow whoosh", zh: "箭矢飞过" },
    shots: [[b(13), { whole: true }]] },
  { id: "explosion", category: "explosions", genres: ["universal"], name: { fr: "Explosion", en: "Explosion", zh: "爆炸" },
    shots: [[b(14), { whole: true }], [b(15), { whole: true }], [b(16), { whole: true }]] },
  { id: "explosion-loin", category: "explosions", genres: ["universal"], name: { fr: "Explosion au loin", en: "Distant explosion", zh: "远处爆炸" },
    shots: [[b(17), { whole: true }]] },
  { id: "canon", category: "explosions", genres: ["fantasy", "western"], name: { fr: "Coup de canon", en: "Cannon shot", zh: "炮击" },
    shots: [[b(18), { whole: true }]] },
  { id: "coup-de-feu", category: "explosions", genres: ["modern", "western"], name: { fr: "Coup de feu", en: "Gunshot", zh: "枪声" },
    shots: [[b(19), { above: 12, minGap: 1.2, pre: 0.05, len: 1.5 }], [b(20), { whole: true }], [b(21), { above: 12, minGap: 3.0, pre: 0.05, len: 3.0 }]] },
  { id: "laser", category: "explosions", genres: ["scifi", "cyberpunk"], name: { fr: "Tir laser", en: "Laser shot", zh: "激光射击" },
    shots: [[b(22), { whole: true }], [b(23), { whole: true }], [b(24), { whole: true }], [b(25), { whole: true }], [b(26), { whole: true }]] },
  { id: "sort-lumiere", category: "magic", genres: ["fantasy"], name: { fr: "Sort de lumière", en: "Light spell", zh: "光明法术" },
    shots: [[b(27), { whole: true }], [b(28), { whole: true }]] },
  { id: "sort-malefique", category: "magic", genres: ["fantasy", "horror"], name: { fr: "Sort maléfique", en: "Evil spell", zh: "邪恶法术" },
    shots: [[b(29), { whole: true, len: 8 }]] },
  { id: "boule-feu", category: "magic", genres: ["fantasy"], name: { fr: "Boule de feu", en: "Fireball", zh: "火球" },
    shots: [[b(30), { whole: true }]] },
  { id: "glace", category: "magic", genres: ["fantasy"], name: { fr: "Sort de glace", en: "Ice spell", zh: "冰霜法术" },
    shots: [[b(31), { whole: true }]] },
  { id: "arc", category: "magic", genres: ["fantasy", "scifi"], name: { fr: "Arc électrique", en: "Electric arc", zh: "电弧" },
    shots: [[b(32), { whole: true }], [b(33), { whole: true }], [b(34), { whole: true }]] },
  { id: "fantome", category: "magic", genres: ["horror", "fantasy"], name: { fr: "Souffle de fantôme", en: "Ghostly whoosh", zh: "幽灵呼啸" },
    shots: [[b(35), { whole: true }], [b(36), { whole: true }], [b(37), { whole: true }], [b(38), { whole: true }]] },
  { id: "clochettes", category: "magic", genres: ["fantasy"], name: { fr: "Clochettes magiques", en: "Magic chimes", zh: "魔法铃声" },
    shots: [[b(39), { above: 12, minGap: 3.0, pre: 0.05, len: 4.0 }]] },
  { id: "tension", category: "magic", genres: ["universal"], name: { fr: "Montée de tension", en: "Rising tension", zh: "紧张升级" },
    shots: [[b(40), { whole: true }], [b(41), { whole: true }]] },
  { id: "braam", category: "magic", genres: ["universal"], name: { fr: "Coup dramatique", en: "Dramatic braam", zh: "戏剧性轰鸣" },
    shots: [[b(42), { above: 12, minGap: 3.0, pre: 0.05, len: 5.0 }], [b(43), { whole: true }], [b(44), { whole: true }]] },
  { id: "rugissement", category: "creatures", genres: ["fantasy", "universal"], name: { fr: "Rugissement", en: "Roar", zh: "咆哮" },
    shots: [[b(45), { whole: true }], [b(46), { whole: true }]] },
  { id: "grondement", category: "creatures", genres: ["fantasy", "horror"], name: { fr: "Grondement de bête", en: "Beast growl", zh: "野兽低吼" },
    shots: [[b(47), { whole: true }]] },
  { id: "orque", category: "creatures", genres: ["fantasy"], name: { fr: "Cri d'orque", en: "Orc shout", zh: "兽人吼叫" },
    shots: [[b(48), { whole: true }], [b(49), { whole: true }], [b(50), { whole: true }], [b(51), { whole: true }], [b(52), { whole: true }]] },
  { id: "monstre", category: "creatures", genres: ["fantasy", "horror"], name: { fr: "Cri de monstre", en: "Monster shriek", zh: "怪物尖叫" },
    shots: [[b(53), { whole: true }], [b(54), { whole: true }], [b(55), { whole: true }], [b(56), { whole: true }], [b(57), { whole: true }]] },
  { id: "dragon", category: "creatures", genres: ["fantasy"], name: { fr: "Apparition du dragon", en: "Dragon reveal", zh: "巨龙现身" },
    shots: [[b(58), { whole: true }]] },
  { id: "chien", category: "animals", genres: ["universal"], name: { fr: "Chien qui aboie", en: "Barking dog", zh: "狗吠" },
    shots: [[b(59), { whole: true }], [b(60), { above: 12, minGap: 1.5, pre: 0.05, len: 2.0 }], [b(61), { above: 12, minGap: 1.5, pre: 0.05, len: 2.0 }]] },
  { id: "chat", category: "animals", genres: ["universal"], name: { fr: "Miaulement", en: "Meow", zh: "猫叫" },
    shots: [[b(62), { whole: true }], [b(63), { whole: true }], [b(64), { whole: true }], [b(65), { whole: true }]] },
  { id: "coq", category: "animals", genres: ["universal"], name: { fr: "Coq", en: "Rooster", zh: "公鸡" },
    shots: [[b(66), { whole: true }]] },
  { id: "cheval", category: "animals", genres: ["universal"], name: { fr: "Cheval qui s'ébroue", en: "Horse snort", zh: "马打响鼻" },
    shots: [[b(67), { whole: true }], [b(68), { whole: true }]] },
  { id: "renard", category: "animals", genres: ["universal", "horror"], name: { fr: "Cri de renard", en: "Fox scream", zh: "狐狸尖叫" },
    shots: [[b(69), { above: 12, minGap: 2.0, pre: 0.05, len: 2.0 }]] },
  { id: "porte-grince", category: "doors", genres: ["universal"], name: { fr: "Porte qui grince", en: "Creaking door", zh: "吱呀的门" },
    shots: [[b(70), { above: 12, minGap: 3.0, pre: 0.05, len: 3.5 }], [b(71), { above: 12, minGap: 3.0, pre: 0.05, len: 3.5 }]] },
  { id: "grille", category: "doors", genres: ["universal"], name: { fr: "Grille en métal", en: "Metal gate", zh: "铁门" },
    shots: [[b(72), { above: 12, minGap: 3.0, pre: 0.05, len: 4.0 }]] },
  { id: "porte-lourde", category: "doors", genres: ["universal"], name: { fr: "Lourde porte", en: "Heavy door", zh: "沉重的门" },
    shots: [[b(73), { whole: true }], [b(74), { whole: true }], [b(75), { whole: true }]] },
  { id: "coffre", category: "doors", genres: ["fantasy"], name: { fr: "Coffre qui se ferme", en: "Chest closing", zh: "箱子合上" },
    shots: [[b(76), { whole: true }]] },
  { id: "verrou", category: "doors", genres: ["universal"], name: { fr: "Verrou", en: "Latch", zh: "门闩" },
    shots: [[b(77), { whole: true }]] },
  { id: "eboulement", category: "impacts", genres: ["universal"], name: { fr: "Éboulement", en: "Rockfall", zh: "落石" },
    shots: [[b(78), { whole: true }], [b(79), { whole: true }], [b(80), { whole: true }]] },
  { id: "bois-brise", category: "impacts", genres: ["universal"], name: { fr: "Bois brisé", en: "Wood smash", zh: "木头碎裂" },
    shots: [[b(81), { whole: true }]] },
  { id: "ferraille", category: "impacts", genres: ["universal"], name: { fr: "Ferraille qui tombe", en: "Falling scrap metal", zh: "废铁坠落" },
    shots: [[b(82), { whole: true }]] },
  { id: "verre-brise", category: "impacts", genres: ["universal"], name: { fr: "Verre brisé", en: "Breaking glass", zh: "玻璃破碎" },
    shots: [[b(83), { whole: true }], [b(84), { whole: true }], [b(85), { above: 12, minGap: 0.45, pre: 0.05, len: 0.6 }]] },
  { id: "plouf", category: "impacts", genres: ["universal"], name: { fr: "Plouf", en: "Splash", zh: "扑通" },
    shots: [[b(86), { above: 12, minGap: 1.5, pre: 0.05, len: 2.0 }], [b(87), { whole: true }], [b(88), { whole: true }]] },
  { id: "gong", category: "signals", genres: ["fantasy", "universal"], name: { fr: "Gong", en: "Gong", zh: "锣" },
    shots: [[b(89), { whole: true }]] },
  { id: "clochette", category: "signals", genres: ["universal"], name: { fr: "Clochette", en: "Hand bell", zh: "手铃" },
    shots: [[b(90), { whole: true }]] },
  { id: "sifflet-mort", category: "signals", genres: ["horror"], name: { fr: "Sifflet de la mort", en: "Death whistle", zh: "死亡哨" },
    shots: [[b(91), { whole: true }], [b(92), { whole: true }]] },
  { id: "alarme", category: "signals", genres: ["scifi", "cyberpunk"], name: { fr: "Alarme", en: "Alarm", zh: "警报" },
    shots: [[b(93), { whole: true }]] },
  { id: "sirene", category: "signals", genres: ["modern", "cyberpunk"], name: { fr: "Sirène de police", en: "Police siren", zh: "警笛" },
    shots: [[b(94), { whole: true, len: 8 }]] },
  { id: "sifflet", category: "signals", genres: ["universal"], name: { fr: "Coup de sifflet", en: "Whistle", zh: "哨声" },
    shots: [[b(95), { whole: true }], [b(96), { whole: true }]] },
  { id: "rire", category: "people", genres: ["universal"], name: { fr: "Éclat de rire", en: "Burst of laughter", zh: "大笑" },
    shots: [[b(97), { whole: true }], [b(98), { whole: true }]] },
  { id: "sursaut", category: "people", genres: ["universal"], name: { fr: "Sursaut", en: "Gasp", zh: "倒吸一口气" },
    shots: [[b(99), { whole: true }], [b(100), { whole: true }]] },
  { id: "toux", category: "people", genres: ["universal"], name: { fr: "Toux", en: "Cough", zh: "咳嗽" },
    shots: [[b(101), { whole: true }]] },
];

export const effectById = (id: string) => EFFECTS.find((effect) => effect.id === id);
export const effectFiles = (effect: EffectDef) => [...new Set(effect.shots.map(([file]) => file))];

/** Table de départ du MJ, avant qu'il choisisse les siens. */
export const DEFAULT_BOARD = ["epee", "explosion", "porte-grince", "rugissement", "sort-lumiere", "verre-brise", "gong", "chien"];
/** Boutons de la table qui jouent sans abonnement : les premiers */
export const FREE_EFFECTS = 4;
/** Boutons sur la table, au plus */
export const MAX_BOARD = 24;
