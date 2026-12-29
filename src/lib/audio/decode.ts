import { aiffToWav } from "./aiff.ts";

/** Decodes a song at the context's sample rate, including AIFF, which not every browser reads. */
export async function decodeFile(file: File, context: BaseAudioContext) {
  const bytes = await file.arrayBuffer();
  return context.decodeAudioData(aiffToWav(bytes) ?? bytes);
}
