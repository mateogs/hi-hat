/** How each uncompressed AIFF-C type stores samples. Plain AIFF is always "NONE". */
const ENCODINGS: Record<string, { float?: boolean; littleEndian?: boolean; unsigned?: boolean }> = {
  NONE: {},
  twos: {},
  in24: {},
  in32: {},
  sowt: { littleEndian: true },
  "raw ": { unsigned: true },
  fl32: { float: true },
  FL32: { float: true },
  fl64: { float: true },
  FL64: { float: true },
};

const WAV_HEADER = 44;

/**
 * Rewrites an uncompressed AIFF file as WAV, which every browser can decode.
 * Returns null for anything else, including compressed AIFF-C.
 */
export function aiffToWav(bytes: ArrayBuffer): ArrayBuffer | null {
  const view = new DataView(bytes);
  if (bytes.byteLength < 12 || readId(view, 0) !== "FORM") return null;
  const form = readId(view, 8);
  if (form !== "AIFF" && form !== "AIFC") return null;

  let format: { channels: number; frames: number; bits: number; rate: number; type: string } | null =
    null;
  let sound: { start: number; end: number } | null = null;
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const id = readId(view, at);
    const size = view.getUint32(at + 4);
    const start = at + 8;
    const end = Math.min(bytes.byteLength, start + size);
    if (id === "COMM" && end - start >= (form === "AIFC" ? 22 : 18)) {
      format = {
        channels: view.getUint16(start),
        frames: view.getUint32(start + 2),
        bits: view.getUint16(start + 6),
        rate: Math.round(readExtended(view, start + 8)),
        type: form === "AIFC" ? readId(view, start + 18) : "NONE",
      };
    } else if (id === "SSND" && end - start >= 8) {
      sound = { start: Math.min(end, start + 8 + view.getUint32(start)), end };
    }
    at = start + size + (size % 2); // chunks are padded to an even length
  }
  if (!format || !sound) return null;

  const { channels, bits, rate, type } = format;
  const encoding = ENCODINGS[type];
  // Odd depths such as 20 bits are padded at the low end, so whole bytes can be read as they are.
  const width = Math.ceil(bits / 8);
  const validWidth = encoding?.float ? width === 4 || width === 8 : width >= 1 && width <= 4;
  if (!encoding || !validWidth || channels === 0 || rate <= 0) return null;

  const frames = Math.min(
    format.frames,
    Math.floor((sound.end - sound.start) / (width * channels)),
  );
  const count = frames * channels;

  // 32-bit integers and 64-bit floats become 32-bit floats, which more browsers accept in WAV.
  const toFloat = encoding.float || width === 4;
  const outWidth = toFloat ? 4 : width;
  const wav = new ArrayBuffer(WAV_HEADER + count * outWidth);
  const out = new DataView(wav);
  writeWavHeader(out, { channels, rate, width: outWidth, float: toFloat });

  const { littleEndian = false } = encoding;
  if (toFloat) {
    for (let i = 0; i < count; i++) {
      const at = sound.start + i * width;
      const value = !encoding.float
        ? view.getInt32(at, littleEndian) / 2 ** 31
        : width === 8
          ? view.getFloat64(at, littleEndian)
          : view.getFloat32(at, littleEndian);
      out.setFloat32(WAV_HEADER + i * 4, value, true);
    }
    return wav;
  }

  const source = new Uint8Array(bytes, sound.start, count * width);
  const target = new Uint8Array(wav, WAV_HEADER);
  if (width === 1) {
    // 8-bit samples are signed in AIFF but unsigned in WAV.
    const flip = encoding.unsigned ? 0 : 0x80;
    for (let i = 0; i < count; i++) target[i] = source[i] ^ flip;
  } else if (littleEndian) {
    target.set(source);
  } else {
    for (let i = 0; i < source.length; i += width) {
      for (let b = 0; b < width; b++) target[i + b] = source[i + width - 1 - b];
    }
  }
  return wav;
}

function writeWavHeader(
  out: DataView,
  { channels, rate, width, float }: { channels: number; rate: number; width: number; float: boolean },
) {
  writeId(out, 0, "RIFF");
  out.setUint32(4, out.byteLength - 8, true);
  writeId(out, 8, "WAVE");
  writeId(out, 12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, float ? 3 : 1, true);
  out.setUint16(22, channels, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * channels * width, true);
  out.setUint16(32, channels * width, true);
  out.setUint16(34, width * 8, true);
  writeId(out, 36, "data");
  out.setUint32(40, out.byteLength - WAV_HEADER, true);
}

function readId(view: DataView, at: number) {
  return String.fromCharCode(...new Uint8Array(view.buffer, at, 4));
}

function writeId(view: DataView, at: number, id: string) {
  for (let i = 0; i < 4; i++) view.setUint8(at + i, id.charCodeAt(i));
}

/** AIFF stores the sample rate as an 80-bit float, which JavaScript can't read directly. */
function readExtended(view: DataView, at: number) {
  const exponent = (view.getUint16(at) & 0x7fff) - 16383;
  return view.getUint32(at + 2) * 2 ** (exponent - 31) + view.getUint32(at + 6) * 2 ** (exponent - 63);
}
