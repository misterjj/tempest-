// Moteur de lecture des ambiances, sur le modèle des logiciels d'ambiance de JDR : des fonds joués
// sans fin par longs passages enchaînés en fondu à puissance constante, des sons ponctuels tirés au
// hasard, un volume par ambiance. Tout est planifié sur l'horloge audio (pump), ce qui donne le même
// rendu en direct et hors ligne (OfflineAudioContext, pour les mesures).

import { analyse, extractEvents, type PromptInfo, type ShotEvent, type ShotSource } from "./analysis";
import { LINK_GAIN, THUNDER_SOURCES, WEATHER_BEDS, setFiles, type LayerDef, type SetDef, type SourceSound } from "./sets";
import { effectFiles, type EffectDef } from "./effects";
import type { Hearing } from "./spatial";

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const db = (value: number) => Math.pow(10, value / 20);
/** Niveau de toute prise normalisée jouée à 1, en dB */
const TARGET = -20;
/** On ne garde que 2 min 30 de chaque prise : assez pour ne pas entendre de boucle, et moins de mémoire. */
const MAX_SECONDS = 150;
/** Position d'un curseur → gain : 0 coupe, 1 joue la prise au niveau commun, en 36 dB. */
const sliderGain = (value: number) => (value <= 0.001 ? 0 : db(-36 * (1 - value)));

/** Volume du son d'une météo (avant le volume de la météo), d'après son intensité et sa présence ici. */
export const weatherBedGain = (kind: string, { intensity, presence }: { intensity: number; presence: number }) =>
  WEATHER_BEDS[kind] && intensity > 0 ? presence * sliderGain(0.6 + 0.4 * Math.min(1, intensity)) * db((WEATHER_BEDS[kind]!.gain ?? 0) - 8) : 0;

const CURVE = 64;
const FADE_IN = new Float32Array(CURVE), FADE_OUT = new Float32Array(CURVE);
for (let i = 0; i < CURVE; i++) {
  FADE_IN[i] = Math.sin(((i / (CURVE - 1)) * Math.PI) / 2);
  FADE_OUT[i] = Math.cos(((i / (CURVE - 1)) * Math.PI) / 2);
}

interface Prompt {
  buf: AudioBuffer;
  info: PromptInfo;
}

/** Les prises, chargées et analysées à la demande : une ambiance ne décode que ses fichiers. */
export class Library {
  readonly prompts = new Map<string, Prompt>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly events = new Map<string, ShotEvent<AudioBuffer>[]>();
  constructor(private readonly ctx: BaseAudioContext, private readonly base: string) {}

  need(files: string[]) {
    return Promise.all(files.map((file) => {
      let job = this.pending.get(file);
      if (!job) this.pending.set(file, (job = this.load(file)));
      return job;
    }));
  }

  private async load(file: string) {
    try {
      const response = await fetch(this.base + file);
      if (!response.ok) throw new Error(`${response.status}`);
      let buf = await this.ctx.decodeAudioData(await response.arrayBuffer());
      if (buf.duration > MAX_SECONDS) {
        const cut = this.ctx.createBuffer(buf.numberOfChannels, Math.round(MAX_SECONDS * buf.sampleRate), buf.sampleRate);
        for (let c = 0; c < buf.numberOfChannels; c++) cut.copyToChannel(buf.getChannelData(c).subarray(0, cut.length), c);
        buf = cut;
      }
      this.prompts.set(file, { buf, info: analyse(buf) });
    } catch (error) {
      // Une prise manquante coupe sa couche, pas l'ambiance.
      console.warn("[Tempest!] son illisible", file, error);
    }
  }

  shots(key: string, sources: [string, ShotSource][]) {
    let events = this.events.get(key);
    if (!events) {
      events = sources.flatMap(([file, options]) => {
        const prompt = this.prompts.get(file);
        return prompt ? extractEvents(prompt.buf, options) : [];
      });
      this.events.set(key, events);
    }
    return events;
  }
}

interface Element {
  start(at: number): void;
  stop(at: number): void;
  pump(until: number): void;
}

/** Un fond sans fin : passages de 20 à 40 s pris au hasard dans la prise, enchaînés en fondu. */
class Bed implements Element {
  private readonly out: GainNode;
  private readonly input?: GainNode;
  private live: AudioBufferSourceNode[] = [];
  private nextAt: number | null = null;
  private first = true;

