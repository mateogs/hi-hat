"use client";

import { useEffect, useRef } from "react";
import type { Deck, DeckState } from "@/lib/deck/deck";
import { PITCH_RANGE } from "@/lib/deck/geometry";
import { formatPitch, formatTime } from "../format";

export function Controls({ deck, state }: { deck: Deck; state: DeckState }) {
  const { track, playing, pitch, volume } = state;
  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      <div className="flex items-center gap-4 sm:col-span-2">
        <button
          type="button"
          disabled={!track}
          onClick={() => deck.setPlaying(!playing)}
          aria-label={playing ? "Pause" : "Play"}
          className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent text-background transition-transform active:scale-95 disabled:cursor-default disabled:opacity-35"
        >
          <svg viewBox="0 0 24 24" className="size-6 fill-current" aria-hidden="true">
            {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 4.8v14.4L19.5 12z" />}
          </svg>
        </button>
        <Seek deck={deck} state={state} />
      </div>

      <label className="block text-sm">
        <span className="flex justify-between text-muted">
          Pitch
          <span className="text-foreground tabular-nums">{formatPitch(pitch)}</span>
        </span>
        <input
          type="range"
          min={-PITCH_RANGE}
          max={PITCH_RANGE}
          step={0.001}
          value={pitch}
          aria-valuetext={formatPitch(pitch)}
          onChange={(event) => deck.setPitch(Number(event.target.value))}
          onDoubleClick={() => deck.setPitch(0)}
          className="mt-2 w-full accent-accent"
        />
      </label>
      <label className="block text-sm">
        <span className="flex justify-between text-muted">
          Volume
          <span className="text-foreground tabular-nums">{Math.round(volume * 100)}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(event) => deck.setVolume(Number(event.target.value))}
          className="mt-2 w-full accent-accent"
        />
      </label>
    </div>
  );
}

/** The song's waveform, with a slider over it. Redrawn outside React because it moves every frame. */
function Seek({ deck, state: { track } }: { deck: Deck; state: DeckState }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let drawn = "";
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const element = canvas.current;
      if (!element || !slider.current || !clock.current) return;
      const position = track ? deck.positionAt(now) : 0;
      const progress = track ? position / track.duration : 0;
      const width = Math.round(element.clientWidth * devicePixelRatio);
      const height = Math.round(element.clientHeight * devicePixelRatio);
      const { color, accentColor } = getComputedStyle(element);
      const key = [Math.round(progress * width), width, height, color].join();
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
        const peak = track ? track.peaks[Math.floor((i / count) * track.peaks.length)] : 0;
        const size = Math.max(bar, peak * height);
        context.fillStyle = x < progress * width ? accentColor : color;
        context.fillRect(x, (height - size) / 2, bar, size);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [deck, track]);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 text-sm text-muted tabular-nums">
      <span ref={clock} className="w-10 text-right">0:00</span>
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
      <span className="w-10">{track ? formatTime(track.duration) : "–:––"}</span>
    </div>
  );
}
