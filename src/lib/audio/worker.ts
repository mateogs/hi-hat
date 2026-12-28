import { analyze } from "./analyze.ts";

export type AnalysisRequest = { samples: Float32Array; sampleRate: number };

self.onmessage = ({ data }: MessageEvent<AnalysisRequest>) => {
  self.postMessage(analyze(data.samples, data.sampleRate));
};
