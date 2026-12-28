import { detectKey, type Key } from "./key.ts";
import { detectTempo } from "./tempo.ts";

export type Analysis = {
  bpm: number | null;
  key: Key | null;
  runnerUpKey: Key | null;
};

export function analyze(samples: Float32Array, sampleRate: number): Analysis {
  const keys = detectKey(samples, sampleRate);
  return {
    bpm: detectTempo(samples, sampleRate),
    key: keys?.[0] ?? null,
    runnerUpKey: keys?.[1] ?? null,
  };
}
