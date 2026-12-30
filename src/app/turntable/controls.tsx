"use client";

import { useEffect, useRef } from "react";
import type { Deck, DeckState } from "@/lib/deck/deck";
import { PITCH_RANGE } from "@/lib/deck/geometry";
import { formatPitch, formatTime } from "../format";

export function Controls({ deck, state }: { deck: Deck; state: DeckState }) {
  const { track, playing, pitch } = state;
  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        disabled={!track}
        onClick={() => deck.setPlaying(!playing)}
        aria-label={playing ? "Pause" : "Play"}
        className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent text-background transition active:scale-95 disabled:cursor-default disabled:opacity-35"
      >
        <svg viewBox="0 0 24 24" className="size-6 fill-current" aria-hidden="true">
          {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 4.8v14.4L19.5 12z" />}
        </svg>
      </button>
      <Seek deck={deck} state={state} />

      {/* The fader on the deck, for keyboards and screen readers. */}
      <div className="sr-only">
        <input
          type="range"
          aria-label="Pitch"
          min={-PITCH_RANGE}
          max={PITCH_RANGE}
          step={0.001}
          value={pitch}
          aria-valuetext={formatPitch(pitch)}
          onChange={(event) => deck.setPitch(Number(event.target.value))}
        />
      </div>
    </div>
  );
}

/** The song's waveform, with a slider over it. Redrawn outside React because it moves every frame. */
function Seek({ deck, state: { track, loading } }: { deck: Deck; state: DeckState }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let drawn = "";
    let started = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const element = canvas.current;
      if (!element || !slider.current || !clock.current) return;
      const position = track ? deck.positionAt(now) : 0;
      const progress = track ? position / track.duration : 0;
      const width = Math.round(element.clientWidth * devicePixelRatio);
      const height = Math.round(element.clientHeight * devicePixelRatio);
      const { color, accentColor } = getComputedStyle(element);
      started ||= now;
      // Bars rise from left to right when a song arrives, and ripple while one loads.
      const grown = calm ? 2 : (now - started) / 450;
      const ripple = loading && !calm ? now / 260 : 0;
      const key = [Math.round(progress * width), width, height, color, Math.min(2, grown), ripple].join();
      const time = formatTime(position);
      if (clock.current.textContent !== time) {
        clock.current.textContent = time;
        slider.current.value = String(position);
        slider.current.setAttribute("aria-valuetext", time);
      }
      if (key === drawn) return;
      drawn = key;

      element.width = width;
      element.height = height;
      const context = element.getContext("2d")!;
      const bar = 2 * devicePixelRatio;
      const gap = devicePixelRatio;
      const count = Math.floor(width / (bar + gap));
      for (let i = 0; i < count; i++) {
        const x = i * (bar + gap);
        const peak = track ? loudestBetween(track.peaks, i / count, (i + 1) / count) : 0;
        const rise = Math.min(1, Math.max(0, grown - i / count));
        const wave = loading ? 0.14 + 0.1 * Math.sin(i / 5 - ripple) : 0;
        const size = Math.max(bar, (peak * (1 - (1 - rise) ** 3) + wave) * height);
        context.fillStyle = x < progress * width ? accentColor : color;
        context.fillRect(x, (height - size) / 2, bar, size);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [deck, track, loading]);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 text-sm text-muted tabular-nums">
      <span ref={clock} className="w-10">0:00</span>
      <div className="relative h-12 min-w-0 flex-1 rounded has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent">
        <canvas ref={canvas} aria-hidden="true" className="size-full text-line accent-accent" />
        <input
          ref={slider}
          type="range"
          aria-label="Position in the song"
          min={0}
          max={track?.duration ?? 0}
          step={0.1}
          defaultValue={0}
          disabled={!track}
          onInput={(event) => deck.seek(Number(event.currentTarget.value))}
          className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
        />
      </div>
      <span className="w-10 text-right">{track ? formatTime(track.duration) : "–:––"}</span>
    </div>
  );
}

/** Loudest peak in a stretch of the song, given as shares of its length. */
function loudestBetween(peaks: Float32Array, from: number, to: number) {
  let loudest = 0;
  const end = Math.max(from * peaks.length + 1, to * peaks.length);
  for (let i = Math.floor(from * peaks.length); i < end && i < peaks.length; i++) {
    loudest = Math.max(loudest, peaks[i]);
  }
  return loudest;
}
