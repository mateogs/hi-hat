"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import type { Analysis } from "@/lib/audio/analyze";
import { analyzeFile, UnreadableAudioError } from "@/lib/audio/analyze-file";
import { Deck } from "@/lib/deck/deck";
import { formatBpm, formatKey } from "./format";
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
          ? `Your browser can't read ${file.name}. It may be damaged or in an unsupported format. MP3, WAV and M4A usually work.`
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
      className="flex flex-1 flex-col gap-x-12 gap-y-6 lg:flex-row lg:items-center"
    >
      <div
        className={`mx-auto w-full max-w-[calc((100svh-15rem)*1.21)] min-w-0 rounded-3xl transition-colors max-lg:max-w-3xl lg:flex-1 ${
          dragging ? "bg-accent/15" : ""
        }`}
      >
        <Turntable
          deck={deck}
          track={deckState.track}
          analysis={state.status === "done" ? state.analysis : null}
          onChooseFile={() => input.current?.click()}
        />
        <div className="px-1 pt-2 sm:px-6">
          <Controls deck={deck} state={deckState} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl lg:w-72 lg:shrink-0">
        <label
          className={`flex flex-col items-center rounded-lg border border-line px-5 py-4 text-center transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent ${
            busy ? "cursor-progress" : "cursor-pointer hover:border-accent"
          }`}
        >
          <input
            ref={input}
            type="file"
            accept="audio/*"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              handleFile(event.target.files?.[0]);
              event.target.value = ""; // lets the same file be picked again
            }}
          />
          <span className="max-w-full font-medium wrap-anywhere">
            {busy
              ? `Analyzing ${state.file.name}…`
              : state.status === "done"
                ? "Choose another song"
                : "Choose a song"}
          </span>
          <span className="mt-1 text-sm text-muted">
            Or drop one on the turntable. It stays on your device.
          </span>
        </label>

        <div aria-live="polite">
          {state.status === "error" && <p className="mt-8">{state.message}</p>}
          {state.status === "done" && (
            <>
              <Result file={state.file} analysis={state.analysis} />
              {unplayable && (
                <p className="mt-6 text-sm">This song can&apos;t be played on the turntable.</p>
              )}
            </>
          )}
        </div>
        {state.status === "done" && <Shifted analysis={state.analysis} pitch={deckState.pitch} />}
        {deckState.track && (
          <p className="mt-6 text-sm text-muted">
            Drag the record to scratch, or move the arm to skip through the song.
          </p>
        )}
      </div>
    </div>
  );
}

function Result({ file, analysis }: { file: File; analysis: Analysis }) {
  const { bpm, key, runnerUpKey } = analysis;
  return (
    <section className="mt-8">
      <h2 className="font-medium wrap-anywhere">{file.name}</h2>
      <dl className="mt-6 grid gap-8 sm:grid-cols-2 lg:grid-cols-1">
        <div>
          <dt className="text-sm text-muted">BPM</dt>
          <dd>
            <p className="mt-1 text-5xl font-semibold tracking-tight tabular-nums">
              {bpm === null ? "–" : formatBpm(bpm)}
            </p>
            <p className="mt-3 text-sm text-muted">
              {bpm === null
                ? "No steady beat found."
                : `Could also be counted as ${formatBpm(bpm / 2)} or ${formatBpm(bpm * 2)}.`}
            </p>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Key</dt>
          <dd>
            <p className="mt-1 text-5xl font-semibold tracking-tight">
              {key ? formatKey(key) : "–"}
            </p>
            <p className="mt-3 text-sm text-muted">
              {key && runnerUpKey
                ? `Camelot ${key.camelot}. Next closest: ${formatKey(runnerUpKey)}.`
                : "No clear notes found."}
            </p>
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** What the pitch fader does to the song. Kept out of the live region, since it changes while dragging. */
function Shifted({ analysis: { bpm, key }, pitch }: { analysis: Analysis; pitch: number }) {
  if (pitch === 0 || (bpm === null && !key)) return null;
  const semitones = Math.abs(12 * Math.log2(1 + pitch)).toFixed(1);
  const effects = [
    bpm !== null && `${formatBpm(bpm * (1 + pitch))} BPM`,
    key && `${semitones} semitones ${pitch > 0 ? "higher" : "lower"}`,
  ].filter(Boolean);
  return (
    <p className="mt-6 border-t border-line pt-4 text-sm tabular-nums">
      At this pitch: {effects.join(", ")}.
    </p>
  );
}
