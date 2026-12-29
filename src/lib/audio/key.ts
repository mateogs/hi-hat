import { createSpectrum } from "./fft.ts";

const FRAME = 16384; // long enough to tell neighbouring bass notes apart
const HOP = 8192;
const MIN_HZ = 50;
const MAX_HZ = 2200;

export type Mode = "major" | "minor";
export type Key = { tonic: string; mode: Mode; camelot: string };

type Note = {
  hz: number;
  pitch: number; // MIDI number, with fractions
  loudness: number;
  clarity: number; // loudness relative to the surrounding frequencies
};

const MAJOR_NAMES = "C D♭ D E♭ E F F♯ G A♭ A B♭ B".split(" ");
const MINOR_NAMES = "C C♯ D E♭ E F F♯ G G♯ A B♭ B".split(" ");

// How strongly each scale degree is expected in a key, from two published
// studies: Krumhansl & Kessler (listeners) and Temperley (written music).
const PROFILES: Record<Mode, number[][]> = {
  major: [
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    [0.748, 0.06, 0.488, 0.082, 0.67, 0.46, 0.096, 0.715, 0.104, 0.366, 0.057, 0.4],
  ],
  minor: [
    [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
    [0.712, 0.084, 0.474, 0.618, 0.049, 0.46, 0.105, 0.747, 0.404, 0.067, 0.133, 0.33],
  ],
};

/** The best and second-best matching keys, or null when nothing is pitched. */
export function detectKey(
  samples: Float32Array,
  sampleRate: number,
): [Key, Key] | null {
  const frames = findNotes(samples, sampleRate);
  const tuning = findTuning(frames.flat());
  if (tuning === null) return null;

  // Any single choice of frequency range and strictness suits some songs and
  // fails others, so let many of them vote instead of tuning one.
  const scores = new Array<number>(24).fill(0);
  for (const minHz of [55, 80, 130]) {
    for (const maxHz of [1050, 2100]) {
      for (const clarity of [1, 1.5, 2]) {
        const chroma = pitchClassProfile(frames, tuning, minHz, maxHz, clarity);
        matchKeys(chroma).forEach((score, i) => (scores[i] += score));
      }
    }
  }

  const ranked = scores
    .map((score, i) => ({ score, key: describeKey(i % 12, i < 12 ? "major" : "minor") }))
    .sort((a, b) => b.score - a.score);
  return [ranked[0].key, ranked[1].key];
}

/** How well the notes fit each key: 12 major keys, then 12 minor. */
function matchKeys(chroma: number[]): number[] {
  return (["major", "minor"] as const).flatMap((mode) =>
    Array.from({ length: 12 }, (_, tonic) => {
      const rotated = chroma.map((_, i) => chroma[(i + tonic) % 12]);
      return PROFILES[mode].reduce(
        (sum, profile) => sum + pearson(rotated, profile),
        0,
      );
    }),
  );
}

function describeKey(tonic: number, mode: Mode): Key {
  const relativeMajor = mode === "major" ? tonic : (tonic + 3) % 12;
  const number = ((relativeMajor * 7 + 7) % 12) + 1;
  return {
    tonic: (mode === "major" ? MAJOR_NAMES : MINOR_NAMES)[tonic],
    mode,
    camelot: `${number}${mode === "major" ? "B" : "A"}`,
  };
}

/** The spectral peaks in each frame, which are mostly notes. */
function findNotes(samples: Float32Array, sampleRate: number): Note[][] {
  const spectrum = createSpectrum(FRAME);
  const minBin = Math.ceil((MIN_HZ * FRAME) / sampleRate);
  const maxBin = Math.floor((MAX_HZ * FRAME) / sampleRate);
  const prefix = new Float64Array(FRAME / 2 + 1);
  const frames: Note[][] = [];

  for (let start = 0; start + FRAME <= samples.length; start += HOP) {
    const m = spectrum(samples, start);
    for (let i = 0; i < m.length; i++) prefix[i + 1] = prefix[i] + m[i];

    const notes: Note[] = [];
    for (let i = minBin; i <= maxBin; i++) {
      if (m[i] < 1 || m[i] <= m[i - 1] || m[i] < m[i + 1]) continue;
      const [a, b, c] = [m[i - 1], m[i], m[i + 1]].map((v) => Math.log(v + 1e-9));
      const hz = ((i + (a - c) / (2 * (a - 2 * b + c))) * sampleRate) / FRAME;
      const radius = Math.max(12, Math.floor(i * 0.12));
      const from = Math.max(0, i - radius);
      const to = Math.min(m.length, i + radius + 1);
      notes.push({
        hz,
        pitch: 69 + 12 * Math.log2(hz / 440),
        loudness: m[i],
        clarity: (m[i] * (to - from)) / (prefix[to] - prefix[from]),
      });
    }
    frames.push(notes);
  }
  return frames;
}

/** Songs aren't always tuned to A=440: finds the average offset from the grid. */
function findTuning(notes: Note[]): number | null {
  if (notes.length === 0) return null;
  let re = 0;
  let im = 0;
  for (const { pitch, clarity } of notes) {
    re += clarity * Math.cos(2 * Math.PI * pitch);
    im += clarity * Math.sin(2 * Math.PI * pitch);
  }
  return Math.atan2(im, re) / (2 * Math.PI);
}

/** How much each of the 12 pitch classes is heard (index 0 = C). */
function pitchClassProfile(
  frames: Note[][],
  tuning: number,
  minHz: number,
  maxHz: number,
  minClarity: number,
): number[] {
  const chroma = new Array<number>(12).fill(0);
  for (const frame of frames) {
    const inRange = frame.filter(({ hz }) => hz >= minHz && hz <= maxHz);
    const loudest = inRange.reduce((max, n) => Math.max(max, n.loudness), 0);
    // Drums and noise are spread out, so they stand out less than notes do.
    const notes = inRange.filter(
      (n) => n.loudness >= loudest * 0.1 && n.clarity >= minClarity,
    );
    // Compressed, so a loud bass line doesn't drown out the chords.
    const weights = notes.map((n) => Math.cbrt(n.loudness / loudest));
    // Every moment counts equally, however many notes it has.
    const total = weights.reduce((a, b) => a + b, 0);
    notes.forEach(({ pitch }, i) => {
      const note = Math.round(pitch - tuning);
      const distance = pitch - tuning - note;
      chroma[((note % 12) + 12) % 12] +=
        (weights[i] / total) * Math.cos(Math.PI * distance) ** 2;
    });
  }
  return chroma;
}

function pearson(a: number[], b: number[]) {
  const meanA = a.reduce((s, v) => s + v, 0) / a.length;
  const meanB = b.reduce((s, v) => s + v, 0) / b.length;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - meanA) * (b[i] - meanB);
    aa += (a[i] - meanA) ** 2;
    bb += (b[i] - meanB) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
