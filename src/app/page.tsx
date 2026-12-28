import { Analyzer } from "./analyzer";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-6 py-10 sm:py-16">
      <h1 className="text-2xl font-semibold tracking-tight">hi-hat</h1>
      <p className="mt-1 text-muted">Find the BPM and key of any song.</p>
      <Analyzer />
    </main>
  );
}
