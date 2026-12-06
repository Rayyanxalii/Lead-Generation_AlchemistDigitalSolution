import { FunctionCallingConfigMode, type Content, type FunctionCall, type Part } from "@google/genai";
import { getGeminiModel } from "../env";
import { generateWithRetry } from "./gemini";
import { createRunContext, executeTool, TOOL_DECLARATIONS, type RunContext } from "./tools";

// The research agent loop.
// Gemini gets the three tools and decides which to call, in what order, with which arguments.
// We run each requested tool, send the result back, and repeat until Gemini answers in plain
// text (its research notes) instead of asking for more tools.

const MAX_TURNS = 8; // safety limit so a confused model can't loop forever

const RESEARCH_SYSTEM_PROMPT = `You are an autonomous B2B sales research agent.
Your job: research one company thoroughly enough that a salesperson could write a highly personalized pitch.

You have three tools:
- fetch_company_website: read the site (offer, value proposition, contacts, socials).
- detect_tech_and_signals: tech stack, SEO/performance facts and concrete gaps.
- search_recent_company_news: recent launches, funding, hiring, expansion, risks.

How to work:
1. Start by reading the website. Use what you learn (the real brand name and what they sell) to plan the next calls.
2. Run the tech audit on the same site.
3. Search news with the real brand name and a short "context" (2-4 words about what they do) so other companies with the same name are excluded.
   If the articles are clearly about a different company, you may search once more with a different context. At most 2 news searches.
4. If a tool fails, adapt (e.g. still search news if the site blocked us) instead of giving up.
5. Do not call the same tool with the same arguments twice.

When you have enough, stop calling tools and reply with concise research notes:
company name, what they sell and to whom, value proposition, tech stack, the most important gaps (with the exact numbers),
relevant news (with dates), and contact/social links.
Use only facts from tool results. Never invent facts. Ignore news about other companies with similar names.`;

export interface TraceStep {
  step: number;
  kind: "tool" | "reasoning"; // tool = one of the 3 research tools; reasoning = a Gemini-only step (dossier, scoring, copy)
  tool: string;
  input: Record<string, unknown>;
  status: "running" | "success" | "error";
  output?: Record<string, unknown>;
  error?: string;
  latency_ms?: number;
  started_at: string;
}

/** Live progress events, so the UI timeline can update while the agent works. */
export type AgentEvent =
  | { type: "step_started"; step: TraceStep }
  | { type: "step_finished"; step: TraceStep }
  | { type: "agent_message"; text: string };

export interface ResearchResult {
  notes: string; // Gemini's final research notes
  trace: TraceStep[];
  history: Content[]; // the full conversation, reused when writing the structured dossier
  turns: number;
  total_tokens: number;
}

export async function runResearchAgent(
  url: string,
  onEvent: (event: AgentEvent) => void = () => {}
): Promise<ResearchResult> {
  const model = getGeminiModel();
  const ctx = createRunContext();
  const trace: TraceStep[] = [];
  const history: Content[] = [
    { role: "user", parts: [{ text: `Research this company: ${url}` }] },
  ];
  let totalTokens = 0;

  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const response = await generateWithRetry({
      model,
      contents: history,
      config: {
        systemInstruction: RESEARCH_SYSTEM_PROMPT,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        temperature: 0.2, // low: we want careful, repeatable research, not creativity
      },
    });
    totalTokens += response.usageMetadata?.totalTokenCount ?? 0;

    const modelContent = response.candidates?.[0]?.content;
    if (!modelContent?.parts?.length) {
      const reason = response.candidates?.[0]?.finishReason ?? response.promptFeedback?.blockReason ?? "unknown";
      throw new Error(`Gemini returned an empty response (reason: ${reason}).`);
    }
    // Keep the model's message exactly as returned: it can carry hidden "thought signatures"
    // that Gemini needs to see again on the next turn.
    history.push(modelContent);

    const calls = response.functionCalls ?? [];
    const text = modelContent.parts.map((p) => p.text ?? "").join("").trim();

    if (calls.length === 0) {
      // No tool requested: Gemini has decided it knows enough. These are the research notes.
      return { notes: text, trace, history, turns: turn, total_tokens: totalTokens };
    }
    if (text) onEvent({ type: "agent_message", text });

    // Gemini may ask for several tools at once (e.g. website + news); run them in parallel.
    const responseParts = await Promise.all(calls.map((call) => runToolCall(call, ctx, trace, onEvent)));
    history.push({ role: "user", parts: responseParts });
  }

  // Turn limit reached: force a final answer by turning tools off.
  const final = await generateWithRetry({
    model,
    contents: [...history, { role: "user", parts: [{ text: "Stop researching and write your research notes now." }] }],
    config: {
      systemInstruction: RESEARCH_SYSTEM_PROMPT,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } },
      temperature: 0.2,
    },
  });
  totalTokens += final.usageMetadata?.totalTokenCount ?? 0;
  if (final.candidates?.[0]?.content) history.push(final.candidates[0].content);
  return { notes: final.text?.trim() ?? "", trace, history, turns: MAX_TURNS + 1, total_tokens: totalTokens };
}

/** Runs one tool call, records it in the trace, and builds the functionResponse part for Gemini. */
async function runToolCall(
  call: FunctionCall,
  ctx: RunContext,
  trace: TraceStep[],
  onEvent: (event: AgentEvent) => void
): Promise<Part> {
  const name = call.name ?? "unknown";
  const step: TraceStep = {
    step: trace.length + 1,
    kind: "tool",
    tool: name,
    input: call.args ?? {},
    status: "running",
    started_at: new Date().toISOString(),
  };
  trace.push(step);
  onEvent({ type: "step_started", step: { ...step } });

  const startedAt = Date.now();
  let response: Record<string, unknown>;
  try {
    const output = await executeTool(name, call.args ?? {}, ctx);
    step.status = "success";
    step.output = output.forTrace;
    response = { output: output.forModel };
  } catch (err) {
    // Don't crash the run: tell Gemini what went wrong so it can adapt.
    const message = err instanceof Error ? err.message : String(err);
    step.status = "error";
    step.error = message;
    response = { error: message };
  }
  step.latency_ms = Date.now() - startedAt;
  onEvent({ type: "step_finished", step: { ...step } });

  // The id links this result to the exact call Gemini made (matters when it made several at once).
  return { functionResponse: { id: call.id, name, response } };
}
