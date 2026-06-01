import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { profileExists, readProfile, deleteProfile } from "./state/profile";
import {
  readProgress,
  getWeakTopics,
  applyDecay,
  getTopicsForReview,
  calculateWeightedScore,
} from "./state/progress";
import { readHistory, getLastHistoryEntry, clearHistory } from "./state/history";
import { runOnboarding } from "./core/onboarding";
import {
  isSessionActive,
  recordAnswer,
  advanceSession,
  startLearningSession,
  endSession,
  analyzeBatch,
  buildDetailedReport,
  getSession,
} from "./core/session";
import { setupMentorPipeline } from "./ai/pipeline";
import { buildExercisePrompt, buildAnalysisPrompt } from "./ai/prompts";
import type { MentorSession } from "./types";

export default function (pi: ExtensionAPI) {
  let onboardingSession: MentorSession | null = null;

  setupMentorPipeline(pi);

  // ── Event: session_start ──
  pi.on("session_start", async (_event, ctx) => {
    if (!profileExists(ctx.cwd)) {
      ctx.ui.setWidget("mentor", [
        "Grammar Mentor",
        "No profile. Type /mentor to start.",
      ]);
      return;
    }

    const profile = readProfile(ctx.cwd);
    if (!profile) {
      ctx.ui.setWidget("mentor", [
        "Grammar Mentor",
        "profile.md corrupted. Run /mentor to fix.",
      ]);
      return;
    }

    applyDecay(ctx.cwd);

    const model = ctx.model;
    if (model) {
      ctx.ui.setWidget("mentor", [
        `Mentor: ${profile.targetLanguage} (${profile.cefrLevel})`,
        `Model: ${model.provider}/${model.id}`,
        "",
        "/mentor-next to start",
      ]);
    } else {
      ctx.ui.setWidget("mentor", [
        `Mentor: ${profile.targetLanguage} (${profile.cefrLevel})`,
        "No model selected — use /model",
        "",
        "/mentor-next to start",
      ]);
    }
  });

  // ── Event: input interception ──
  pi.on("input", async (event, ctx) => {
    if (!isSessionActive()) return { action: "continue" };

    const text = event.text.trim();

    if (text === "/mentor-stop") {
      endSession();
      ctx.ui.setWidget("mentor", ["Stopped. /mentor-next to resume."]);
      return { action: "handled" };
    }

    if (text.length < 3 && text.length > 0) {
      const ok = await ctx.ui.confirm("Short answer", "Submit anyway?");
      if (!ok) return { action: "handled" };
    }

    recordAnswer(text);

    const session = getSession();
    if (session && session.currentIndex >= session.exercises.length) {
      ctx.ui.setWidget("mentor", ["Analyzing..."]);
      try {
        const result = await analyzeBatch(pi, ctx, session);
        endSession();
        if (result) {
          ctx.ui.setWidget("mentor", buildDetailedReport(result.analysis, session, result.newCEFR));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        ctx.ui.setWidget("mentor", [
          "Analysis failed",
          msg.slice(0, 80),
          "",
          "/mentor-next to retry",
        ]);
        endSession();
      }
      return { action: "handled" };
    }

    await advanceSession(ctx);
    return { action: "handled" };
  });

  // ── Command: /mentor ──
  pi.registerCommand("mentor", {
    description: "Onboarding or main menu",
    handler: async (_args, ctx) => {
      if (!profileExists(ctx.cwd)) {
        onboardingSession = {
          active: false,
          topic: "onboarding",
          mode: "assessment",
          exercises: [],
          answers: [],
          currentIndex: 0,
        };
        const profile = await runOnboarding(pi, ctx, onboardingSession);
        onboardingSession = null;
        if (profile) {
          ctx.ui.setWidget("mentor", [
            "Profile created",
            `${profile.targetLanguage} | ${profile.cefrLevel}`,
            "",
            "/mentor-next to start",
          ]);
        }
        return;
      }

      const profile = readProfile(ctx.cwd);
      if (!profile) {
        const fix = await ctx.ui.confirm("Corrupted profile", "Reset and start over?");
        if (fix) {
          deleteProfile(ctx.cwd);
          ctx.ui.setWidget("mentor", ["Reset. Run /mentor to onboard."]);
        }
        return;
      }

      applyDecay(ctx.cwd);

      const progress = readProgress(ctx.cwd);
      const weak = getWeakTopics(progress, 5);
      const reviewQueue = getTopicsForReview(progress);
      const weightedScore = calculateWeightedScore(progress);

      const lines: string[] = [
        `Mentor: ${profile.targetLanguage}`,
      ];

      if (weightedScore > 0) {
        lines.push(`Score: ${weightedScore}/100 | Level: ${profile.cefrLevel}`);
      } else {
        lines.push(`Level: ${profile.cefrLevel}`);
      }
      lines.push("");

      if (progress.adaptiveAlerts.length > 0) {
        lines.push(`Alerts: ${progress.adaptiveAlerts.length}`);
        for (const a of progress.adaptiveAlerts.slice(0, 2)) {
          lines.push(`  ${a.topic}: ${a.reason}`);
        }
        lines.push("");
      }

      if (reviewQueue.length > 0) {
        lines.push(`Review: ${reviewQueue.length} topics`);
        for (const t of reviewQueue.slice(0, 2)) {
          lines.push(`  ${t.name}: ${t.score}/100`);
        }
        lines.push("");
      }

      if (weak.length > 0) {
        lines.push("Weak:");
        for (const t of weak.slice(0, 3)) {
          lines.push(`  ${t.name}: ${t.score}/100`);
        }
        lines.push("");
      }

      lines.push("Commands: /next /weak /review /profile /reset");
      ctx.ui.setWidget("mentor", lines);
    },
  });

  // ── Command: /mentor-next ──
  pi.registerCommand("mentor-next", {
    description: "Start next batch",
    handler: async (_args, ctx) => {
      if (isSessionActive()) {
        ctx.ui.setWidget("mentor", ["Active session. Answer the exercise or /mentor-stop."]);
        return;
      }
      await startLearningSession(pi, ctx);
    },
  });

  // ── Command: /mentor-weak ──
  pi.registerCommand("mentor-weak", {
    description: "Review weakest topics",
    handler: async (_args, ctx) => {
      if (isSessionActive()) {
        ctx.ui.setWidget("mentor", ["Stop session first: /mentor-stop"]);
        return;
      }
      const progress = readProgress(ctx.cwd);
      const weak = getWeakTopics(progress, 5);
      if (weak.length === 0) {
        ctx.ui.setWidget("mentor", ["No weak topics."]);
        return;
      }
      const choice = await ctx.ui.select(
        "Review topic:",
        weak.map((t) => `${t.name} (${t.score}/100)`)
      );
      if (!choice) return;
      const topicName = choice.replace(/\s+\(\d+\/100\)$/, "");
      await startLearningSession(pi, ctx, topicName);
    },
  });

  // ── Command: /mentor-review ──
  pi.registerCommand("mentor-review", {
    description: "Review flagged topics",
    handler: async (_args, ctx) => {
      if (isSessionActive()) {
        ctx.ui.setWidget("mentor", ["Stop session first: /mentor-stop"]);
        return;
      }
      applyDecay(ctx.cwd);
      const progress = readProgress(ctx.cwd);
      const reviewQueue = getTopicsForReview(progress);
      if (reviewQueue.length === 0) {
        ctx.ui.setWidget("mentor", ["Nothing to review."]);
        return;
      }
      const choice = await ctx.ui.select(
        "Review topic:",
        reviewQueue.map((t) => `${t.name} (${t.score}/100)`)
      );
      if (!choice) return;
      const topicName = choice.replace(/\s+\(.+\)$/, "");
      await startLearningSession(pi, ctx, topicName);
    },
  });

  // ── Command: /mentor-report ──
  pi.registerCommand("mentor-report", {
    description: "Show last session report",
    handler: async (_args, ctx) => {
      const entry = getLastHistoryEntry(ctx.cwd);
      if (!entry) {
        ctx.ui.setWidget("mentor", ["No history yet."]);
        return;
      }

      const lines: string[] = [
        `${entry.topic} (${entry.mode})`,
        `${entry.date.split("T")[0]}`,
        "",
      ];

      for (let i = 0; i < entry.exercises.length; i++) {
        const ex = entry.exercises[i];
        const ans = entry.answers[i] ?? "(no answer)";
        const sent = entry.analysis.sentences[i];
        const mark = sent?.targetCorrect ? "ok" : "x";
        lines.push(`${mark} ${i + 1}. ${ex.source}`);
        lines.push(`   → ${ans}`);
      }

      lines.push("");
      lines.push(`Target: ${entry.analysis.overall.targetScoreDelta > 0 ? "+" : ""}${entry.analysis.overall.targetScoreDelta}`);
      if (entry.newCefr) lines.push(`Level: ${entry.newCefr}`);

      ctx.ui.setWidget("mentor", lines);
    },
  });

  // ── Command: /mentor-profile ──
  pi.registerCommand("mentor-profile", {
    description: "View profile and progress",
    handler: async (_args, ctx) => {
      const profile = readProfile(ctx.cwd);
      if (!profile) {
        ctx.ui.setWidget("mentor", ["No profile. Run /mentor."]);
        return;
      }
      const progress = readProgress(ctx.cwd);
      const weightedScore = calculateWeightedScore(progress);
      const historyCount = readHistory(ctx.cwd).length;

      const lines = [
        `${profile.targetLanguage} | ${profile.cefrLevel}`,
        `Score: ${weightedScore > 0 ? weightedScore + "/100" : "—"}`,
        `Sessions: ${historyCount}`,
        "",
        "Topics:",
      ];

      for (const t of progress.topics.sort((a, b) => b.score - a.score).slice(0, 8)) {
        lines.push(`  ${t.name}: ${t.score}/100 (${t.status})`);
      }

      if (progress.adaptiveAlerts.length > 0) {
        lines.push("", `Alerts: ${progress.adaptiveAlerts.length}`);
      }

      ctx.ui.setWidget("mentor", lines);
    },
  });

  // ── Command: /mentor-model ──
  pi.registerCommand("mentor-model", {
    description: "Show active model",
    handler: async (_args, ctx) => {
      const model = ctx.model;
      if (!model) {
        ctx.ui.setWidget("mentor", ["No model. Use /model."]);
        return;
      }
      ctx.ui.setWidget("mentor", [
        `${model.provider}/${model.id}`,
        `${model.contextWindow}t context`,
      ]);
    },
  });

  // ── Command: /mentor-reset ──
  pi.registerCommand("mentor-reset", {
    description: "Reset all data",
    handler: async (_args, ctx) => {
      const ok = await ctx.ui.confirm("Reset", "Delete profile, progress, history?");
      if (!ok) {
        ctx.ui.setWidget("mentor", ["Reset cancelled."]);
        return;
      }
      deleteProfile(ctx.cwd);
      try {
        const fs = await import("node:fs");
        const path = await import("node:path");
        const progressPath = path.join(ctx.cwd, "progress.md");
        if (fs.existsSync(progressPath)) fs.unlinkSync(progressPath);
        clearHistory(ctx.cwd);
      } catch {
        // ignore
      }
      endSession();
      ctx.ui.setWidget("mentor", ["All data reset. Run /mentor."]);
    },
  });

  // ── Tool: generate_exercises ──
  pi.registerTool({
    name: "mentor_generate_exercises",
    label: "Generate Grammar Exercises",
    description: "Generate a batch of translation exercises for a grammar topic via LLM",
    parameters: Type.Object({
      topic: Type.String({ description: "Grammar topic name" }),
      count: Type.Optional(Type.Number({ description: "Number of sentences" })),
      nativeLanguage: Type.String({ description: "User's native language" }),
      targetLanguage: Type.String({ description: "Language being learned" }),
      cefrLevel: Type.String({ description: "Current CEFR level" }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const profile = readProfile(ctx.cwd);
      if (!profile) {
        return {
          content: [{ type: "text", text: "Error: no profile found" }],
          isError: true,
          details: {},
        };
      }
      const prompt = buildExercisePrompt(
        params.nativeLanguage || profile.nativeLanguage,
        params.targetLanguage || profile.targetLanguage,
        params.topic,
        params.cefrLevel || profile.cefrLevel,
        params.count || profile.preferences.sentencesPerBatch
      );
      return {
        content: [{ type: "text", text: "Use /mentor-next to generate exercises interactively." }],
        details: { prompt },
      };
    },
  });

  // ── Tool: analyze_translation ──
  pi.registerTool({
    name: "mentor_analyze_translation",
    label: "Analyze Translation",
    description: "Analyze user's translations and return grammar error breakdown via LLM",
    parameters: Type.Object({
      topic: Type.String({ description: "Target grammar topic" }),
      pairs: Type.Array(
        Type.Object({
          source: Type.String(),
          userTranslation: Type.String(),
        })
      ),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const profile = readProfile(ctx.cwd);
      if (!profile) {
        return {
          content: [{ type: "text", text: "Error: no profile found" }],
          isError: true,
          details: {},
        };
      }
      const prompt = buildAnalysisPrompt(
        profile.nativeLanguage,
        profile.targetLanguage,
        params.topic,
        profile.cefrLevel,
        params.pairs
      );
      return {
        content: [{ type: "text", text: "Use /mentor-next after answering exercises to analyze." }],
        details: { prompt },
      };
    },
  });

  // ── Tool: get_progress ──
  pi.registerTool({
    name: "mentor_get_progress",
    label: "Get Mentor Progress",
    description: "Read the user's grammar progress data",
    parameters: Type.Object({}),
    async execute() {
      return {
        content: [{ type: "text", text: "Use read tool on progress.md" }],
        details: {},
      };
    },
  });
}