  constructor(private readonly ctx: BaseAudioContext, private readonly prompt: Prompt | undefined, destination: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);
    if (!prompt) return;
    this.input = ctx.createGain();
    this.input.gain.value = db(TARGET - prompt.info.loud);
    this.input.connect(this.out);
  }

  get playable() {
    return !!this.prompt;
  }

  level(value: number, smooth = 0.3) {
    this.out.gain.setTargetAtTime(value, this.ctx.currentTime, smooth);
  }

  start(at: number) {
    if (!this.prompt) return;
    this.nextAt = at;
    this.first = true;
  }

  stop(at: number) {
    this.nextAt = null;
    for (const source of this.live) source.stop(at);
    this.live = [];
  }

  pump(until: number) {
    const prompt = this.prompt;
    if (!prompt || !this.input) return;
    while (this.nextAt !== null && this.nextAt < until) {
      const at = Math.max(this.nextAt, this.ctx.currentTime), buf = prompt.buf;
      const len = Math.min(rnd(20, 40), buf.duration * 0.4), fade = Math.min(3, len / 3);
      const offset = rnd(0, Math.max(0, buf.duration - len - 0.5));
      const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      source.buffer = buf;
      gain.gain.value = 0;
      source.connect(gain).connect(this.input);
      gain.gain.setValueCurveAtTime(FADE_IN, at, this.first ? 0.3 : fade);
      gain.gain.setValueCurveAtTime(FADE_OUT, at + len - fade, fade);
      source.start(at, offset);
      source.stop(at + len + 0.05);
      this.live.push(source);
      source.onended = () => (this.live = this.live.filter((s) => s !== source));
      this.first = false;
      this.nextAt = at + len - fade;
    }
  }
}

/**
 * Un lien direct, lu en continu et en boucle par le lecteur du navigateur, branché sur le mélange :
 * une musique d'une heure ne se charge pas d'un coup en mémoire. Le site qui l'héberge doit
 * l'autoriser (CORS) : sinon le navigateur ne laisse passer que du silence.
 */
class Stream {
  private readonly out: GainNode;
  private readonly audio?: HTMLAudioElement;
  private stopping?: ReturnType<typeof setTimeout>;
  /** Le lecteur a refusé le fichier (introuvable, format illisible) */
  failed = false;

  constructor(private readonly ctx: BaseAudioContext, url: string, destination: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);
    // Hors ligne (mesures), pas de lecteur : le lien reste muet.
    if (!(ctx instanceof AudioContext) || typeof Audio === "undefined") return;
    const audio = new Audio();
    audio.crossOrigin = "anonymous";
    audio.loop = true;
    audio.preload = "auto";
    audio.src = url;
    audio.onerror = () => {
      this.failed = true;
      console.warn("[Tempest!] lien illisible", url);
    };
    const input = ctx.createGain();
    input.gain.value = db(LINK_GAIN);
    ctx.createMediaElementSource(audio).connect(input).connect(this.out);
    this.audio = audio;
  }

  level(value: number, smooth = 0.3) {
    this.out.gain.setTargetAtTime(value, this.ctx.currentTime, smooth);
  }

  start() {
    clearTimeout(this.stopping);
    this.audio?.play().catch(() => {});
  }

  /** Se tait en fondu, puis le lecteur s'arrête (et ne télécharge plus). */
  stop(at: number) {
    this.out.gain.setTargetAtTime(0, Math.max(this.ctx.currentTime, at - 0.5), 0.08);
    clearTimeout(this.stopping);
    this.stopping = setTimeout(() => this.audio?.pause(), Math.max(0, at - this.ctx.currentTime) * 1000 + 300);
  }

  /** Oublié pour de bon : le lecteur lâche le fichier. */
  close() {
    clearTimeout(this.stopping);
    if (!this.audio) return;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
  }

  pump() {}
}

/** Une ambiance par lien direct : un seul fond, le lien, avec le volume de l'ambiance. */
export class LinkAmbience {
  on = false;
  private readonly mix: GainNode;
  private readonly stream: Stream;

  constructor(private readonly engine: Engine, readonly url: string) {
    this.mix = engine.ctx.createGain();
    this.mix.connect(engine.master);
    this.stream = new Stream(engine.ctx, url, this.mix);
  }

