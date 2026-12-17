// Analyse des prises : niveau, timbre par octave, passages réguliers, et sons ponctuels repérés.
// Sert à mettre toutes les prises au même niveau et à découper tonnerre, gouttes ou bouteilles.
// Fichier sans Owlbear ni Web Audio (seulement des AudioBuffer) : testable à part.

/** Partie de AudioBuffer utilisée ici (un objet de test suffit). */
export interface Samples {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

/** Octaves mesurées, de 63 Hz à 16 kHz. */
const BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export interface PromptInfo {
  /** Niveau moyen des passages réguliers, en dB */
  loud: number;
  /** Part de chaque octave dans l'énergie, en dB */
  shape: number[];
  /** Passages réguliers [début, fin] en secondes : sans pic ni creux de plus de 6 dB */
  runs: [number, number][];
}

/** Moyenne des canaux. */
export function mono(buf: Samples): Float32Array {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < data.length; i++) out[i] += data[i] / buf.numberOfChannels;
  }
  return out;
}

export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** FFT en place (taille en puissance de 2). */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len, wr = Math.cos(angle), wi = Math.sin(angle), half = len / 2;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const vr = re[b] * cr - im[b] * ci, vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = next;
      }
    }
  }
}

/** Niveau, timbre et passages réguliers, par fenêtres d'une demi-seconde. */
export function analyse(buf: Samples): PromptInfo {
  const x = mono(buf), rate = buf.sampleRate, N = 4096, hop = Math.round(rate * 0.5);
  const frames: { t: number; db: number; bands: Float64Array }[] = [];
  for (let s = 0; s + N <= x.length; s += hop) {
    let energy = 0;
    const end = Math.min(x.length, s + hop);
    for (let i = s; i < end; i++) energy += x[i] * x[i];
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    const bands = new Float64Array(BANDS.length);
    for (let k = 1; k < N / 2; k++) {
      const band = Math.round(Math.log2((k * rate) / N / 63));
      if (band >= 0 && band < BANDS.length) bands[band] += re[k] * re[k] + im[k] * im[k];
    }
    frames.push({ t: s / rate, db: 10 * Math.log10(energy / hop + 1e-12), bands });
  }
  const level = median(frames.map((frame) => frame.db));
  const clean = frames.map((frame) => Math.abs(frame.db - level) < 6);
  const runs: [number, number][] = [];
  let start: number | null = null;
  clean.forEach((ok, i) => {
    if (ok && start === null) start = i;
    if ((!ok || i === clean.length - 1) && start !== null) {
      runs.push([frames[start].t, frames[ok ? i : i - 1].t + 0.5]);
      start = null;
    }
  });
  let power = 0, count = 0;
  const spectrum = new Float64Array(BANDS.length);
  frames.forEach((frame, i) => {
    if (!clean[i]) return;
    power += 10 ** (frame.db / 10);
    count++;
    frame.bands.forEach((value, k) => (spectrum[k] += value));
  });
  const total = spectrum.reduce((a, b) => a + b, 0) || 1;
  return {
    loud: 10 * Math.log10(power / Math.max(1, count) + 1e-12),
    shape: [...spectrum].map((value) => 10 * Math.log10(value / total + 1e-12)),
    runs,
  };
}

export interface ShotSource {
  /** La prise entière est un seul son ponctuel (une bouteille, une goutte) ; avec `len`, son début seulement. */
  whole?: boolean;
  /** Une montée de tant de dB au-dessus du niveau médian marque un son. */
  above?: number;
  /** Écart minimal entre deux sons repérés, en secondes */
  minGap?: number;
  /** Secondes gardées avant la montée */
  pre?: number;
  /** Durée gardée, en secondes */
  len?: number;
  max?: number;
}

export interface ShotEvent<B extends Samples = Samples> {
  buf: B;
  /** Début dans la prise, et durée, en secondes */
  at: number;
  len: number;
  /** Gain qui ramène la crête du son à 0,5 */
  norm: number;
}

function peakOf(buf: Samples, from = 0, to = buf.length) {
  let peak = 1e-6;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const data = buf.getChannelData(c);
    for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(data[i]));
  }
  return peak;
}

/** Sons ponctuels d'une prise : chaque montée nette au-dessus du fond, ou la prise entière. */
export function extractEvents<B extends Samples>(buf: B, options: ShotSource = {}): ShotEvent<B>[] {
  if (options.whole) {
    const len = Math.min(options.len ?? buf.duration, buf.duration);
    return [{ buf, at: 0, len, norm: 0.5 / peakOf(buf, 0, Math.round(len * buf.sampleRate)) }];
  }
  const { above = 10, minGap = 5, pre = 0.3, len = 9, max = 80 } = options;
  const x = mono(buf), w = Math.round(buf.sampleRate * 0.01), env: number[] = [];
  for (let s = 0; s + w <= x.length; s += w) {
    let energy = 0;
    for (let i = s; i < s + w; i++) energy += x[i] * x[i];
    env.push(10 * Math.log10(energy / w + 1e-12));
  }
  const threshold = median(env) + above, out: ShotEvent<B>[] = [];
  let last = -1e9;
  for (let k = 1; k < env.length && out.length < max; k++) {
    if (env[k] > threshold && env[k - 1] <= threshold && (k - last) * 0.01 > minGap) {
      const at = Math.max(0, k * 0.01 - pre), length = Math.min(len, buf.duration - at);
      const from = Math.round(at * buf.sampleRate);
      // Normalisé sur la crête réelle : un son très bref ne doit pas sortir plus fort qu'un autre.
      const peak = peakOf(buf, from, Math.min(buf.length, from + Math.round(length * buf.sampleRate)));
      out.push({ buf, at, len: length, norm: 0.5 / peak });
      last = k;
    }
  }
  return out;
}
