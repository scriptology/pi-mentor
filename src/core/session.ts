import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { MentorSession, Exercise, UserProfile, AnalysisResult, CEFRLevel } from "../types";
import { readProfile, updateCefrLevel } from "../state/profile";
import { readProgress, getCurrentTopic, updateTopicScore, clearAdaptiveAlert, calculateWeightedScore, scoreToCEFR } from "../state/progress";
import { appendHistory } from "../state/history";
import { runMentorPromptJson } from "../ai/pipeline";
import { buildExercisePrompt, buildAnalysisPrompt } from "../ai/prompts";

// In-memory session state
let activeSession: MentorSession | null = null;
let pendingSession: MentorSession | null = null;

export function getSession(): MentorSession | null {
  return activeSession;
}

export function getPendingSession(): MentorSession | null {
  return pendingSession;
}

export function clearPendingSession(): void {
  pendingSession = null;
}

export function isSessionActive(): boolean {
  return activeSession !== null && activeSession.active;
}

export function endSession(): void {
  activeSession = null;
}

export function recordAnswer(answer: string): void {
  if (!activeSession) return;
  activeSession.answers.push(answer);
  activeSession.currentIndex++;
}

export async function advanceSession(ctx: ExtensionContext): Promise<void> {
  if (!activeSession) return;

  if (activeSession.currentIndex >= activeSession.exercises.length) {
    // Batch complete — save for analysis, show compact summary
    pendingSession = activeSession;
    activeSession = null;
    ctx.ui.setWidget("mentor", [
      `Done: ${pendingSession.topic}`,
      `${pendingSession.answers.length}/${pendingSession.exercises.length} answered`,
      "",
      "/mentor-next to continue",
    ]);
    return;
  }

  const ex = activeSession.exercises[activeSession.currentIndex];
  ctx.ui.setWidget("mentor", [
    `${activeSession.topic}  ${activeSession.currentIndex + 1}/${activeSession.exercises.length}`,
    `Translate: ${ex.source}`,
  ]);
}

export async function startLearningSession(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  requestedTopic?: string
): Promise<boolean> {
  const profile = readProfile(ctx.cwd);
  if (!profile) {
    ctx.ui.notify("No profile. Run /mentor first.", "error");
    return false;
  }

  const progress = readProgress(ctx.cwd);

  if (progress.adaptiveAlerts.length > 0 && !requestedTopic) {
    const alert = progress.adaptiveAlerts[0];
    const review = await ctx.ui.confirm(
      "Review needed",
      `"${alert.topic}": ${alert.reason}. Review now?`
    );
    if (review) {
      return await startTopicSession(pi, ctx, profile, alert.topic, "review");
    }
  }

  const topic = requestedTopic
    ? progress.topics.find((t) => t.name.toLowerCase() === requestedTopic.toLowerCase())
    : getCurrentTopic(progress);

  if (!topic) {
    const defaultTopic = getDefaultTopicForLevel(profile.cefrLevel);
    return await startTopicSession(pi, ctx, profile, defaultTopic, "learning");
  }

  return await startTopicSession(pi, ctx, profile, topic.name, "learning");
}

async function startTopicSession(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  profile: UserProfile,
  topicName: string,
  mode: "learning" | "review"
): Promise<boolean> {
  ctx.ui.setWidget("mentor", ["Generating..."]);

  try {
    const exercises = await generateExercises(pi, ctx, topicName, profile);

    if (exercises.length === 0) {
      ctx.ui.setWidget("mentor", ["No exercises. Try /mentor-next again."]);
      return false;
    }

    activeSession = {
      active: true,
      topic: topicName,
      mode,
      exercises,
      answers: [],
      currentIndex: 0,
    };

    await advanceSession(ctx);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    ctx.ui.setWidget("mentor", [
      "Error generating exercises",
      msg.slice(0, 80),
      "",
      "/mentor-next to retry",
    ]);
    return false;
  }
}

async function generateExercises(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  topic: string,
  profile: UserProfile
): Promise<Exercise[]> {
  const prompt = buildExercisePrompt(
    profile.nativeLanguage,
    profile.targetLanguage,
    topic,
    profile.cefrLevel,
    profile.preferences.sentencesPerBatch
  );

  const response = await runMentorPromptJson<{ source: string; hint?: string; expectedPatterns: string[] }[]>(
    pi,
    ctx,
    prompt,
    { timeoutMs: 30000 }
  );

  if (!Array.isArray(response)) {
    throw new Error("Non-array response");
  }

  return response.map((r) => ({
    source: r.source,
    hint: r.hint,
    expectedPatterns: r.expectedPatterns ?? [topic],
  }));
}

