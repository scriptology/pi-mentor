import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { UserProfile, CEFRLevel, MentorSession } from "../types";
import { writeProfile, profileExists } from "../state/profile";
import { ensureProgress, writeProgress } from "../state/progress";
import { runMentorPromptJson } from "../ai/pipeline";
import { buildDiagnosticPrompt, buildAssessmentPrompt } from "../ai/prompts";

const LANGUAGES = [
  "English",
  "Russian",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Portuguese",
  "Chinese",
  "Japanese",
  "Korean",
  "Arabic",
  "Hindi",
];

const CEFR_LEVELS: CEFRLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];

export async function runOnboarding(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  _session: MentorSession
): Promise<UserProfile | null> {
  if (profileExists(ctx.cwd)) {
    const overwrite = await ctx.ui.confirm(
      "Grammar Mentor",
      "Profile already exists. Reset and redo onboarding?"
    );
    if (!overwrite) {
      ctx.ui.notify("Onboarding cancelled.", "info");
      return null;
    }
  }

  ctx.ui.notify("Welcome to Grammar Mentor! Let's set up your profile.", "info");

  const nativeLanguage = await ctx.ui.select("Select your native language:", LANGUAGES);
  if (!nativeLanguage) {
    ctx.ui.notify("Onboarding cancelled.", "info");
    return null;
  }

  const targetCandidates = LANGUAGES.filter((l) => l !== nativeLanguage);
  const targetLanguage = await ctx.ui.select("Select the language you want to learn:", targetCandidates);
  if (!targetLanguage) {
    ctx.ui.notify("Onboarding cancelled.", "info");
    return null;
  }

  const cefrLevel = await ctx.ui.select(
    "Select your estimated level (or we'll assess it):",
    [...CEFR_LEVELS, "Assess me"]
  );

  let finalLevel: CEFRLevel = "A1";
  let assessed = false;

  if (cefrLevel === "Assess me") {
    ctx.ui.notify("Generating assessment sentences via AI...", "info");
    const assessmentResult = await runQuickAssessment(pi, ctx, nativeLanguage, targetLanguage);
    if (assessmentResult === null) {
      ctx.ui.notify("Assessment failed. You can restart onboarding and pick a level manually.", "error");
      return null;
    }
    finalLevel = assessmentResult;
    assessed = true;
  } else if (cefrLevel) {
    finalLevel = cefrLevel as CEFRLevel;
  } else {
    ctx.ui.notify("Onboarding cancelled.", "info");
    return null;
  }

  const profile: UserProfile = {
    nativeLanguage,
    targetLanguage,
    cefrLevel: finalLevel,
    assessmentDate: new Date().toISOString().split("T")[0],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    preferences: {
      sentencesPerBatch: 5,
      difficultyCurve: "adaptive",
    },
  };

  writeProfile(ctx.cwd, profile);
  ensureProgress(ctx.cwd);

  ctx.ui.notify(
    `Profile created! Native: ${nativeLanguage}, Target: ${targetLanguage}, Level: ${finalLevel}${assessed ? " (assessed)" : ""}`,
    "info"
  );

  ctx.ui.setWidget("mentor", [
    "🎓 Profile created!",
    `Target: ${targetLanguage} | Level: ${finalLevel}`,
    "",
    "Next steps:",
    "  /mentor-next  — start your first exercise batch",
    "  /mentor-profile — view your profile",
    "  /mentor       — show this menu",
  ]);

  return profile;
}

async function runQuickAssessment(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  native: string,
  target: string
): Promise<CEFRLevel | null> {
  let sentences: string[] = [];
  try {
    const diagPrompt = buildDiagnosticPrompt(native, target);
    const diagResult = await runMentorPromptJson<{ source: string }[]>(pi, ctx, diagPrompt, { timeoutMs: 30000 });
    sentences = diagResult.map((r) => r.source).filter((s) => s && s.trim().length > 0);
    if (sentences.length < 3) {
      throw new Error(`Model returned only ${sentences.length} sentences`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    ctx.ui.notify(`Failed to generate assessment sentences: ${msg}`, "error");
    return null;
  }

  const answers: string[] = [];

  for (let i = 0; i < sentences.length; i++) {
    const answer = await ctx.ui.input(`Assessment ${i + 1}/${sentences.length}`, sentences[i]);
    if (answer === null || answer === undefined) {
      ctx.ui.notify("Assessment cancelled.", "warning");
      return null;
    }
    answers.push(answer);
  }

  ctx.ui.notify("Analyzing your translations with AI...", "info");

  try {
    const pairs = sentences.map((source, i) => ({ source, userTranslation: answers[i] }));
    const prompt = buildAssessmentPrompt(native, target, pairs);

    const result = await runMentorPromptJson<{
      cefrLevel: CEFRLevel;
      score: number;
      detectedTopics: { name: string; score: number; strength: string }[];
      summary: string;
    }>(pi, ctx, prompt, { timeoutMs: 30000 });

    const progress = ensureProgress(ctx.cwd);
    for (const topic of result.detectedTopics) {
      const existing = progress.topics.find((t) => t.name.toLowerCase() === topic.name.toLowerCase());
      if (!existing) {
        progress.topics.push({
          name: topic.name,
          score: Math.max(0, Math.min(100, topic.score)),
          status: topic.score <= 30 ? "introduced" : topic.score <= 50 ? "learning" : topic.score <= 70 ? "practicing" : topic.score <= 85 ? "learned" : "mastered",
          lastPracticed: null,
          recentErrors: 0,
          history: [],
        });
      }
    }
    writeProgress(ctx.cwd, progress);

    ctx.ui.notify(`Assessment: ${result.summary}`, "info");
    ctx.ui.notify(`Estimated level: ${result.cefrLevel} (score: ${result.score}/100)`, "info");
    return result.cefrLevel;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    ctx.ui.notify(`Analysis failed: ${msg}.`, "error");
    return null;
  }
}
