"use client";

import { useEffect, useState, type DragEvent } from "react";
import type { Analysis } from "@/lib/audio/analyze";
import { analyzeFile, UnreadableAudioError } from "@/lib/audio/analyze-file";
import type { Key } from "@/lib/audio/key";

type State =
  | { status: "idle" }
  | { status: "analyzing"; file: File }
  | { status: "done"; file: File; analysis: Analysis }
  | { status: "error"; message: string };

export function Analyzer() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const busy = state.status === "analyzing";

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    setState({ status: "analyzing", file });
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
    <>
      <label
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`mt-8 flex min-h-44 flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent ${
          dragging ? "border-accent bg-accent/10" : "border-line"
        } ${busy ? "cursor-progress" : "cursor-pointer hover:border-accent"}`}
      >
        <input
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
          {busy ? `Analyzing ${state.file.name}…` : "Drop a song here, or click to choose"}
        </span>
        <span className="mt-1 text-sm text-muted">
          The file stays on your device.
        </span>
      </label>

      <div aria-live="polite">
        {state.status === "error" && <p className="mt-8">{state.message}</p>}
        {state.status === "done" && (
          <Result file={state.file} analysis={state.analysis} />
        )}
      </div>
    </>
  );
}

function Result({ file, analysis }: { file: File; analysis: Analysis }) {
  const { bpm, key, runnerUpKey } = analysis;
  return (
    <section className="mt-10">
      <h2 className="font-medium wrap-anywhere">{file.name}</h2>
      <Player file={file} />
      <dl className="mt-6 grid gap-8 sm:grid-cols-2">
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

function Player({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL must be created and revoked together
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <audio controls src={url} className="mt-3 w-full" />;
}

function formatBpm(bpm: number) {
  return String(Math.round(bpm * 10) / 10);
}

function formatKey(key: Key) {
  return `${key.tonic} ${key.mode === "major" ? "maj" : "min"}`;
}