  get failed() {
    return this.stream.failed;
  }

  strike() {
    return false;
  }

  setMix(value: number, smooth = 0.05) {
    this.mix.gain.setTargetAtTime(value, this.engine.ctx.currentTime, smooth);
  }

  apply(_values: Record<string, number>) {}

  toggle(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (on) {
      this.stream.level(1, 0.4);
      this.stream.start();
    } else this.stream.stop(this.engine.ctx.currentTime + 0.6);
  }

  close() {
    this.stream.close();
  }

  pump(_until: number) {}
}

interface ShotStyle {
  gain: [number, number];
  pan: [number, number];
  rate: [number, number];
  attack: number;
  lp?: number;
  wet?: number;
}

/** Sons ponctuels tirés au hasard (loi de Poisson), chacun avec volume, place et hauteur variés. */
class Shots implements Element {
  perSecond = 0;
  /** Distance du tonnerre, 0 à 1 */
  distance = 0.4;
  level = 1;
  private nextAt: number | null = null;
  private live: AudioBufferSourceNode[] = [];
  private on = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    readonly events: ShotEvent<AudioBuffer>[],
    private readonly destination: AudioNode,
    private readonly reverb: AudioNode,
    private readonly style: () => ShotStyle,
  ) {}

  private gap() {
    return this.perSecond > 1e-4 ? -Math.log(1 - Math.random()) / this.perSecond : Infinity;
  }

  setRate(perSecond: number) {
    const was = this.perSecond;
    this.perSecond = perSecond;
    if (this.on && (this.nextAt === Infinity || perSecond > was * 2)) this.nextAt = this.ctx.currentTime + this.gap();
  }

  start(at: number) {
    this.on = true;
    this.nextAt = at + this.gap();
  }

  stop(at: number) {
    this.on = false;
    this.nextAt = null;
    for (const source of this.live) source.stop(at);
    this.live = [];
  }

  pump(until: number) {
    while (this.nextAt !== null && this.nextAt < until) {
      this.fire(Math.max(this.nextAt, this.ctx.currentTime));
      this.nextAt += this.gap();
    }
  }

  fire(at: number) {
    if (!this.events.length) return;
    const style = this.style(), ctx = this.ctx;
    const event = this.events[Math.floor(Math.random() * this.events.length)];
    const rate = rnd(...style.rate), duration = event.len / rate;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    const peak = event.norm * db(rnd(...style.gain)) * this.level;
    source.buffer = event.buf;
    source.playbackRate.value = rate;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(peak, at + style.attack);
    gain.gain.setValueAtTime(peak, at + duration * 0.6);
    gain.gain.linearRampToValueAtTime(0, at + duration);
    let node: AudioNode = source.connect(gain);
    if (style.lp) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = style.lp;
      node = node.connect(filter);
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd(...style.pan);
    node.connect(pan).connect(this.destination);
    if (style.wet) {
      const send = ctx.createGain();
      send.gain.value = style.wet;
      pan.connect(send).connect(this.reverb);
    }
    source.start(at, event.at);
    source.stop(at + duration + 0.05);
    this.live.push(source);
    source.onended = () => (this.live = this.live.filter((s) => s !== source));
  }
}

/** Fondu à puissance constante entre prises voisines : 0 = la première, 1 = la dernière. */
export function blendWeights(count: number, position: number) {
  if (count <= 1) return [1];
  const x = clamp(position, 0, 1) * (count - 1), i = Math.min(count - 2, Math.floor(x)), t = x - i;
  const weights = new Array<number>(count).fill(0);
  weights[i] = Math.cos((t * Math.PI) / 2);
  weights[i + 1] = Math.sin((t * Math.PI) / 2);
  return weights;
}

/** Une ambiance jouée : ses couches, son volume dans le mélange, ses curseurs. */
export class Ambience {
  readonly set: SetDef;
  on = false;
  private readonly fader: GainNode;
  private readonly mix: GainNode;
  private readonly layers: { def: LayerDef; beds: Bed[]; shots?: Shots }[] = [];
  private values: Record<string, number> = {};

