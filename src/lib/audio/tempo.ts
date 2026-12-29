import { createSpectrum } from "./fft.ts";

const FRAME = 1024;
const HOP = 256;
const BANDS = 32;
const MIN_BPM = 60;
const MAX_BPM = 200;
const MIN_SECONDS = 4;

/** Estimates tempo in BPM, or null when there is no detectable pulse. */
export function detectTempo(
  samples: Float32Array,
  sampleRate: number,
): number | null {
  if (samples.length < sampleRate * MIN_SECONDS) return null;

  const fps = sampleRate / HOP;
  const onsets = onsetEnvelope(samples, sampleRate);
  const coarse = coarseTempo(onsets, fps);
  return coarse === null ? null : refineTempo(onsets, fps, coarse);
}

/** How much the spectrum jumps at each frame: peaks where notes and drums hit. */
function onsetEnvelope(samples: Float32Array, sampleRate: number) {
  const spectrum = createSpectrum(FRAME);
  const frames = Math.floor((samples.length - FRAME) / HOP) + 1;
  const flux = new Float64Array(frames);

  // Log-spaced bands, so a kick counts as much as a cymbal.
  const topBin = Math.min(FRAME / 2, Math.floor((10000 * FRAME) / sampleRate));
  const edges = [1];
  for (let b = 1; b <= BANDS; b++) {
    edges.push(Math.max(edges[b - 1] + 1, Math.round(topBin ** (b / BANDS))));
  }

  let previous = new Float64Array(BANDS);
  let current = new Float64Array(BANDS);
  for (let f = 0; f < frames; f++) {
    const magnitudes = spectrum(samples, f * HOP);
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      for (let i = edges[b]; i < edges[b + 1]; i++) sum += magnitudes[i] ?? 0;
      current[b] = Math.log1p(10 * sum);
      if (f > 0) flux[f] += Math.max(0, current[b] - previous[b]);
    }
    [previous, current] = [current, previous];
  }

  // Remove the slow-moving average so only the peaks remain.
  const radius = Math.round((0.4 * sampleRate) / HOP);
  const prefix = new Float64Array(frames + 1);
  for (let f = 0; f < frames; f++) prefix[f + 1] = prefix[f] + flux[f];
  return flux.map((value, f) => {
    const from = Math.max(0, f - radius);
    const to = Math.min(frames, f + radius + 1);
    return Math.max(0, value - (prefix[to] - prefix[from]) / (to - from));
  });
}

/** Picks the tempo whose beat spacing best matches the envelope's repetition. */
function coarseTempo(onsets: Float64Array, fps: number): number | null {
  const mean = onsets.reduce((a, b) => a + b, 0) / onsets.length;
  const centered = onsets.map((v) => v - mean);
  const maxLag = Math.min(
    Math.ceil((4 * 60 * fps) / MIN_BPM) + 1,
    Math.floor(onsets.length / 2),
  );

  const correlation = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = lag; i < centered.length; i++) {
      sum += centered[i] * centered[i - lag];
    }
    correlation[lag] = sum / (centered.length - lag);
  }
  if (correlation[0] < 1e-9) return null;

  const candidates: { bpm: number; score: number }[] = [];
  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 0.25) {
    const lag = (60 * fps) / bpm;
    let sum = 0;
    let count = 0;
    for (let beat = 1; beat <= 4 && lag * beat < maxLag; beat++) {
      const position = lag * beat;
      const i = Math.floor(position);
      const t = position - i;
      sum += correlation[i] * (1 - t) + correlation[i + 1] * t;
      count++;
    }
    candidates.push({ bpm, score: count ? sum / count : 0 });
  }

  // Half and double tempo fit almost equally well; prefer the one nearer 110,
  // around where people naturally tap. The 0.6 octave spread is narrow enough to
  // keep 145 BPM techno from being counted at 72.5.
  const preference = ({ bpm, score }: { bpm: number; score: number }) =>
    score * Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.6) ** 2);
  const peaks = candidates.filter(
    ({ score }, i) =>
      score > 0 &&
      score >= (candidates[i - 1]?.score ?? 0) &&
      score >= (candidates[i + 1]?.score ?? 0),
  );
  if (peaks.length === 0) return null;

  // Spacings of, say, 1.5 beats also repeat well, but have no pulse of their
  // own, so weigh each peak by how strongly the envelope pulses at that rate.
  const strongest = maxBy(
    peaks,
    (peak) => preference(peak) * pulseStrength(onsets, fps, peak.bpm, 8),
  );

  // Pulse strength is biased toward fast tempos, so it doesn't get a say in
  // choosing between that tempo, its half and its double.
  const octaves = peaks.filter(({ bpm }) =>
    [0.5, 1, 2].some((ratio) => Math.abs(bpm / strongest.bpm / ratio - 1) < 0.02),
  );
  return maxBy(octaves, preference).bpm;
}

function maxBy<T>(items: T[], score: (item: T) => number): T {
  const scores = items.map(score);
  return items[scores.indexOf(Math.max(...scores))];
}

/** The envelope's energy at a beat rate and its harmonics, summed over windows. */
function pulseStrength(
  onsets: Float64Array,
  fps: number,
  bpm: number,
  windowSeconds: number,
) {
  const size = Math.min(onsets.length, Math.round(windowSeconds * fps));
  let total = 0;
  for (let start = 0; start + size <= onsets.length; start += size) {
    for (const harmonic of [1, 2, 4]) {
      const step = (2 * Math.PI * harmonic * bpm) / 60 / fps;
      let re = 0;
      let im = 0;
      for (let i = 0; i < size; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
        re += onsets[start + i] * w * Math.cos(step * i);
        im += onsets[start + i] * w * Math.sin(step * i);
      }
      total += Math.hypot(re, im);
    }
  }
  return total;
}

/** Sharpens the estimate; long windows tell very close tempos apart. */
function refineTempo(onsets: Float64Array, fps: number, coarse: number) {
  const search = (center: number, radius: number, step: number) => {
    let best = center;
    let bestStrength = -1;
    for (let bpm = center - radius; bpm <= center + radius; bpm += step) {
      const strength = pulseStrength(onsets, fps, bpm, 30);
      if (strength > bestStrength) {
        bestStrength = strength;
        best = bpm;
      }
    }
    return best;
  };

  return search(search(coarse, coarse * 0.03, 0.25), 0.25, 0.02);
}
