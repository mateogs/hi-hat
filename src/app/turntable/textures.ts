import * as THREE from "three";
import type { Analysis } from "@/lib/audio/analyze";
import { DECK, FADER, PITCH_RANGE, RECORD, VOLUME } from "@/lib/deck/geometry";
import { formatBpm, formatKey } from "../format";

function draw(
  width: number,
  height: number,
  paint: (context: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function fontFamily() {
  return getComputedStyle(document.body).fontFamily;
}

/** Everything printed on the deck: its name and the markings around the controls. */
export function printTexture() {
  const scale = 48;
  return draw(DECK.width * scale, DECK.depth * scale, (context) => {
    context.scale(scale, scale);
    context.translate(DECK.width / 2, DECK.depth / 2);
    context.fillStyle = "#23272a";
    context.strokeStyle = "#23272a";
    const family = fontFamily();
    const text = (value: string, x: number, z: number, size: number, weight = 600) => {
      context.font = `${weight} ${size}px ${family}`;
      context.fillText(value, x, z);
    };

    context.textBaseline = "middle";
    context.textAlign = "center";
    text("START · STOP", -20.3, 12.75, 0.52);
    text("hi-hat", -19.7, -15.6, 1.5, 700);
    text("PITCH", FADER.x, FADER.z + FADER.travel + 2.3, 0.6);

    text("VOLUME", VOLUME.x, VOLUME.z + VOLUME.radius + 1.25, 0.6);
    for (let step = 0; step <= 10; step++) {
      const angle = (step / 5 - 1) * VOLUME.turn;
      const major = step % 5 === 0;
      const [inner, outer] = [VOLUME.radius + 0.4, VOLUME.radius + (major ? 0.95 : 0.75)];
      context.lineWidth = major ? 0.09 : 0.05;
      context.beginPath();
      context.moveTo(VOLUME.x + inner * Math.sin(angle), VOLUME.z - inner * Math.cos(angle));
      context.lineTo(VOLUME.x + outer * Math.sin(angle), VOLUME.z - outer * Math.cos(angle));
      context.stroke();
    }

    const steps = PITCH_RANGE * 100;
    context.textAlign = "right";
    for (let step = -steps; step <= steps; step++) {
      const z = FADER.z + (step / steps) * FADER.travel;
      const major = step % 4 === 0;
      context.lineWidth = major ? 0.09 : 0.05;
      context.beginPath();
      context.moveTo(FADER.x - 1.75, z);
      context.lineTo(FADER.x - (major ? 2.4 : 2.1), z);
      context.stroke();
      if (major && step !== 0) {
        text(`${step > 0 ? "+" : "−"}${Math.abs(step)}`, FADER.x - 2.55, z + 0.03, 0.55);
      }
    }
  });
}

/** A soft shadow for under the deck, with 4 cm of room to fade out on each side. */
export function shadowTexture() {
  const scale = 12;
  return draw((DECK.width + 8) * scale, (DECK.depth + 8) * scale, (context) => {
    context.shadowColor = "rgb(0 0 0 / 0.6)";
    context.shadowBlur = 2.4 * scale;
    // Only the shadow should land on the canvas, so its shape is drawn outside it.
    const outside = 10000;
    context.shadowOffsetX = outside;
    context.beginPath();
    context.roundRect(
      4.6 * scale - outside, 4.6 * scale, (DECK.width - 1.2) * scale, (DECK.depth - 1.2) * scale, 2 * scale,
    );
    context.fill();
  });
}

export function slipmatTexture() {
  return draw(1024, 1024, (context) => {
    context.fillStyle = "#1b1d1c";
    context.fillRect(0, 0, 1024, 1024);
    context.translate(512, 512);
    context.strokeStyle = "#e5b04a";
    context.lineWidth = 5;
    for (const radius of [478, 462]) {
      context.beginPath();
      context.arc(0, 0, radius, 0, 2 * Math.PI);
      context.stroke();
    }
    context.fillStyle = "#e9ece8";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = `700 190px ${fontFamily()}`;
    context.fillText("hi-hat", 0, -190);
    context.fillStyle = "#e5b04a";
    context.font = `500 50px ${fontFamily()}`;
    context.fillText("Drop a song here", 0, 170);
    context.fillText("or click to choose", 0, 235);
  });
}

/**
 * The record's surface from label (bottom) to edge (top). Loud parts of the
 * song cut a visibly rougher groove, as they do on a real record.
 */
export function grooveTexture(peaks: Float32Array) {
  const height = 2048;
  const inner = RECORD.labelRadius;
  const outer = RECORD.radius;
  const texture = draw(4, height, (context) => {
    for (let y = 0; y < height; y++) {
      const radius = outer - (y / height) * (outer - inner);
      const progress =
        (RECORD.grooveStart - radius) / (RECORD.grooveStart - RECORD.grooveEnd);
      let shade = 5; // smooth lead-in and run-out
      if (progress >= 0 && progress <= 1) {
        const loudness = peaks[Math.min(peaks.length - 1, Math.floor(progress * peaks.length))];
        const ripple = 5 * Math.sin(y * 1.9) + 3 * Math.sin(y * 0.37);
        shade = 9 + 30 * loudness ** 1.5 + ripple;
      } else if (Math.abs(progress - 1.06) < 0.004 || Math.abs(progress - 1.1) < 0.004) {
        shade = 34;
      }
      context.fillStyle = `rgb(${shade} ${shade} ${shade})`;
      context.fillRect(0, y, 4, 1);
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/** The paper label. Its color follows the key, one hue per step of the Camelot wheel. */
export function labelTexture(title: string, analysis: Analysis | null) {
  const size = 1024;
  const step = analysis?.key ? parseInt(analysis.key.camelot, 10) : null;
  const paper = step === null ? "#e3dcc8" : `oklch(0.78 0.13 ${(step - 1) * 30})`;
  const band = step === null ? "#c9bfa4" : `oklch(0.62 0.15 ${(step - 1) * 30})`;
  return draw(size, size, (context) => {
    const family = fontFamily();
    context.fillStyle = paper;
    context.fillRect(0, 0, size, size);
    context.fillStyle = band;
    context.fillRect(0, size / 2, size, size / 2);
    context.translate(size / 2, size / 2);

    context.strokeStyle = "rgb(0 0 0 / 0.35)";
    context.lineWidth = 3;
    context.beginPath();
    context.arc(0, 0, 488, 0, 2 * Math.PI);
    context.stroke();

    context.fillStyle = "#17150f";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = `700 62px ${family}`;
    context.fillText("hi-hat", 0, -385);

    context.font = `600 72px ${family}`;
    const lines = wrap(context, title, 760, 2);
    lines.forEach((line, i) => {
      context.fillText(line, 0, -200 + (i - (lines.length - 1) / 2) * 84);
    });

    if (analysis) {
      context.font = `700 104px ${family}`;
      context.fillText(analysis.bpm === null ? "–" : formatBpm(analysis.bpm), -200, 150);
      context.fillText(analysis.key ? formatKey(analysis.key) : "–", 200, 150, 350);
      context.font = `600 42px ${family}`;
      context.fillText("BPM", -200, 230);
      context.fillText(analysis.key ? `KEY · ${analysis.key.camelot}` : "KEY", 200, 230);
    }
    context.font = `500 44px ${family}`;
    context.fillText("33⅓ rpm", 0, 370);
  });
}

function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxLines: number,
) {
  const fits = (value: string) => context.measureText(value).width <= width;
  const shorten = (value: string) => {
    if (fits(value)) return value;
    let end = value.length;
    while (end > 1 && !fits(`${value.slice(0, end)}…`)) end--;
    return `${value.slice(0, end).trimEnd()}…`;
  };
  const words = text.split(/[\s_]+/).filter(Boolean);
  const lines: string[] = [];
  while (words.length && lines.length < maxLines - 1) {
    let line = words.shift()!;
    while (words.length && fits(`${line} ${words[0]}`)) line += ` ${words.shift()}`;
    lines.push(shorten(line));
  }
  if (words.length) lines.push(shorten(words.join(" ")));
  return lines;
}
