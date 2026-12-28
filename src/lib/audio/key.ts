import { createSpectrum } from "./fft.ts";

const FRAME = 8192;
const HOP = 4096;
const MIN_HZ = 60;
const MAX_HZ = 2000;

export type Mode = "major" | "minor";
export type Key = { tonic: string; mode: Mode; camelot: string };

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
  const chroma = pitchClassProfile(samples, sampleRate);
  if (!chroma) return null;

  const ranked = (["major", "minor"] as const)
    .flatMap((mode) =>
      Array.from({ length: 12 }, (_, tonic) => {
        const rotated = chroma.map((_, i) => chroma[(i + tonic) % 12]);
        const score = PROFILES[mode].reduce(
          (sum, profile) => sum + pearson(rotated, profile),
          0,
        );
        return { key: describeKey(tonic, mode), score };
      }),
    )
    .sort((a, b) => b.score - a.score);
  return [ranked[0].key, ranked[1].key];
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

/** Total energy of each of the 12 pitch classes (index 0 = C). */
function pitchClassProfile(
  samples: Float32Array,
  sampleRate: number,
): number[] | null {
  const spectrum = createSpectrum(FRAME);
  const minBin = Math.ceil((MIN_HZ * FRAME) / sampleRate);
  const maxBin = Math.floor((MAX_HZ * FRAME) / sampleRate);
  const peaks: { pitch: number; weight: number }[] = [];

  for (let start = 0; start + FRAME <= samples.length; start += HOP) {
    const m = spectrum(samples, start);
    let loudest = 0;
    for (let i = minBin; i <= maxBin; i++) loudest = Math.max(loudest, m[i]);
    if (loudest < 1) continue; // effectively silent

    // Notes are narrow peaks; drums and noise are spread out and mostly skipped.
    for (let i = minBin; i <= maxBin; i++) {
      if (m[i] < loudest * 0.05 || m[i] <= m[i - 1] || m[i] < m[i + 1]) continue;
      const [a, b, c] = [m[i - 1], m[i], m[i + 1]].map((v) => Math.log(v + 1e-9));
      const bin = i + (a - c) / (2 * (a - 2 * b + c));
      const hz = (bin * sampleRate) / FRAME;
      peaks.push({
        pitch: 69 + 12 * Math.log2(hz / 440),
        weight: Math.sqrt(m[i] / loudest),
      });
    }
  }
  if (peaks.length === 0) return null;

  // Songs aren't always tuned to A=440: find the average offset from the grid.
  let re = 0;
  let im = 0;
  for (const { pitch, weight } of peaks) {
    re += weight * Math.cos(2 * Math.PI * pitch);
    im += weight * Math.sin(2 * Math.PI * pitch);
  }
  const tuning = Math.atan2(im, re) / (2 * Math.PI);

  const chroma = new Array<number>(12).fill(0);
  for (const { pitch, weight } of peaks) {
    const note = Math.round(pitch - tuning);
    const distance = pitch - tuning - note;
    chroma[((note % 12) + 12) % 12] += weight * Math.cos(Math.PI * distance) ** 2;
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
