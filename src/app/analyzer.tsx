"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import type { Analysis } from "@/lib/audio/analyze";
import { analyzeFile, UnreadableAudioError } from "@/lib/audio/analyze-file";
import { Deck } from "@/lib/deck/deck";
import { formatBpm, formatKey, formatPitch } from "./format";
import { Controls } from "./turntable/controls";
import { Turntable } from "./turntable/turntable";

type State =
  | { status: "idle" }
  | { status: "analyzing"; file: File }
  | { status: "done"; file: File; analysis: Analysis }
  | { status: "error"; message: string };

export function Analyzer() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const [unplayable, setUnplayable] = useState(false);
  const [deck] = useState(() => new Deck());
  const deckState = useSyncExternalStore(deck.subscribe, deck.getState, deck.getState);
  const input = useRef<HTMLInputElement>(null);
  const busy = state.status === "analyzing";

  useEffect(() => () => deck.eject(), [deck]);

  // Space starts and stops the record, unless it would press something else.
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const onControl = (event.target as Element).closest("button, input, a, select, textarea");
      if (event.code !== "Space" || event.repeat || onControl) return;
      if (!deck.getState().track) return;
      event.preventDefault();
      deck.setPlaying(!deck.getState().playing);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [deck]);

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    setState({ status: "analyzing", file });
    setUnplayable(false);
    deck.load(file).catch(() => setUnplayable(true));
    try {
      setState({ status: "done", file, analysis: await analyzeFile(file) });
    } catch (error) {
      const message =
        error instanceof UnreadableAudioError
          ? `Your browser can't read ${file.name}. It may be damaged or in an unsupported format. MP3, WAV, AIFF and M4A usually work.`
          : `Something went wrong while analyzing ${file.name}. Try again.`;
      setState({ status: "error", message });
    }
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    handleFile(event.dataTransfer.files[0]);
  }

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={handleDrop}
      className="flex flex-col gap-x-12 gap-y-8 lg:flex-row lg:items-start"
    >
      <div className="relative w-full min-w-0 lg:flex-1">
        <div
          aria-hidden="true"
          className={`absolute -inset-3 rounded-3xl bg-accent/15 transition-opacity ${
            dragging ? "opacity-100" : "opacity-0"
          }`}
        />
        <Turntable
          deck={deck}
          track={deckState.track}
          analysis={state.status === "done" ? state.analysis : null}
          onChooseFile={() => input.current?.click()}
        />
        <div className="relative pt-6">
          <Controls deck={deck} state={deckState} />
        </div>
      </div>

      {/* Nothing here may change height while the fader moves, or the text would jump. */}
      <div className="relative w-full lg:w-72 lg:shrink-0 lg:self-stretch">
        {/* Beside the middle of the deck at first, then up to its top edge to make room for the song. */}
        <label
          className={`relative top-0 translate-y-0 bg-background duration-700 ease-[cubic-bezier(0.5,0,0.15,1)] [transition-property:top,translate,border-color] motion-reduce:duration-0 ${
            state.status === "idle" ? "lg:top-1/2 lg:-translate-y-1/2" : ""
          } flex flex-col items-center rounded-lg border border-line px-5 py-4 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent ${
            busy ? "cursor-progress" : "cursor-pointer hover:border-accent"
          }`}
        >
          <input
            ref={input}
            type="file"
            accept="audio/*,.aif,.aiff,.aifc"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              handleFile(event.target.files?.[0]);
              event.target.value = ""; // lets the same file be picked again
            }}
          />
          <span className="font-medium">
            {busy ? "Analyzing…" : state.status === "done" ? "Choose another song" : "Choose a song"}
          </span>
          <span className="mt-1 text-sm text-muted">
            Or drop one on the turntable. It stays on your device.
          </span>
        </label>

        <div aria-live="polite" aria-busy={busy}>
          {state.status === "error" && <p className="mt-8 animate-appear [animation-delay:350ms]">{state.message}</p>}
          {(state.status === "analyzing" || state.status === "done") && (
            <Result
              file={state.file}
              analysis={state.status === "done" ? state.analysis : null}
            />
          )}
        </div>
        {(state.status === "analyzing" || state.status === "done") && (
          <AtThisPitch
            analysis={state.status === "done" ? state.analysis : null}
            pitch={deckState.pitch}
          />
        )}
        {unplayable && state.status === "done" && (
          <p className="mt-6 animate-appear text-sm">
            This song can&apos;t be played on the turntable.
          </p>
        )}
      </div>
    </div>
  );
}

