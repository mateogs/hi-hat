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
    <div
      ref={container}
      className={`aspect-[46/38] w-full overflow-hidden transition-opacity duration-700 select-none motion-reduce:transition-none ${
        scene || failed ? "opacity-100" : "opacity-0"
      }`}
    >
      {failed && (
        <p className="flex h-full items-center justify-center rounded-lg border border-line px-6 text-center text-muted">
          Your browser can&apos;t show the 3D turntable. The controls below still work.
        </p>
      )}
    </div>
  );
}