  constructor(private readonly engine: Engine, set: SetDef) {
    const ctx = engine.ctx;
    this.set = set;
    this.fader = ctx.createGain();
    this.fader.gain.value = 0;
    this.mix = ctx.createGain();
    const input = ctx.createGain();
    const send = ctx.createGain();
    send.gain.value = 0.08;
    input.connect(this.fader).connect(this.mix).connect(engine.master);
    this.mix.connect(send).connect(engine.reverb);
    for (const def of set.layers) {
      const prompt = (file: string) => engine.library.prompts.get(file);
      if ("file" in def) this.layers.push({ def, beds: [new Bed(ctx, prompt(def.file), input)] });
      else if ("blend" in def) this.layers.push({ def, beds: def.blend.map((file) => new Bed(ctx, prompt(file), input)) });
      else {
        const events = engine.library.shots(`${set.id}.${def.key}`, def.shots);
        const style = def.thunder
          ? () => thunderStyle(shots.distance)
          : (): ShotStyle => ({ gain: [-8, 0], pan: [-0.7, 0.7], rate: [0.95, 1.05], attack: 0.01, wet: def.wet ?? 0.2 });
        const shots: Shots = new Shots(ctx, events, input, engine.reverb, style);
        this.layers.push({ def, beds: [], shots });
      }
    }
  }

  /** Un coup de tonnerre tout de suite (retardé selon la distance), s'il y a du tonnerre. */
  strike() {
    const thunder = this.layers.find((layer) => "thunder" in layer.def && layer.def.thunder)?.shots;
    if (!thunder) return false;
    thunder.fire(this.engine.ctx.currentTime + 0.05 + thunder.distance * rnd(0.3, 2));
    return true;
  }

  /** Volume dans le mélange (le volume de l'ambiance, fois sa part là où l'on écoute), en `smooth` secondes. */
  setMix(value: number, smooth = 0.05) {
    this.mix.gain.setTargetAtTime(value, this.engine.ctx.currentTime, smooth);
  }

  apply(values: Record<string, number>) {
    this.values = values;
    const gain = db(this.set.gain ?? 0);
    for (const { def, beds, shots } of this.layers) {
      const value = values[def.key] ?? def.value;
      if ("file" in def) beds[0].level(sliderGain(value) * gain);
      else if ("blend" in def) {
        const weights = blendWeights(beds.length, value);
        beds.forEach((bed, k) => bed.level(weights[k] * sliderGain(def.level ?? 0.85) * gain));
      } else if (shots) {
        shots.distance = values.distance ?? 0.4;
        shots.setRate(value > 0.01 ? (value * def.perMinute) / 60 : 0);
      }
    }
  }

  private get elements(): Element[] {
    return this.layers.flatMap(({ beds, shots }) => (shots ? [...beds, shots] : beds));
  }

  toggle(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    const now = this.engine.ctx.currentTime, gain = this.fader.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    // Démarrage en douceur, arrêt rapide : un son coupé doit se taire tout de suite.
    gain.setTargetAtTime(on ? 1 : 0, now, on ? 0.4 : 0.08);
    for (const element of this.elements) {
      if (on) element.start(now + 0.02);
      else element.stop(now + 0.6);
    }
    if (on) this.apply(this.values);
  }

  pump(until: number) {
    if (this.on) for (const element of this.elements) element.pump(until);
  }
}

/** Style d'un coup de tonnerre à cette distance (0 tout près, 1 très loin) : plus loin, plus sourd. */
const thunderStyle = (distance: number): ShotStyle => {
  const d = clamp(distance + rnd(-0.15, 0.15), 0, 1);
  return { gain: [-12 * d - 3, -12 * d + 1], pan: [-0.5, 0.5], rate: [1, 1], attack: 0.02 + 0.4 * d, lp: 400 + 16000 * (1 - d) ** 2, wet: 0.15 + 0.5 * d };
};

/**
 * Sons de la météo : un fond par météo, dont le volume suit l'intensité, et les coups de tonnerre
 * des éclairs, joués à l'heure dite sur l'horloge audio.
 */
export class WeatherSounds {
  private readonly beds = new Map<string, Bed>();
  private thunder?: Shots;
  private distance = 0.4;
  private readonly bus: GainNode;

  constructor(private readonly engine: Engine) {
    this.bus = engine.ctx.createGain();
    this.bus.connect(engine.master);
  }

  set volume(value: number) {
    this.bus.gain.setTargetAtTime(value, this.engine.ctx.currentTime, 0.1);
  }

