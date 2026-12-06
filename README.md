# Autonomous B2B Lead Research & Outreach Agent

An agentic AI sales copilot. Give it a company URL and your agency's offer; a **Google Gemini** agent researches the company with its own tools, qualifies the lead against your **Ideal Customer Profile**, writes a **3-step personalized outreach campaign**, and holds everything in a **human-in-the-loop approval gate** before export.

**Live demo:** **https://b2b-lead-outreach-agent.vercel.app** (setup check: [`/api/health`](https://b2b-lead-outreach-agent.vercel.app/api/health)) · **Stack:** Next.js 16 (App Router, TypeScript) · Gemini 2.5 Flash (function calling + structured output) · Supabase (PostgreSQL) · Tailwind CSS · Zod

![Agent Studio: live timeline, dossier and outreach](docs/screenshots/02-full-result.png)

---

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [The tool-calling loop](#the-tool-calling-loop)
- [The three tools](#the-three-tools)
- [ICP scoring and outreach](#icp-scoring-and-outreach)
- [Human-in-the-loop approval](#human-in-the-loop-approval)
- [Sample output](#sample-output)
- [Screenshots](#screenshots)
- [Setup](#setup)
- [Deploying to Vercel](#deploying-to-vercel)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Guardrails and design decisions](#guardrails-and-design-decisions)
- [Known limitations](#known-limitations)

---

## What it does

| Requirement | Implementation |
|---|---|
| Multi-step research agent with custom tools | Hand-written Gemini function-calling loop (no agent framework) with 3 tools: `fetch_company_website`, `detect_tech_and_signals`, `search_recent_company_news`. Gemini decides which tools to call, in what order, with which arguments. |
| Structured Company Intelligence Dossier | Zod schema → JSON Schema → Gemini structured output, validated with Zod and auto-repaired on failure. |
| ICP qualification | Fit score 1–100 = Industry Fit (/40) + Tech Gap Opportunity (/35) + Growth Signals (/25), scored against a written rubric. Top 3 evidence-backed pain points and a recommended pitch angle. |
| 3-step outreach | Cold email (≤120 words), day-3 follow-up with a new audit insight, LinkedIn connection note (≤300 chars) and DM. Length and cliché rules enforced in code. |
| Human-in-the-loop | Every draft starts as `pending_approval`. Edit, save, regenerate one message with feedback, approve one or all. Any change after approval resets it to pending. |
| Export / dispatch | **Approve & Export** → CRM-ready CSV or full JSON (server-side, approved copy only) and optional webhook (`OUTREACH_WEBHOOK_URL`). |
| Supabase persistence | `leads`, `agent_runs` (full step trace), `outreach_drafts`. The trace is saved after every step. |
| Live reasoning trace UI | Server-Sent Events stream each step to a dark "Agent Studio" timeline with latency and expandable JSON input/output. |
| Batch mode | Paste or upload a CSV of up to 5 URLs; leads run sequentially with a results table and combined export. |

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser: Agent Studio (React client components)"]
    UI["URL / CSV + ICP input"] --> TL["Live timeline"]
    TL --> DC["Dossier card"]
    DC --> OT["Outreach tabs<br/>edit · regenerate · approve · export"]
  end

  subgraph Server["Next.js route handlers (Node.js)"]
    R["POST /api/research<br/>(SSE stream)"] --> P["Lead pipeline"]
    P --> A["1 · Research agent<br/>Gemini tool loop"]
    A --> T1["fetch_company_website"]
    A --> T2["detect_tech_and_signals"]
    A --> T3["search_recent_company_news"]
    P --> D["2 · Compile dossier<br/>structured output"]
    P --> S["3 · ICP scoring<br/>structured output"]
    P --> W["4 · Copywriting<br/>structured output"]
    H["/api/drafts/* · /api/leads/*<br/>save · regenerate · approve"]
    X["/api/export · dispatch"]
  end

  UI -- "POST url + icp_offer" --> R
  R -- "event: step_started / step_finished / result" --> TL
  OT --> H
  OT --> X
  T1 & T2 -. "HTML, headers" .-> Web[("Target website")]
  T3 -. RSS .-> News[("Google News / Bing News")]
  A & D & S & W <--> G[["Gemini 2.5 Flash"]]
  P -- "lead · trace · drafts" --> DB[("Supabase Postgres")]
  H <--> DB
  X --> DB
  X -. optional .-> WH[("Webhook: Zapier / Make / CRM")]
```

**Pipeline stages** (each is one row in the timeline and one entry in `agent_runs.trace`):

| # | Stage | Kind | What it produces |
|---|---|---|---|
| 1–3 | Research agent | tool calls (Gemini decides) | Website content, tech stack + gaps, recent news |
| 4 | `compile_dossier` | Gemini, schema-locked | Company Intelligence Dossier |
| 5 | `icp_scoring` | Gemini, schema-locked; total computed in code | Fit score, breakdown, 3 pain points, pitch angle |
| 6 | `copywriting` | Gemini, schema-locked; length rules checked in code | 4 outreach messages |

A typical run takes **15–30 seconds** and **~15–20k tokens**.

---

## The tool-calling loop

The agent loop is about 40 lines in [`lib/agent/research-agent.ts`](lib/agent/research-agent.ts). It uses the official `@google/genai` SDK directly. No agent framework is involved, so every step is visible and traceable.

```mermaid
sequenceDiagram
  participant L as Agent loop
  participant G as Gemini 2.5 Flash
  participant T as Tool registry
  L->>G: history + 3 tool declarations
  G-->>L: functionCall(s), e.g. fetch_company_website(url)
  par Gemini may request several at once
    L->>T: executeTool(name, args)
    T-->>L: compact result (or error message)
  end
  Note over L: record trace step (input, output, latency)<br/>stream step_finished to the browser
  L->>G: history + functionResponse(s) (matched by id)
  G-->>L: more calls... or plain-text research notes
  Note over L: no calls = Gemini decided it has enough → done
```

```text
history = [ user: "Research this company: <url>" ]
repeat (max 8 turns):
    response = gemini(history, tools)
    history.append(response.content)          # kept verbatim (carries thought signatures)
    if no function calls: return notes         # the model decided it's finished
    results = run all requested tools in parallel, each timed and traced
    history.append(functionResponses(results)) # errors are returned to the model, not thrown
if 8 turns reached: one final call with tools disabled → notes
```

Key points:

- **The model chooses the plan.** In real runs, Gemini sometimes calls all three tools at once and sometimes calls them one after another. It writes the news-search `context` itself from what it read on the site (e.g. `"Basecamp" + "project management software"`), which filters out same-name companies (without it, "Basecamp" returns Ford Bronco Basecamp car news).
- **Tool errors go back to the model.** If a site blocks us, Gemini receives `{ "error": "...HTTP 403" }` and adapts (e.g. still searches news) instead of the run crashing.
- **The model never handles heavy data.** The task's `detect_tech_and_signals(html_content, headers)` is implemented with exactly that signature, but Gemini calls it with a `url`. The loop passes the HTML and headers that `fetch_company_website` already downloaded and kept in a per-run memory. Having the model write 800 KB of HTML as a function argument would be slow, expensive and error-prone.
- **Phase 2 is structured output.** Gemini 2.5 can't combine function calling and a strict JSON schema in one request, so after the loop a separate tool-free call turns the notes plus raw tool results into the schema-validated dossier.

---

## The three tools

| Tool | File | What it does |
|---|---|---|
| `fetch_company_website(url)` | [`fetch-company-website.ts`](lib/tools/fetch-company-website.ts) | Fetches the homepage, then discovers and fetches **about**, **services** and **pricing** pages from real homepage links (with fallbacks like `/pricing`). Extracts titles, meta descriptions, headings, main text, emails, phones and social profiles. Returns a compact `summary` for the model plus the `raw` HTML/headers for the tech audit. Subpage failures are recorded, not fatal. |
| `detect_tech_and_signals(html, headers)` | [`detect-tech-and-signals.ts`](lib/tools/detect-tech-and-signals.ts), [`tech-signatures.ts`](lib/tools/tech-signatures.ts) | Deterministic fingerprinting of ~70 technologies (CMS/e-commerce, frontend frameworks, hosting/CDN, analytics, pixels, chat widgets) from HTML patterns, headers and `<meta generator>`, each with **evidence**. Audits SEO (title, meta, H1, canonical, Open Graph, JSON-LD, viewport, alt text) and performance (HTML size, response time, compression, render-blocking and third-party scripts, lazy loading). Produces a ranked list of **gaps** with exact numbers. Detects redirect pages and JavaScript shells and marks the audit unreliable instead of reporting false gaps. |
| `search_recent_company_news(company_name, context?)` | [`search-recent-company-news.ts`](lib/tools/search-recent-company-news.ts) | Free, keyless news via **Google News RSS** with **Bing News RSS** fallback. Keeps only articles that actually name the company (whole word, brand capitalization), removes syndicated duplicates, limits to the last 12 months, and tags each with signals: `product_launch`, `funding`, `hiring`, `expansion`, `partnership`, `strategy_shift`, `risk`. |

---

## ICP scoring and outreach

**Scoring** ([`score-lead.ts`](lib/agent/score-lead.ts)): Gemini scores each component against a written rubric (e.g. *Industry Fit 35–40 = industry and business model exactly match the ICP*). **The total is computed in code** (`fit_score = industry + tech_gap + growth`, clamped to 1–100), so it always equals the breakdown shown. Each pain point must quote its `evidence` from the dossier.

Same company, different offers, real results:

| Lead | Offer | Fit |
|---|---|---|
| Allbirds | AI automation + web dev for e-commerce & SaaS | **85** strong fit |
| Basecamp | same | **60–77** across runs, good/strong fit (mature, few gaps; disqualifier noted) |
| Allbirds | Patient-acquisition marketing for dental clinics in Texas | **5** not a fit |

**Copywriting** ([`write-outreach.ts`](lib/agent/write-outreach.ts), [`schemas/outreach.ts`](lib/schemas/outreach.ts)): value-first, peer-to-peer voice; every message cites a specific finding; merge tags `{{first_name}}` / `{{sender_name}}` for CRM mail-merge; no invented clients, numbers or metrics. Word and character limits and a banned-cliché list are Zod `.refine()` rules. A violation (e.g. a 140-word email) triggers an automatic repair prompt naming the exact problem.

---

## Human-in-the-loop approval

```mermaid
stateDiagram-v2
  [*] --> pending_approval: campaign generated
  pending_approval --> pending_approval: edit + save / regenerate with feedback (version+1)
  pending_approval --> approved: Approve / Approve all
  approved --> pending_approval: any edit or regeneration
  approved --> exported: Approve & Export (CSV / JSON / webhook)
```

- **Regenerate with feedback** rewrites *one* message (e.g. *"Make it shorter and focus on SEO speed"*) using the saved research, the other three messages for consistency, and the same quality rules.
- **An approval covers the exact text approved.** Saving or regenerating always resets the status to `pending_approval` on the server.
- **Optimistic concurrency.** Each save carries the version it was based on. If the draft changed elsewhere, the save is refused with `409 Conflict` instead of silently overwriting.
- **Export reads from the database** and refuses unless all four messages are approved.

---

## Sample output

Real output from one run on `allbirds.com` (files in [`docs/samples/`](docs/samples)):

- [`lead-dossier.json`](docs/samples/lead-dossier.json): Company Intelligence Dossier
- [`icp-score.json`](docs/samples/icp-score.json): fit score, breakdown, pain points, pitch angle
- [`outreach-campaign.json`](docs/samples/outreach-campaign.json): the 4 messages
- [`agent-trace.json`](docs/samples/agent-trace.json): the step-by-step tool trace with latencies

<details>
<summary><b>Lead Dossier (excerpt)</b></summary>

```json
{
  "company": {
    "name": "Allbirds",
    "website": "https://www.allbirds.com/",
    "industry": "E-commerce - Footwear & Apparel",
    "business_model": "B2C",
    "one_liner": "Allbirds offers sustainable footwear and apparel made from natural and renewable materials like superfine Merino wool, tree fiber, and sugarcane for eco-conscious consumers."
  },
  "tech_stack": {
    "cms_ecommerce": ["Shopify"],
    "hosting_cdn": ["Cloudflare"],
    "analytics": ["Google Tag Manager", "Microsoft Clarity"],
    "chat_support": []
  },
  "digital_gaps": [
    { "area": "seo", "severity": "medium", "source": "tech_audit",
      "finding": "No structured data (JSON-LD), so no rich results like ratings, prices or FAQs in Google" },
    { "area": "performance", "severity": "medium", "source": "tech_audit",
      "finding": "Homepage HTML is 795 KB (heavy; fast sites are usually under 300 KB)" }
  ],
  "recent_news": [
    { "date": "2026-06-18", "signal": "hiring", "source": "The Business Journals",
      "headline": "Columbia hires ex-Allbirds CEO to lead footwear brand",
      "why_it_matters": "Leadership changes at the executive level indicate ongoing restructuring and shifts in strategic direction." }
  ],
  "research_confidence": "high"
}
```
</details>

<details>
<summary><b>ICP score (excerpt)</b></summary>

```json
{
  "fit_score": 85,
  "verdict": "strong_fit",
  "score_breakdown": {
    "industry_fit": { "score": 40, "reasoning": "Allbirds is an established direct-to-consumer e-commerce brand selling sustainable footwear and apparel, which is an exact match for the agency's ICP." },
    "tech_gap_opportunity": { "score": 30, "reasoning": "...a heavy homepage, missing structured data, and the absence of an AI chatbot." },
    "growth_signals": { "score": 15, "reasoning": "...strategic pivots, executive changes... indicating high urgency and changing technical requirements even amidst distress." }
  },
  "pain_points": [
    {
      "title": "Bloated page weight slowing down storefront",
      "evidence": "Homepage HTML is 795 KB (heavy; fast sites are usually under 300 KB)",
      "business_impact": "Lower search engine rankings, increased bounce rates, and degraded mobile user experiences leading to lost revenue.",
      "how_we_help": "Custom web development to refactor the frontend framework, optimize asset delivery, and improve site speed."
    }
  ],
  "pitch_angle": {
    "headline": "Transform your 795 KB Shopify storefront with high-conversion AI and speed optimization",
    "lead_service": "Custom Web Development & AI Automation"
  },
  "disqualifiers": ["Recent reports indicate severe financial distress and asset sales, requiring careful qualification regarding budget availability."]
}
```
</details>

<details open>
<summary><b>Outreach campaign: cold email</b></summary>

```json
{
  "cold_email": {
    "subject": "allbirds store performance and ai",
    "body": "Hi {{first_name}},\n\nNoticing the recent shift toward AI integration after the recent business pivot, I took a look under the hood of the Allbirds digital storefront.\n\nRight now, the homepage HTML sits at 795 KB, and visitors browsing items like your Wool Runners do not have access to an instant chat assistant to answer sizing or material questions on the spot.\n\nAre you currently exploring ways to streamline storefront performance and capture those visitor questions automatically?\n\n{{sender_name}}",
    "status": "pending_approval"
  }
}
```
</details>

---

## Screenshots

| | |
|---|---|
| **Live timeline while the agent works** (Gemini called the 3 tools, now reasoning about the next step) | ![Live timeline](docs/screenshots/01-live-timeline-running.png) |
| **Expandable JSON for every step** (the news context Gemini chose, and the tool's output) | ![Trace JSON](docs/screenshots/03-trace-expanded-json.png) |
| **Lead Dossier card** (score breakdown, pain points, pitch angle, gaps, stack, news) | ![Dossier](docs/screenshots/04-dossier-card.png) |
| **Outreach tabs** (edit, live length counter, copy, approve, regenerate with feedback) | ![Outreach](docs/screenshots/05-outreach-tabs.png) |
| **Batch mode** (3 leads from a CSV, results table, export approved) | ![Batch](docs/screenshots/06-batch-mode.png) |

---

## Setup

**Prerequisites:** Node.js 22+ (developed on 24), a free [Gemini API key](https://aistudio.google.com/apikey), and a free [Supabase](https://supabase.com) project.

```bash
git clone <this-repo-url>
cd <repo-folder>
npm install
cp .env.example .env.local   # then fill in the values below
```

**`.env.local`** (see [`.env.example`](.env.example)):

| Variable | Required | Where to find it |
|---|---|---|
| `GEMINI_API_KEY` | yes | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` | no | Defaults to `gemini-2.5-flash` (`gemini-2.5-pro` also works) |
| `SUPABASE_URL` | yes | Supabase → Project Settings → Data API |
| `SUPABASE_SECRET_KEY` | yes | Supabase → Project Settings → API Keys → secret key (`sb_secret_…`; the legacy `service_role` key also works). **Server-side only.** |
| `OUTREACH_WEBHOOK_URL` | no | Any URL that accepts a JSON POST (Zapier/Make/n8n/[webhook.site](https://webhook.site)) |

**Database:** in Supabase open **SQL Editor → New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. It creates the three tables, indexes, `updated_at` triggers, enables Row Level Security (no public access) and grants the server role access. It's safe to re-run.

**Run:**

```bash
npm run dev
```

Open <http://localhost:3000>. Check the setup at <http://localhost:3000/api/health>: it should return `"ok": true`.

> **Note:** the npm scripts call `node node_modules/next/dist/bin/next …` directly instead of `next …`. This keeps them working when the project folder path contains characters like `&`, which break npm's Windows command shims. Behavior is identical on macOS, Linux and Vercel.

---

## Deploying to Vercel

1. Push the repository to GitHub.
2. In [Vercel](https://vercel.com/new), **Import** the repository. The Next.js framework is detected automatically; keep the default build settings.
3. Under **Environment Variables**, add `GEMINI_API_KEY`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (and optionally `GEMINI_MODEL` and `OUTREACH_WEBHOOK_URL`).
4. Click **Deploy**, then open `https://<your-app>.vercel.app/api/health` to verify.

The research route sets `maxDuration = 300` seconds. Streaming (SSE) works on the default Node.js runtime. The `/api/dev/*` routes are development helpers and return 404 in production.

---

## API reference

| Method & path | Purpose |
|---|---|
| `POST /api/research` | Body `{ url, icp_offer? }`. Runs the full pipeline and **streams SSE events**: `run_created`, `step_started`, `step_finished`, `run_completed`, `result` (dossier + score + drafts), or `run_failed` / `error`. |
| `PATCH /api/drafts/:id` | Save a human edit `{ subject?, body, version }` (409 if the version is stale). |
| `POST /api/drafts/:id/regenerate` | `{ feedback }`. Rewrites one message with Gemini. |
| `POST /api/drafts/:id/approve` | Approve one message. |
| `POST /api/leads/:id/approve` | Approve the whole campaign. |
| `GET /api/export?lead_ids=a,b&format=csv\|json` | Download approved campaigns (409 if any message is unapproved). |
| `POST /api/leads/:id/dispatch` | Send the approved campaign to `OUTREACH_WEBHOOK_URL` (returns `not_configured` if unset). |
| `GET /api/health` | Checks the environment variables and Supabase tables. |

---

## Project structure

```text
app/
  page.tsx                      Home: server component wrapping <AgentStudio/>
  api/research/route.ts         SSE pipeline endpoint
  api/drafts/[id]/…             save · regenerate · approve
  api/leads/[id]/…              approve all · dispatch
  api/export/route.ts           CSV / JSON export
  api/health/route.ts           setup check
  api/dev/…                     dev-only helpers (try each tool alone; 404 in production)
components/                     Agent Studio UI (client components)
  agent-studio.tsx              run queue, stream handling, selection
  run-form.tsx                  single URL / batch (paste or CSV upload) + ICP
  agent-timeline.tsx            live step timeline with expandable JSON
  dossier-card.tsx              score breakdown, pain points, pitch, gaps, stack, news
  outreach-tabs.tsx             edit · regenerate · approve · export
  batch-results.tsx             batch table
lib/
  agent/research-agent.ts       ★ the Gemini tool-calling loop + system prompt
  agent/tools.ts                ★ tool declarations (what Gemini sees) + executors
  agent/structured.ts           Zod → JSON Schema → Gemini structured output + repair
  agent/compile-dossier.ts      dossier stage
  agent/score-lead.ts           ICP rubric + scoring
  agent/write-outreach.ts       copywriter prompt + brief
  agent/regenerate-message.ts   single-message rewrite with feedback
  agent/pipeline.ts             stages + reasoning-step tracing
  agent/run-and-save-lead.ts    pipeline + Supabase persistence (trace saved per step)
  agent/gemini.ts               client, retries (429/5xx), flash-lite fallback on 503
  tools/                        the three tools + fingerprints + HTTP/SSRF helpers
  schemas/                      Zod schemas: dossier, ICP, outreach
  db/                           Supabase data access (leads, agent_runs, outreach_drafts)
  export/campaign-export.ts     CSV/JSON builders (BOM, quoting, formula-injection guard)
  webhook.ts · sse.ts · env.ts · supabase.ts
supabase/schema.sql             tables, indexes, triggers, RLS, grants
docs/                           screenshots + real sample output
```

---

## Guardrails and design decisions

- **Facts, not guesses.** Tech stack and contacts in the dossier are overwritten with the deterministic tool output after Gemini writes it. Pain points must cite evidence. The copywriter may not invent clients, numbers or the prospect's internal metrics.
- **Know when the input is bad.** Redirect pages, bot checks and near-empty JavaScript shells are flagged `audit_reliable: false`, and on-page gaps are suppressed. This prevents claims like "your site has no title tag" about a site we couldn't actually see.
- **SSRF protection.** User-supplied URLs (and redirect targets) are blocked if they resolve to localhost, private ranges or cloud-metadata addresses.
- **Quality gate in code.** Word and character limits and banned clichés are validated with Zod; failures trigger a targeted repair prompt.
- **Resilience.** Gemini calls retry on 429/5xx with backoff (2 s, 6 s, 14 s) and fall back to `gemini-2.5-flash-lite` on persistent 503 overload. Tool failures are returned to the model so it can adapt.
- **Secrets stay server-side.** No `NEXT_PUBLIC_` keys; the browser imports only types from server modules. Supabase RLS is enabled with no public policies; only the server's secret key can access the tables.
- **Safe exports.** CSV cells starting with `= + - @` are prefixed with `'` (spreadsheet formula injection). The CSV has a UTF-8 BOM for Excel.
- **Sequential batches.** Leads run one at a time to stay within Gemini free-tier rate limits.

## Known limitations

- **No authentication.** Anyone with the deployed URL can run research (using the configured Gemini quota) and edit drafts. Add auth (e.g. Supabase Auth) before real use.
- **No JavaScript rendering.** Pages are fetched as HTML. Heavily client-rendered sites yield thinner research (flagged as an unreliable audit) and tools injected at runtime (e.g. via Google Tag Manager) may be missed.
- **Keyword-based news tags.** They are a starting point; Gemini reads the full headlines when writing the dossier.
- **LLM variability.** The same lead can score a few points differently across runs as research surfaces different facts. Each run's full trace is stored so every score is explainable.
