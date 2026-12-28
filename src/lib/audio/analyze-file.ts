import type { Analysis } from "./analyze.ts";
import type { AnalysisRequest } from "./worker.ts";

const SAMPLE_RATE = 22050;

export class UnreadableAudioError extends Error {}

/** Decodes and analyzes a file entirely in the browser; nothing is uploaded. */
export async function analyzeFile(file: File): Promise<Analysis> {
  const samples = await decodeMono(file);
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    return await new Promise<Analysis>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Analysis>) => resolve(data);
      worker.onerror = (event) => reject(new Error(event.message));
      const request: AnalysisRequest = { samples, sampleRate: SAMPLE_RATE };
      worker.postMessage(request, [samples.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

async function decodeMono(file: File) {
  const bytes = await file.arrayBuffer();
  // decodeAudioData resamples to the context's rate.
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  let audio: AudioBuffer;
  try {
    audio = await context.decodeAudioData(bytes);
  } catch {
    throw new UnreadableAudioError();
  }

  const mono = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c);
    for (let i = 0; i < mono.length; i++) {
      mono[i] += channel[i] / audio.numberOfChannels;
    }
  }
  return mono;
}