  /**
   * Règle les fonds : intensité de chaque météo (0 pour la taire), et sa part là où l'on écoute (une
   * météo de zone loin de l'auditeur reste chargée, muette). Charge ce qui manque.
   */
  async apply(levels: Record<string, { intensity: number; presence: number }>) {
    const kinds = Object.keys(levels).filter((kind) => WEATHER_BEDS[kind] && levels[kind].intensity > 0);
    await this.engine.library.need(kinds.map((kind) => WEATHER_BEDS[kind]!.file));
    for (const [kind, bed] of this.beds) if (!kinds.includes(kind)) bed.level(0, 1.2);
    for (const kind of kinds) {
      let bed = this.beds.get(kind);
      if (!bed) {
        bed = new Bed(this.engine.ctx, this.engine.library.prompts.get(WEATHER_BEDS[kind]!.file), this.bus);
        bed.start(this.engine.ctx.currentTime + 0.02);
        this.beds.set(kind, bed);
      }
      // Une météo légère s'entend encore (-14 dB sous la pleine intensité), en fondu lent. À fond,
      // -8 dB : la météo sort au niveau des ambiances (mesuré hors ligne, autour de -25 dB).
      // Entrer dans une zone ou en sortir : le même fondu lent, comme on passe une porte.
      const { intensity, presence } = levels[kind];
      bed.level(weatherBedGain(kind, { intensity, presence }), 1.2);
    }
  }

  /** Charge les coups de tonnerre (une fois). */
  async loadThunder() {
    if (this.thunder) return;
    await this.engine.library.need(THUNDER_SOURCES.map(([file]) => file));
    const events = this.engine.library.shots("meteo.tonnerre", THUNDER_SOURCES);
    this.thunder = new Shots(this.engine.ctx, events, this.bus, this.engine.reverb, () => thunderStyle(this.distance));
  }

  /** Un coup de tonnerre pour un éclair vu à `at` (horloge audio) : il arrive après, selon la distance. */
  strike(at: number, distance = rnd(0.2, 0.75)) {
    if (!this.thunder) return;
    this.distance = distance;
    this.thunder.fire(Math.max(this.engine.ctx.currentTime, at + 0.05 + distance * rnd(0.3, 2)));
  }

  pump(until: number) {
    for (const bed of this.beds.values()) bed.pump(until);
  }

  stop() {
    const now = this.engine.ctx.currentTime;
    for (const bed of this.beds.values()) {
      bed.level(0, 0.08);
      bed.stop(now + 0.6);
    }
    this.beds.clear();
  }
}

/** Un son posé sur la carte : un fond, assourdi, placé et réglé selon ce qu'en entend l'auditeur. */
export class PointSource {
  private readonly bed: Bed | Stream;
  private readonly gain: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private placed = false;

  constructor(private readonly engine: Engine, readonly sound: SourceSound) {
    const ctx = engine.ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.pan = ctx.createStereoPanner();
    const input = ctx.createGain();
    input.gain.value = db(sound.gain ?? 0);
    input.connect(this.filter).connect(this.pan).connect(this.gain).connect(engine.master);
    this.bed = sound.link ? new Stream(ctx, sound.file, input) : new Bed(ctx, engine.library.prompts.get(sound.file), input);
    this.bed.level(1, 0.01);
    this.bed.start(ctx.currentTime + 0.02);
  }

  /**
   * Volume réglé par le MJ (`volume`) et ce qu'on entend d'ici, atteint en `glide` secondes environ
   * (constante de temps : les trois quarts du chemin en une fois et demie). Première pose : d'un coup.
   */
  place(hearing: Hearing, volume: number, glide = 0.15) {
    const now = this.engine.ctx.currentTime;
    const smooth = this.placed ? glide : 0.01;
    this.placed = true;
    this.gain.gain.setTargetAtTime(hearing.gain * volume, now, smooth);
    this.filter.frequency.setTargetAtTime(hearing.lowpass, now, smooth);
    this.pan.pan.setTargetAtTime(hearing.pan, now, smooth);
  }

  pump(until: number) {
    this.bed.pump(until);
  }

