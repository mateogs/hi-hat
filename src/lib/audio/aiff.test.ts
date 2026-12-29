import assert from "node:assert/strict";
import { test } from "node:test";
import { aiffToWav } from "./aiff.ts";

const RATE_44100 = [0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]; // as an 80-bit float

const text = (value: string) => [...value].map((c) => c.charCodeAt(0));
const u16 = (value: number) => [value >> 8, value & 255];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 0xffff)];
const chunk = (id: string, data: number[]) => [
  ...text(id),
  ...u32(data.length),
  ...data,
  ...(data.length % 2 ? [0] : []),
];

type Options = { bits: number; channels?: number; frames?: number; type?: string; offset?: number };

function aiff(samples: number[], { bits, channels = 1, frames, type, offset = 0 }: Options) {
  const count = frames ?? samples.length / Math.ceil(bits / 8) / channels;
  const body = [
    ...text(type ? "AIFC" : "AIFF"),
    ...chunk("NAME", text("odd")),
    ...chunk("COMM", [
      ...u16(channels),
      ...u32(count),
      ...u16(bits),
      ...RATE_44100,
      ...(type ? [...text(type), 0, 0] : []),
    ]),
    ...chunk("SSND", [...u32(offset), ...u32(0), ...Array(offset).fill(99), ...samples]),
  ];
  return new Uint8Array([...text("FORM"), ...u32(body.length), ...body]).buffer;
}

function readWav(wav: ArrayBuffer | null) {
  assert.ok(wav);
  const view = new DataView(wav);
  return {
    float: view.getUint16(20, true) === 3,
    channels: view.getUint16(22, true),
    rate: view.getUint32(24, true),
    bits: view.getUint16(34, true),
    data: [...new Uint8Array(wav, 44)],
    view,
  };
}

test("16-bit stereo becomes little-endian WAV", () => {
  const wav = readWav(aiffToWav(aiff([1, 2, 3, 4, 5, 6, 7, 8], { bits: 16, channels: 2 })));
  assert.deepEqual([wav.float, wav.channels, wav.rate, wav.bits], [false, 2, 44100, 16]);
  assert.deepEqual(wav.data, [2, 1, 4, 3, 6, 5, 8, 7]);
});

test("24-bit, and 20-bit stored in 24", () => {
  for (const bits of [24, 20]) {
    const wav = readWav(aiffToWav(aiff([1, 2, 3, 4, 5, 6], { bits })));
    assert.equal(wav.bits, 24);
    assert.deepEqual(wav.data, [3, 2, 1, 6, 5, 4]);
  }
});

test("8-bit samples become unsigned", () => {
  assert.deepEqual(readWav(aiffToWav(aiff([0, 127, 128], { bits: 8 }))).data, [128, 255, 0]);
  const raw = aiff([0, 127, 128], { bits: 8, type: "raw " });
  assert.deepEqual(readWav(aiffToWav(raw)).data, [0, 127, 128]);
});

test("32-bit integers and floats become 32-bit floats", () => {
  const half = [0x40, 0, 0, 0];
  const files = [
    aiff(half, { bits: 32 }),
    aiff([0x3f, 0, 0, 0], { bits: 32, type: "fl32" }),
    aiff([0x3f, 0xe0, 0, 0, 0, 0, 0, 0], { bits: 64, type: "fl64" }),
  ];
  for (const file of files) {
    const wav = readWav(aiffToWav(file));
    assert.deepEqual([wav.float, wav.bits, wav.data.length], [true, 32, 4]);
    assert.equal(wav.view.getFloat32(44, true), 0.5);
  }
});

test("little-endian AIFF-C is copied as it is", () => {
  const wav = readWav(aiffToWav(aiff([1, 2, 3, 4], { bits: 16, type: "sowt" })));
  assert.deepEqual(wav.data, [1, 2, 3, 4]);
});

test("skips the offset, and stops where a cut-off file ends", () => {
  const offset = aiff([1, 2, 3, 4], { bits: 16, offset: 6 });
  assert.deepEqual(readWav(aiffToWav(offset)).data, [2, 1, 4, 3]);
  const cut = aiff([1, 2, 3, 4], { bits: 16, frames: 100 }).slice(0, -1);
  assert.deepEqual(readWav(aiffToWav(cut)).data, [2, 1]);
});

test("leaves everything else to the browser", () => {
  assert.equal(aiffToWav(new ArrayBuffer(0)), null);
  assert.equal(aiffToWav(new Uint8Array(text("RIFF    WAVEfmt ")).buffer), null);
  assert.equal(aiffToWav(new Uint8Array(text("FORM    AIFF")).buffer), null);
  assert.equal(aiffToWav(aiff([1, 2], { bits: 16, type: "ima4" })), null);
});
