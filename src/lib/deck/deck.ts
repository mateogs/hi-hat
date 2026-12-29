import { decodeFile } from "../audio/decode.ts";
import { PITCH_RANGE } from "./geometry.ts";

export type Track = {
  name: string;
  duration: number;
  /** Loudness over the song, from 0 to 1. */
  peaks: Float32Array;
};

export type DeckState = {
  track: Track | null;
  playing: boolean;
  /** Offset from normal speed: 0.02 plays 2% faster and higher. */
  pitch: number;
  volume: number;
};

type Report = { type: "position"; position: number; speed: number } | { type: "ended" };

const PEAK_COUNT = 1000;

/** The sound side of the turntable. Draws nothing, so it works without WebGL. */
export class Deck {
  private state: DeckState = { track: null, playing: false, pitch: 0, volume: 0.9 };
  private listeners = new Set<() => void>();
  private audio: { context: AudioContext; node: AudioWorkletNode; gain: GainNode } | null = null;
  private loads = 0;

  private report = { position: 0, speed: 0, at: 0 };
  private shown = { position: 0, at: 0 };
  private hand: number | null = null;

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(change: Partial<DeckState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  /** Takes the current record off and puts the file on. Resolves once it can play. */
  async load(file: File) {
    this.eject();
    const load = this.loads;
    // Made right away, while the browser still counts this as the user's click.
    const context = new AudioContext({ latencyHint: "interactive" });
    void context.resume();
    try {
      const [buffer] = await Promise.all([
        decodeFile(file, context),
        context.audioWorklet.addModule("/deck-processor.js"),
      ]);
      if (load !== this.loads) return void context.close();

      const node = new AudioWorkletNode(context, "deck", {
        numberOfInputs: 0,
        outputChannelCount: [2],
      });
      const gain = new GainNode(context, { gain: this.state.volume });
      node.connect(gain).connect(context.destination);
      node.port.onmessage = ({ data }: MessageEvent<Report>) => this.receive(data);
      this.audio = { context, node, gain };

      const channels = Array.from(
        { length: Math.min(2, buffer.numberOfChannels) },
        (_, c) => buffer.getChannelData(c).slice(),
      );
      const peaks = findPeaks(channels[0]);
      node.port.postMessage({ type: "load", channels }, channels.map((c) => c.buffer));
      this.send({ type: "pitch", value: 1 + this.state.pitch });
      this.update({
        track: {
          name: file.name.replace(/\.[^.]+$/, ""),
          duration: buffer.duration,
          peaks,
        },
      });
    } catch (error) {
      if (this.audio?.context !== context) void context.close();
      throw error;
    }
  }

  eject() {
    this.loads++;
    if (this.audio) {
      this.audio.node.port.onmessage = null; // its last reports are about the old record
      void this.audio.context.close();
    }
    this.audio = null;
    this.hand = null;
    this.report = { position: 0, speed: 0, at: 0 };
    this.shown = { position: 0, at: 0 };
    this.update({ track: null, playing: false });
  }

  setPlaying(playing: boolean) {
    const { track } = this.state;
    if (!track) return;
    this.wake();
    if (playing && this.positionAt(performance.now()) >= track.duration - 0.05) this.seek(0);
    this.send({ type: "motor", on: playing });
    this.update({ playing });
  }

  setPitch(pitch: number) {
    const value = Math.min(PITCH_RANGE, Math.max(-PITCH_RANGE, pitch));
    this.send({ type: "pitch", value: 1 + value });
    this.update({ pitch: value });
  }

  setVolume(value: number) {
    const volume = Math.min(1, Math.max(0, value));
    if (this.audio) {
      const { context, gain } = this.audio;
      gain.gain.setTargetAtTime(volume, context.currentTime, 0.015);
    }
    this.update({ volume });
  }

  seek(position: number) {
    const clamped = this.clamp(position);
    this.send({ type: "seek", position: clamped });
    this.report = { ...this.report, position: clamped, at: performance.now() };
    this.shown = { position: clamped, at: performance.now() };
  }

  /** Puts a hand on the record. Until release, only moveHand moves it. */
  grab() {
    this.wake();
    this.hand = this.positionAt(performance.now());
    this.send({ type: "hold", position: this.hand });
  }

  moveHand(seconds: number) {
    if (this.hand === null) return;
    this.hand = this.clamp(this.hand + seconds);
    this.send({ type: "hold", position: this.hand });
  }

  release() {
    if (this.hand === null) return;
    this.shown = { position: this.hand, at: performance.now() };
    this.hand = null;
    this.send({ type: "release" });
    this.wake(); // on touch screens only the end of a touch may start sound
  }

  /** Raises the needle, which silences the record while it keeps turning. */
  setLifted(on: boolean) {
    this.send({ type: "lift", on });
  }

  get held() {
    return this.hand !== null;
  }

  /**
   * Position in seconds, smoothed for drawing. The audio thread reports often
   * but not evenly, so this runs on between reports and eases toward them.
   */
  positionAt(now: number) {
    if (this.hand !== null) return this.hand;
    const { position, speed, at } = this.report;
    const sinceReport = Math.min(0.1, Math.max(0, (now - at) / 1000));
    const expected = position + speed * sinceReport;
    const elapsed = Math.max(0, (now - this.shown.at) / 1000);
    const next = this.shown.position + speed * elapsed;
    const error = expected - next;
    const smoothed =
      Math.abs(error) > 0.25 ? expected : next + error * (1 - Math.exp(-elapsed / 0.06));
    this.shown = { position: this.clamp(smoothed), at: Math.max(now, this.shown.at) };
    return this.shown.position;
  }

  private receive(message: Report) {
    if (message.type === "ended") this.update({ playing: false });
    else this.report = { ...message, at: performance.now() };
  }

  private clamp(position: number) {
    return Math.min(this.state.track?.duration ?? 0, Math.max(0, position));
  }

  private send(message: object) {
    this.audio?.node.port.postMessage(message);
  }

  private wake() {
    if (this.audio?.context.state !== "running") void this.audio?.context.resume();
  }
}

function findPeaks(samples: Float32Array) {
  const peaks = new Float32Array(PEAK_COUNT);
  const size = samples.length / PEAK_COUNT;
  let loudest = 0;
  for (let p = 0; p < PEAK_COUNT; p++) {
    const end = Math.min(samples.length, Math.floor((p + 1) * size));
    let sum = 0;
    let count = 0;
    for (let i = Math.floor(p * size); i < end; i += 4) {
      sum += samples[i] ** 2;
      count++;
    }
    peaks[p] = count ? Math.sqrt(sum / count) : 0;
    loudest = Math.max(loudest, peaks[p]);
  }
  if (loudest > 0) for (let p = 0; p < PEAK_COUNT; p++) peaks[p] /= loudest;
  return peaks;
}
