import { Analyzer } from "./analyzer";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-6 sm:px-8">
      <header className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">hi-hat</h1>
        <p className="text-muted">Find the BPM and key of your songs.</p>
      </header>
      <Analyzer />
    </main>
  );
}