/** The song's details, or placeholders of the same size until the analysis is in. */
function Result({ file, analysis }: { file: File; analysis: Analysis | null }) {
  // Appears once the box above has moved out of the way.
  return (
    <section className="mt-8 animate-appear [animation-delay:350ms]">
      <h2 className="line-clamp-2 font-medium wrap-anywhere" title={file.name}>
        {file.name}
      </h2>
      <dl className="mt-6 grid gap-8 sm:grid-cols-2 lg:grid-cols-1">
        <Finding
          name="BPM"
          value={analysis && (analysis.bpm === null ? "–" : formatBpm(analysis.bpm))}
          note={
            analysis && analysis.bpm !== null
              ? `Also counts as ${formatBpm(analysis.bpm / 2)} or ${formatBpm(analysis.bpm * 2)}.`
              : "No steady beat found."
          }
        />
        <Finding
          name="Key"
          value={analysis && (analysis.key ? formatKey(analysis.key) : "–")}
          note={
            analysis?.key && analysis.runnerUpKey
              ? `Camelot ${analysis.key.camelot}. Next closest: ${formatKey(analysis.runnerUpKey)}.`
              : "No clear notes found."
          }
        />
      </dl>
    </section>
  );
}

function Finding({ name, value, note }: { name: string; value: string | null; note: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{name}</dt>
      <dd>
        <p className="mt-1 text-5xl font-semibold tracking-tight tabular-nums">
          {value === null ? <Skeleton width="w-32" /> : <Appear>{value}</Appear>}
        </p>
        <p className="mt-3 text-sm text-muted">
          {value === null ? <Skeleton width="w-52" /> : <Appear>{note}</Appear>}
        </p>
      </dd>
    </div>
  );
}

/**
 * What the pitch fader does to the song. Always shown, at a fixed height, so
 * moving the fader never shifts the page. Kept out of the live region, since
 * it changes constantly while dragging.
 */
function AtThisPitch({ analysis, pitch }: { analysis: Analysis | null; pitch: number }) {
  const semitones = Math.round(120 * Math.log2(1 + pitch)) / 10;
  const sign = semitones > 0 ? "+" : semitones < 0 ? "−" : "";
  const rows = [
    ["Pitch", formatPitch(pitch)],
    ["Playing at", analysis?.bpm ? `${(analysis.bpm * (1 + pitch)).toFixed(1)} BPM` : "–"],
    ["Key shift", `${sign}${Math.abs(semitones).toFixed(1)} semitones`],
  ];
  return (
    <dl className="mt-8 grid animate-appear gap-2 [animation-delay:350ms] border-t border-line pt-5 text-sm tabular-nums">
      {rows.map(([name, value]) => (
        <div key={name} className="flex justify-between gap-4">
          <dt className="text-muted">{name}</dt>
          <dd>{analysis ? <Appear>{value}</Appear> : <Skeleton width="w-20" />}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Takes up exactly one line of the text it stands in for. */
function Skeleton({ width }: { width: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-[0.75em] max-w-full animate-pulse rounded bg-line/70 motion-reduce:animate-none ${width}`}
    />
  );
}

function Appear({ children }: { children: ReactNode }) {
  return <span className="inline-block animate-appear">{children}</span>;
}
