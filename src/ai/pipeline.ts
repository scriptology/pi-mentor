import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

interface PendingRequest {
  resolve: (text: string) => void;
  reject: (err: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

let activeRequest: PendingRequest | null = null;
let requestSeq = 0;

/** Call this once in index.ts to wire up the event listener. */
export function setupMentorPipeline(pi: ExtensionAPI) {
  pi.on("turn_end", (event, _ctx) => {
    if (!activeRequest) return;

    const msg = event.message as any;

    // LLM called a tool → wait for the follow-up turn
    if (msg.stopReason === "toolUse") return;

    const text = (msg.content ?? [])
      .filter((c: any) => c.type === "text")
      .map((c: any) => c.text)
      .join("\n");

    const req = activeRequest;
    activeRequest = null;
    clearTimeout(req.timeout);
    req.resolve(text);
  });
}

/** Send a hidden prompt to the active model and return the text response. */
export async function runMentorPrompt(
  pi: ExtensionAPI,
  _ctx: ExtensionContext,
  prompt: string,
  options: { timeoutMs?: number } = {}
): Promise<string> {
  const id = `mentor-${++requestSeq}-${Date.now()}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      activeRequest = null;
      reject(new Error(`Mentor prompt ${id} timed out after ${options.timeoutMs ?? 60000}ms`));
    }, options.timeoutMs ?? 60000);

    activeRequest = { resolve, reject, timeout };

    pi.sendMessage(
      {
        customType: "mentor-prompt",
        content: prompt,
        display: false,
        details: { requestId: id },
      },
      { triggerTurn: true }
    );
  });
}

/** Convenience wrapper that parses JSON from the model response. */
export async function runMentorPromptJson<T>(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  prompt: string,
  options: { timeoutMs?: number; retries?: number } = {}
): Promise<T> {
  const retries = options.retries ?? 1;
  let lastErr: Error | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const text = await runMentorPrompt(pi, ctx, prompt, options);
      if (!text || text.trim().length === 0) {
        throw new Error("Model returned empty response");
      }
      const cleaned = text.replace(/^```json\s*|\s*```$/g, "").trim();
      return JSON.parse(cleaned) as T;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr ?? new Error("Failed to get JSON from model");
}
