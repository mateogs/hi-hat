import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze } from "./analyze.ts";

const RATE = 22050;

type Song = { bpm: number; tonic: number; mode: "major" | "minor"; tuning?: number; chords?: number[][] };

const PROGRESSIONS = {
  major: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], // I–V–vi–IV
  minor: [[0, 3, 7], [8, 12, 15], [5, 8, 12], [7, 10, 14]], // i–VI–iv–v
};

/** Drums, bass and chords. */
function synthesize(song: Song, seconds = 40) {
  const { bpm, tonic, mode, tuning = 0, chords = PROGRESSIONS[mode] } = song;
  const out = new Float32Array(RATE * seconds);
  const beat = 60 / bpm;
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

  const add = (at: number, length: number, sound: (t: number) => number) => {
    const start = Math.round(at * RATE);
    for (let i = 0; i < length * RATE && start + i < out.length; i++) {
      out[start + i] += sound(i / RATE);
    }
  };
  const note = (at: number, length: number, midi: number, gain: number) => {
    const hz = 440 * 2 ** ((midi + tuning - 69) / 12);
    add(at, length, (t) => {
      let v = 0;
      for (let h = 1; h <= 5; h++) v += Math.sin(2 * Math.PI * hz * h * t) / h;
      return v * gain * Math.min(1, t * 100) * Math.exp(-t * 1.5);
    });
  };

  for (let b = 0; b * beat < seconds; b++) {
    const at = b * beat;
    const chord = chords[Math.floor(b / 4) % 4];
    if (b % 4 === 0) for (const n of chord) note(at, beat * 4, 60 + tonic + n, 0.08);
    note(at, beat, 36 + tonic + chord[0], 0.15);
    if (b % 2 === 0) add(at, 0.2, (t) => Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t * 20) * 0.6);
    else add(at, 0.15, (t) => noise() * Math.exp(-t * 25) * 0.3);
    for (const half of [0, 0.5]) add(at + half * beat, 0.04, (t) => noise() * Math.exp(-t * 90) * 0.15);
  }
  return out;
}

const songs: Song[] = [
  { bpm: 80, tonic: 0, mode: "major" },
  { bpm: 86, tonic: 0, mode: "major" },
  { bpm: 93.5, tonic: 9, mode: "minor" },
  { bpm: 104, tonic: 7, mode: "major" },
  { bpm: 120, tonic: 6, mode: "minor" },
  { bpm: 128, tonic: 5, mode: "minor", tuning: 0.3 },
  { bpm: 140, tonic: 3, mode: "major", tuning: -0.25 },
  { bpm: 146.6, tonic: 2, mode: "minor" },
  { bpm: 156.3, tonic: 11, mode: "major" },
];
const TONICS = ["C", "C♯/D♭", "D", "E♭", "E", "F", "F♯", "G", "G♯/A♭", "A", "B♭", "B"];

for (const song of songs) {
  test(`${song.bpm} BPM, ${TONICS[song.tonic]} ${song.mode}`, () => {
    const { bpm, key } = analyze(synthesize(song), RATE);
    assert.ok(bpm !== null && key !== null);
    assert.ok(Math.abs(bpm - song.bpm) < 0.1, `got ${bpm} BPM`);
    assert.ok(TONICS[song.tonic].split("/").includes(key.tonic), `got ${key.tonic} ${key.mode}`);
    assert.equal(key.mode, song.mode);
  });
}

test("very slow songs may be counted at double tempo", () => {
  const { bpm } = analyze(synthesize({ bpm: 72, tonic: 0, mode: "major" }), RATE);
  assert.ok(bpm !== null);
  assert.ok([72, 144].some((valid) => Math.abs(bpm - valid) < 0.1), `got ${bpm} BPM`);
});

test("i–VI–III–VII finds the minor key or its relative major", () => {
  // These four chords are also vi–IV–I–V, so both readings are valid.
  const chords = [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]];
  const { key } = analyze(synthesize({ bpm: 120, tonic: 9, mode: "minor", chords }), RATE);
  assert.ok(["A minor", "C major"].includes(`${key?.tonic} ${key?.mode}`), `got ${key?.tonic} ${key?.mode}`);
});

test("Camelot codes", () => {
  const camelot = (song: Song) => analyze(synthesize(song, 20), RATE).key?.camelot;
  assert.equal(camelot({ bpm: 120, tonic: 0, mode: "major" }), "8B");
  assert.equal(camelot({ bpm: 120, tonic: 9, mode: "minor" }), "8A");
});

test("silence and very short files have no result", () => {
  const nothing = { bpm: null, key: null, runnerUpKey: null };
  assert.deepEqual(analyze(new Float32Array(RATE * 10), RATE), nothing);
  assert.deepEqual(analyze(new Float32Array(100), RATE), nothing);
});
