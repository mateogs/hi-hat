import { Analyzer } from "./analyzer";

// On wide screens the page is as wide as a turntable that fits the window's
// height (1.335 is its shape), plus the song details beside it and the margins.
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 overflow-x-clip px-5 py-6 sm:px-8 lg:max-w-[clamp(60rem,calc((100svh-14rem)*1.335+25rem),96rem)]">
      <header className="relative flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">hi-hat</h1>
        <p className="text-muted">Find the BPM and key of your songs.</p>
      </header>
      <Analyzer />
    </main>
  );
}
