"use client";

import { useEffect, useRef, useState } from "react";
import type { Analysis } from "@/lib/audio/analyze";
import type { Deck, Track } from "@/lib/deck/deck";
import type { TurntableScene } from "./scene";

export function Turntable({
  deck,
  track,
  analysis,
  onChooseFile,
}: {
  deck: Deck;
  track: Track | null;
  analysis: Analysis | null;
  onChooseFile: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chooseFile = useRef(onChooseFile);
  const [scene, setScene] = useState<TurntableScene | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    chooseFile.current = onChooseFile;
  });

  useEffect(() => {
    let current: TurntableScene | null = null;
    let cancelled = false;
    // Loaded separately so the page itself doesn't wait for the 3D library.
    Promise.all([import("./scene"), document.fonts.ready])
      .then(([{ TurntableScene }]) => {
        if (cancelled || !container.current) return;
        current = new TurntableScene(container.current, deck, () => chooseFile.current());
        setScene(current);
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      current?.dispose();
      setScene(null);
    };
  }, [deck]);

  useEffect(() => {
    if (scene && track) scene.setLabel(track.name, analysis);
  }, [scene, track, analysis]);

  return (
    <div className="relative aspect-[1.335] w-full select-none">
      <DeckSkeleton hidden={scene !== null || failed} />
      {/* Reaches past the box by the scene's BLEED, for the shadow and the arm's weight. */}
      <div
        ref={container}
        className={`absolute -inset-[8%] transition-opacity duration-700 motion-reduce:transition-none ${
          scene ? "opacity-100" : "opacity-0"
        }`}
      />
      {failed && (
        <p className="absolute inset-0 flex items-center justify-center rounded-lg border border-line px-6 text-center text-muted">
          Your browser can&apos;t show the 3D turntable. The controls below still work.
        </p>
      )}
    </div>
  );
}

/** A flat stand-in while the 3D library loads, in the same place as the real deck. */
function DeckSkeleton({ hidden }: { hidden: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none ${
        hidden ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="size-full animate-pulse rounded-[3%] bg-line/45 motion-reduce:animate-none">
        <div className="absolute top-[2%] left-[2.5%] aspect-square w-[70%] rounded-full bg-background/70" />
        <div className="absolute top-[47%] right-[6%] h-[36%] w-[6%] rounded bg-background/70" />
      </div>
    </div>
  );
}