export function buildDetailedReport(
  analysis: AnalysisResult,
  session: MentorSession,
  newCefr?: string
): string[] {
  const errors = analysis.sentences.flatMap((s) => s.errors);
  const byType = { critical: 0, major: 0, minor: 0 };
  for (const e of errors) byType[e.type]++;

  const lines: string[] = [
    `${session.topic}: ${analysis.overall.targetScoreDelta > 0 ? "+" : ""}${analysis.overall.targetScoreDelta} | Errors: C=${byType.critical} M=${byType.major} m=${byType.minor}`,
    "",
  ];

  for (let i = 0; i < session.exercises.length; i++) {
    const ex = session.exercises[i];
    const ans = session.answers[i] ?? "(no answer)";
    const sent = analysis.sentences[i];

    const mark = sent.targetCorrect ? "ok " : "x  ";
    lines.push(`${mark}${i + 1}. ${ex.source}`);
    lines.push(`    → ${ans}`);
    for (const err of sent.errors) {
      lines.push(`    ! ${err.topic}: ${err.explanation}`);
    }
  }

  lines.push("");
  if (Object.keys(analysis.topicsAffected).length > 1) {
    const side = Object.entries(analysis.topicsAffected)
      .filter(([t]) => t !== session.topic)
      .map(([t, d]) => `${t}:${d > 0 ? "+" : ""}${d}`)
      .join(" ");
    if (side) lines.push(`Side: ${side}`);
  }

  if (newCefr) {
    lines.push(`Level: ${newCefr}`);
  }

  lines.push("", "/mentor-next to continue");
  return lines;
}

function getDefaultTopicForLevel(level: string): string {
  const map: Record<string, string> = {
    A1: "Present Simple",
    A2: "Past Simple",
    B1: "Present Perfect",
    B2: "Conditionals (2nd/3rd)",
    C1: "Subjunctive Mood",
    C2: "Subtle Modality",
  };
  return map[level] || "Present Simple";
}

export async function analyzeBatch(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  session: MentorSession
): Promise<{ analysis: AnalysisResult; cefrChanged: boolean; newCEFR?: string } | null> {
  const profile = readProfile(ctx.cwd);
  if (!profile) return null;

  const pairs = session.exercises.map((ex, i) => ({
    source: ex.source,
    userTranslation: session.answers[i] ?? "",
  }));

  const prompt = buildAnalysisPrompt(
    profile.nativeLanguage,
    profile.targetLanguage,
    session.topic,
    profile.cefrLevel,
    pairs
  );

  const analysis = await runMentorPromptJson<AnalysisResult>(pi, ctx, prompt, { timeoutMs: 30000 });

  // Apply score updates
  for (const [topic, delta] of Object.entries(analysis.topicsAffected)) {
    updateTopicScore(ctx.cwd, topic, delta, `${session.mode} session on ${session.topic}`);
  }

  updateTopicScore(ctx.cwd, session.topic, analysis.overall.targetScoreDelta, `Completed ${session.mode} batch`);

  if (session.mode === "review") {
    clearAdaptiveAlert(ctx.cwd, session.topic);
  }

  // Recalculate CEFR only if enough topics
  const updatedProgress = readProgress(ctx.cwd);
  const weightedScore = calculateWeightedScore(updatedProgress);
  let cefrChanged = false;
  let newCEFR: CEFRLevel | undefined;

  if (weightedScore > 0) {
    newCEFR = scoreToCEFR(weightedScore);
    cefrChanged = newCEFR !== profile.cefrLevel;
    if (cefrChanged) {
      updateCefrLevel(ctx.cwd, newCEFR);
    }
  }

  appendHistory(ctx.cwd, {
    date: new Date().toISOString(),
    topic: session.topic,
    mode: session.mode,
    exercises: session.exercises,
    answers: session.answers,
    analysis,
    newCefr: cefrChanged ? newCEFR : undefined,
  });

  return { analysis, cefrChanged, newCEFR: cefrChanged ? newCEFR : undefined };
}