  stop() {
    const now = this.engine.ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, now, 0.08);
    this.bed.stop(now + 0.6);
    // Un lien retiré ne doit plus rien télécharger.
    if (this.bed instanceof Stream) {
      const stream = this.bed;
      setTimeout(() => stream.close(), 1000);
    }
  }
}

/** Le mélange : volume général, compresseur, limiteur et écrêtage doux, réverbération commune. */
export class Engine {
  readonly master: GainNode;
  readonly reverb: ConvolverNode;
  readonly library: Library;
  readonly ambiences = new Map<string, Ambience | LinkAmbience>();
  private readonly effects = new Map<string, Shots>();

  constructor(readonly ctx: BaseAudioContext, base: string) {
    this.library = new Library(ctx, base);
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    // Limiteur, puis écrêtage doux linéaire jusqu'à 0,7 : quoi que fasse le MJ, rien ne sature.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -3;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.1;
    const clip = ctx.createWaveShaper(), curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) {
      const u = i / 512 - 1, m = Math.abs(u);
      curve[i] = Math.sign(u) * (m < 0.7 ? m : 0.7 + 0.28 * Math.tanh((m - 0.7) / 0.28));
    }
    clip.curve = curve;
    this.master.connect(comp).connect(limit).connect(clip).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    const len = Math.round(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = ir.getChannelData(c);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) * 0.5;
    }
    this.reverb.buffer = ir;
    this.reverb.connect(this.master);
  }

  set volume(value: number) {
    this.master.gain.setTargetAtTime(value, this.ctx.currentTime, 0.1);
  }

  /** Un bruitage, joué une fois : une de ses variantes au hasard, à peine changée de hauteur. */
  async effect(effect: EffectDef, level: number) {
    await this.library.need(effectFiles(effect));
    let shots = this.effects.get(effect.id);
    if (!shots) {
      const gain = effect.gain ?? 0;
      const style: ShotStyle = { gain: [gain - 1, gain], pan: [-0.1, 0.1], rate: [0.96, 1.04], attack: 0.004, wet: 0.1 };
      shots = new Shots(this.ctx, this.library.shots(`bruitage:${effect.id}`, effect.shots), this.master, this.reverb, () => style);
      this.effects.set(effect.id, shots);
    }
    shots.level = level;
    shots.fire(this.ctx.currentTime + 0.03);
  }

  /** L'ambiance `id`, créée après le chargement de ses prises. */
  async ambience(id: string, set: SetDef) {
    await this.library.need(setFiles(set));
    let ambience = this.ambiences.get(id);
    if (ambience instanceof LinkAmbience) {
      this.remove(id);
      ambience = undefined;
    }
    if (!ambience) this.ambiences.set(id, (ambience = new Ambience(this, set)));
    return ambience;
  }

  /** L'ambiance `id` par lien direct ; recréée si son lien a changé. */
  linkAmbience(id: string, url: string) {
    let ambience = this.ambiences.get(id);
    if (ambience && !(ambience instanceof LinkAmbience && ambience.url === url)) {
      this.remove(id);
      ambience = undefined;
    }
    if (!ambience) this.ambiences.set(id, (ambience = new LinkAmbience(this, url)));
    return ambience;
  }

  remove(id: string) {
    const ambience = this.ambiences.get(id);
    ambience?.toggle(false);
    if (ambience instanceof LinkAmbience) setTimeout(() => ambience.close(), 1000);
    this.ambiences.delete(id);
  }

  readonly sources = new Map<string, PointSource>();

  /** La source `id`, créée après le chargement de sa prise ; recréée si son son a changé. */
  async source(id: string, sound: SourceSound) {
    if (!sound.link) await this.library.need([sound.file]);
    let source = this.sources.get(id);
    if (source && source.sound.id !== sound.id) {
      source.stop();
      source = undefined;
    }
    if (!source) this.sources.set(id, (source = new PointSource(this, sound)));
    return source;
  }

  removeSource(id: string) {
    this.sources.get(id)?.stop();
    this.sources.delete(id);
  }

  /** Sons de la météo, créés à la première météo entendue. */
  get weather() {
    return (this.weatherSounds ??= new WeatherSounds(this));
  }
  private weatherSounds?: WeatherSounds;

  pump(until: number) {
    for (const ambience of this.ambiences.values()) ambience.pump(until);
    this.weatherSounds?.pump(until);
    for (const source of this.sources.values()) source.pump(until);
  }
}
