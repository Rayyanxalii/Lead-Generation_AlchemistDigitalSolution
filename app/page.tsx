// Home page (the "/" URL). For now it's just the Agent Studio shell.
// The input bar, live timeline, dossier card and outreach tabs are added in later features.

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-2">
        <p className="font-mono text-xs uppercase tracking-widest text-emerald-400">
          Agent Studio
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50">
          B2B Lead Research &amp; Outreach Agent
        </h1>
        <p className="max-w-2xl text-zinc-400">
          Paste a company URL and your offer. A Gemini agent researches the company, scores it
          against your Ideal Customer Profile, and drafts outreach for you to approve.
        </p>
      </header>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-6">
        <p className="text-sm text-zinc-500">
          Setup check: open <code className="font-mono text-zinc-300">/api/health</code> to
          confirm your environment keys and Supabase tables are ready.
        </p>
      </section>
    </main>
  );
}
