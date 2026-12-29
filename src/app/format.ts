import type { Key } from "@/lib/audio/key";

export function formatBpm(bpm: number) {
  return String(Math.round(bpm * 10) / 10);
}

export function formatKey(key: Key) {
  return `${key.tonic} ${key.mode === "major" ? "maj" : "min"}`;
}

/** Fader offset as a signed percentage, such as +2.4%. */
export function formatPitch(pitch: number) {
  const percent = Math.round(pitch * 1000) / 10;
  const sign = percent > 0 ? "+" : percent < 0 ? "−" : "";
  return `${sign}${Math.abs(percent).toFixed(1)}%`;
}

export function formatTime(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
