import assert from "node:assert/strict";
import { test } from "node:test";
import {
  armAngleAt,
  needleRadiusAt,
  progressAtRadius,
  radiusAtProgress,
  turnBetween,
} from "./geometry.ts";

const RATE = 48000;
const BLOCK = 128;

type Processor = {
  receive(message: object): void;
  process(inputs: never[], outputs: Float32Array[][]): boolean;
  position: number;
  speed: number;
};

const messages: { type: string }[] = [];
let Processor!: new () => Processor;
Object.assign(globalThis, {
  sampleRate: RATE,
  AudioWorkletProcessor: class {
    port = { postMessage: (message: { type: string }) => messages.push(message) };
  },
  registerProcessor: (_name: string, type: typeof Processor) => (Processor = type),
});
await import(new URL("../../../public/deck-processor.js", import.meta.url).href);

function load(seconds = 4, frequency = 440) {
  messages.length = 0;
  const samples = Float32Array.from({ length: seconds * RATE }, (_, i) =>
    Math.sin((2 * Math.PI * frequency * i) / RATE),
  );
  const processor = new Processor();
  processor.receive({ type: "load", channels: [samples] });
  return processor;
}

function run(processor: Processor, seconds: number, eachBlock?: (time: number) => void) {
  const blocks = Math.round((seconds * RATE) / BLOCK);
  const sound = new Float32Array(blocks * BLOCK);
  for (let b = 0; b < blocks; b++) {
    eachBlock?.((b * BLOCK) / RATE);
    const output = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    processor.process([], [output]);
    sound.set(output[0], b * BLOCK);
  }
  return sound;
}

/** Frequency, from counting upward zero crossings. */
function pitchOf(sound: Float32Array) {
  let crossings = 0;
  for (let i = 1; i < sound.length; i++) if (sound[i - 1] < 0 && sound[i] >= 0) crossings++;
  return (crossings * RATE) / sound.length;
}

const loudest = (sound: Float32Array) => sound.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
const near = (actual: number, expected: number, tolerance: number) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not close to ${expected}`);

test("a loaded record is silent until the motor starts", () => {
  const processor = load();
  assert.equal(loudest(run(processor, 0.2)), 0);
  processor.receive({ type: "motor", on: true });
  run(processor, 0.5);
  assert.equal(processor.speed, 1);
  near(pitchOf(run(processor, 1)), 440, 2);
});

test("the pitch fader changes speed and pitch together", () => {
  const processor = load();
  processor.receive({ type: "pitch", value: 1.08 });
  processor.receive({ type: "motor", on: true });
  run(processor, 0.5);
  const before = processor.position;
  near(pitchOf(run(processor, 1)), 440 * 1.08, 2);
  near((processor.position - before) / RATE, 1.08, 0.01);
});

test("stopping brakes to silence", () => {
  const processor = load();
  processor.receive({ type: "motor", on: true });
  run(processor, 0.5);
  processor.receive({ type: "motor", on: false });
  run(processor, 0.5);
  assert.equal(processor.speed, 0);
  near(loudest(run(processor, 0.1)), 0, 1e-6);
});

test("a held record is silent, follows the hand both ways, then catches up", () => {
  const processor = load();
  processor.receive({ type: "motor", on: true });
  run(processor, 1.5);
  const start = processor.position / RATE;

  processor.receive({ type: "hold", position: start });
  run(processor, 0.3);
  near(loudest(run(processor, 0.1)), 0, 1e-3);

  const backward = run(processor, 0.4, (time) =>
    processor.receive({ type: "hold", position: start - time * 2 }),
  );
  assert.ok(processor.speed < -1.5);
  assert.ok(loudest(backward) > 0.9);
  run(processor, 0.2);
  near(processor.position / RATE, start - 0.8, 0.02);

  processor.receive({ type: "release" });
  run(processor, 0.15);
  assert.equal(processor.speed, 1);
});

test("seeking and scratching never click", () => {
  const processor = load(4, 100);
  processor.receive({ type: "motor", on: true });
  run(processor, 0.5);
  const sound = run(processor, 1, (time) => {
    if (Math.abs(time - 0.2) < 0.001) processor.receive({ type: "seek", position: 3.0025 });
    if (Math.abs(time - 0.5) < 0.001) processor.receive({ type: "hold", position: 3.2 });
    if (Math.abs(time - 0.8) < 0.001) processor.receive({ type: "release" });
  });
  let jump = 0;
  for (let i = 1; i < sound.length; i++) jump = Math.max(jump, Math.abs(sound[i] - sound[i - 1]));
  assert.ok(jump < 0.08, `largest step between samples is ${jump}`);
});

test("the record stops at its end and can't be pulled past its start", () => {
  const processor = load(1);
  processor.receive({ type: "motor", on: true });
  run(processor, 2);
  assert.equal(messages.filter((m) => m.type === "ended").length, 1);
  processor.receive({ type: "hold", position: 0 });
  run(processor, 0.5);
  assert.ok(processor.position >= 0);
  near(processor.position / RATE, 0, 0.01);
});

test("the arm's angle and the song's progress convert both ways", () => {
  for (const progress of [0, 0.25, 0.7, 1]) {
    const angle = armAngleAt(radiusAtProgress(progress));
    near(progressAtRadius(needleRadiusAt(angle)), progress, 1e-9);
  }
});

test("turns take the short way around", () => {
  near(turnBetween(3, -3), 2 * Math.PI - 6, 1e-9);
  near(turnBetween(-3, 3), 6 - 2 * Math.PI, 1e-9);
  near(turnBetween(0.5, 0.2), -0.3, 1e-9);
});
