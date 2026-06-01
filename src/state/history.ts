import * as fs from "node:fs";
import * as path from "node:path";
import type { SessionHistoryEntry } from "../types";

const HISTORY_FILE = "session-history.md";
const MAX_ENTRIES = 20;

function historyPath(cwd: string): string {
  return path.join(cwd, HISTORY_FILE);
}

export function historyExists(cwd: string): boolean {
  return fs.existsSync(historyPath(cwd));
}

export function readHistory(cwd: string): SessionHistoryEntry[] {
  try {
    const content = fs.readFileSync(historyPath(cwd), "utf-8");
    const entries: SessionHistoryEntry[] = [];
    const blocks = content.split(/\n(?=## Session )/);
    for (const block of blocks) {
      const match = block.match(/## Session (\d{4}-\d{2}-\d{2})/);
      if (!match) continue;
      const jsonMatch = block.match(/```json\n([\s\S]*?)\n```/);
      if (!jsonMatch) continue;
      try {
        const entry = JSON.parse(jsonMatch[1]) as SessionHistoryEntry;
        entries.push(entry);
      } catch {
        // skip malformed
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function appendHistory(cwd: string, entry: SessionHistoryEntry): void {
  const entries = readHistory(cwd);
  entries.unshift(entry);
  const trimmed = entries.slice(0, MAX_ENTRIES);

  let out = "# Session History\n\n";
  for (const e of trimmed) {
    out += `## Session ${e.date}\n\n`;
    out += `- **Topic:** ${e.topic}\n`;
    out += `- **Mode:** ${e.mode}\n`;
    out += `- **Sentences:** ${e.exercises.length}\n`;
    out += `- **Target delta:** ${e.analysis.overall.targetScoreDelta > 0 ? "+" : ""}${e.analysis.overall.targetScoreDelta}\n`;
    if (e.newCefr) out += `- **New CEFR:** ${e.newCefr}\n`;
    out += `\n\`\`\`json\n${JSON.stringify(e, null, 2)}\n\`\`\`\n\n`;
  }

  fs.writeFileSync(historyPath(cwd), out, "utf-8");
}

export function clearHistory(cwd: string): void {
  if (fs.existsSync(historyPath(cwd))) {
    fs.unlinkSync(historyPath(cwd));
  }
}

export function getLastHistoryEntry(cwd: string): SessionHistoryEntry | null {
  const entries = readHistory(cwd);
  return entries[0] ?? null;
}
