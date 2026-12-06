"use client";

import type { Dossier } from "@/lib/schemas/dossier";
import { SCORE_WEIGHTS, type IcpScore } from "@/lib/schemas/icp";

// Lead Dossier Card: the ICP verdict first (what a salesperson needs to decide),
// then the research that supports it.

export function DossierCard({ dossier, icp }: { dossier: Dossier; icp: IcpScore }) {
  return (
    <article className="flex flex-col gap-5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <CompanyHeader dossier={dossier} />
      <ScorePanel icp={icp} />
      <PainPoints icp={icp} />
      <PitchAngle icp={icp} />
      <DigitalGaps gaps={dossier.digital_gaps} />
      <TechStack stack={dossier.tech_stack} />
      <NewsList news={dossier.recent_news} />
      <Contacts contacts={dossier.contacts} />
      <ResearchQuality dossier={dossier} />
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{title}</h3>
      {children}
    </section>
  );
}

function CompanyHeader({ dossier }: { dossier: Dossier }) {
  const c = dossier.company;
  return (
    <header className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-xl font-semibold text-zinc-50">{c.name}</h2>
        <a href={c.website} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-emerald-400 hover:underline">
          {c.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
        </a>
      </div>
      <p className="text-sm text-zinc-300">{c.one_liner}</p>
      <div className="flex flex-wrap gap-1.5 pt-1">
        <Chip>{c.industry}</Chip>
        <Chip>{c.business_model}</Chip>
        {c.headquarters && <Chip>{c.headquarters}</Chip>}
      </div>
    </header>
  );
}

const VERDICT_STYLE: Record<IcpScore["verdict"], string> = {
  strong_fit: "text-emerald-400",
  good_fit: "text-lime-400",
  weak_fit: "text-amber-400",
  not_a_fit: "text-red-400",
};

function ScorePanel({ icp }: { icp: IcpScore }) {
  const parts = [
    { label: "Industry fit", key: "industry_fit", max: SCORE_WEIGHTS.industry_fit },
    { label: "Tech gap opportunity", key: "tech_gap_opportunity", max: SCORE_WEIGHTS.tech_gap_opportunity },
    { label: "Growth signals", key: "growth_signals", max: SCORE_WEIGHTS.growth_signals },
  ] as const;

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 sm:flex-row sm:items-center">
      <div className="flex shrink-0 flex-col items-center px-2">
        <span className={`font-mono text-5xl font-bold ${VERDICT_STYLE[icp.verdict]}`}>{icp.fit_score}</span>
        <span className="text-[10px] uppercase tracking-wider text-zinc-500">fit score / 100</span>
        <span className={`mt-1 text-xs font-semibold uppercase ${VERDICT_STYLE[icp.verdict]}`}>
          {icp.verdict.replace(/_/g, " ")}
        </span>
      </div>
      <ul className="flex flex-1 flex-col gap-3">
        {parts.map(({ label, key, max }) => {
          const part = icp.score_breakdown[key];
          return (
            <li key={key} className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-300">{label}</span>
                <span className="font-mono text-zinc-400">
                  {part.score}/{max}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(part.score / max) * 100}%` }} />
              </div>
              <p className="text-xs leading-snug text-zinc-500">{part.reasoning}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PainPoints({ icp }: { icp: IcpScore }) {
  return (
    <Section title="Top 3 pain points & opportunities">
      <ol className="flex flex-col gap-2">
        {icp.pain_points.map((p, i) => (
          <li key={i} className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <p className="text-sm font-medium text-zinc-100">
              <span className="mr-2 font-mono text-emerald-400">{i + 1}</span>
              {p.title}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              <span className="text-zinc-500">Evidence: </span>
              {p.evidence}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              <span className="text-zinc-500">Impact: </span>
              {p.business_impact}
            </p>
            <p className="mt-1 text-xs text-emerald-300/80">
              <span className="text-zinc-500">How we help: </span>
              {p.how_we_help}
            </p>
          </li>
        ))}
      </ol>
      {icp.disqualifiers.length > 0 && (
        <p className="text-xs text-amber-400/80">⚠ {icp.disqualifiers.join(" · ")}</p>
      )}
    </Section>
  );
}

function PitchAngle({ icp }: { icp: IcpScore }) {
  const p = icp.pitch_angle;
  return (
    <Section title="Recommended pitch angle">
      <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 p-3">
        <p className="text-sm font-semibold text-zinc-50">{p.headline}</p>
        <p className="mt-1 text-xs text-zinc-400">
          Lead with <span className="text-emerald-300">{p.lead_service}</span>. Why now: {p.why_now}
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-zinc-300">
          {p.talking_points.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

const SEVERITY_STYLE = {
  high: "bg-red-500/15 text-red-300",
  medium: "bg-amber-500/15 text-amber-300",
  low: "bg-zinc-700/40 text-zinc-400",
} as const;

function DigitalGaps({ gaps }: { gaps: Dossier["digital_gaps"] }) {
  if (gaps.length === 0) return null;
  return (
    <Section title="Digital gaps found">
      <ul className="flex flex-col gap-1.5">
        {gaps.map((g, i) => (
          <li key={i} className="flex items-start gap-2 text-xs text-zinc-300">
            <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${SEVERITY_STYLE[g.severity]}`}>
              {g.severity}
            </span>
            <span className="shrink-0 font-mono text-[10px] uppercase text-zinc-500">{g.area}</span>
            <span>{g.finding}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const STACK_LABELS: Record<keyof Dossier["tech_stack"], string> = {
  cms_ecommerce: "Platform",
  frontend_framework: "Frontend",
  hosting_cdn: "Hosting",
  analytics: "Analytics",
  marketing_pixel: "Marketing",
  chat_support: "Chat",
  other: "Other",
};

function TechStack({ stack }: { stack: Dossier["tech_stack"] }) {
  const groups = (Object.keys(STACK_LABELS) as (keyof Dossier["tech_stack"])[]).filter((k) => stack[k].length > 0);
  return (
    <Section title="Tech stack">
      {groups.length === 0 ? (
        <p className="text-xs text-zinc-500">No technologies detected.</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
          {groups.map((k) => (
            <div key={k} className="contents">
              <dt className="pt-0.5 text-zinc-500">{STACK_LABELS[k]}</dt>
              <dd className="flex flex-wrap gap-1">
                {stack[k].map((t) => (
                  <Chip key={t}>{t}</Chip>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Section>
  );
}

function NewsList({ news }: { news: Dossier["recent_news"] }) {
  return (
    <Section title="Recent news & signals">
      {news.length === 0 ? (
        <p className="text-xs text-zinc-500">No recent news found for this company.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {news.map((n, i) => (
            <li key={i} className="text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-zinc-500">{n.date ?? "undated"}</span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-400">
                  {n.signal.replace(/_/g, " ")}
                </span>
              </div>
              {n.url ? (
                <a href={n.url} target="_blank" rel="noopener noreferrer" className="text-zinc-200 hover:text-emerald-300 hover:underline">
                  {n.headline}
                </a>
              ) : (
                <p className="text-zinc-200">{n.headline}</p>
              )}
              <p className="text-zinc-500">{n.why_it_matters}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Contacts({ contacts }: { contacts: Dossier["contacts"] }) {
  const socials = Object.entries(contacts.social_links).filter(([, url]) => url) as [string, string][];
  if (contacts.emails.length === 0 && contacts.phones.length === 0 && socials.length === 0) return null;
  return (
    <Section title="Contacts & socials">
      <div className="flex flex-wrap gap-1.5 text-xs">
        {contacts.emails.map((e) => (
          <a key={e} href={`mailto:${e}`} className="rounded border border-zinc-700 px-2 py-0.5 font-mono text-zinc-300 hover:border-emerald-600">
            {e}
          </a>
        ))}
        {contacts.phones.map((p) => (
          <span key={p} className="rounded border border-zinc-700 px-2 py-0.5 font-mono text-zinc-300">
            {p}
          </span>
        ))}
        {socials.map(([network, url]) => (
          <a
            key={network}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded border border-zinc-700 px-2 py-0.5 capitalize text-zinc-300 hover:border-emerald-600"
          >
            {network}
          </a>
        ))}
      </div>
    </Section>
  );
}

function ResearchQuality({ dossier }: { dossier: Dossier }) {
  return (
    <footer className="border-t border-zinc-800 pt-3 text-xs text-zinc-500">
      Research confidence: <span className="font-semibold uppercase text-zinc-300">{dossier.research_confidence}</span>
      {dossier.data_limitations.length > 0 && <> · {dossier.data_limitations.join(" · ")}</>}
    </footer>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">{children}</span>;
}
