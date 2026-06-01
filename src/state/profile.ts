import * as fs from "node:fs";
import * as path from "node:path";
import type { UserProfile, CEFRLevel } from "../types";

const PROFILE_FILE = "profile.md";

function profilePath(cwd: string): string {
  return path.join(cwd, PROFILE_FILE);
}

function parseProfile(content: string): UserProfile {
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!frontmatterMatch) {
    throw new Error("Invalid profile.md format: missing frontmatter");
  }

  const fm = frontmatterMatch[1];
  const body = frontmatterMatch[2];

  const getField = (key: string): string | undefined => {
    const match = fm.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
    return match?.[1].trim();
  };

  const getPrefField = (key: string): string | undefined => {
    const match = body.match(new RegExp(`- \\*\\*${key}:\\*\\* (.+)$`, "m"));
    return match?.[1].trim();
  };

  const cefr = getField("cefrLevel") as CEFRLevel;
  if (!cefr || !["A1", "A2", "B1", "B2", "C1", "C2"].includes(cefr)) {
    throw new Error("Invalid or missing CEFR level in profile");
  }

  return {
    nativeLanguage: getField("nativeLanguage") || "English",
    targetLanguage: getField("targetLanguage") || "Spanish",
    cefrLevel: cefr,
    assessmentDate: getField("assessmentDate") || new Date().toISOString().split("T")[0],
    createdAt: getField("createdAt") || new Date().toISOString(),
    updatedAt: getField("updatedAt") || new Date().toISOString(),
    preferences: {
      sentencesPerBatch: parseInt(getPrefField("Sentences per batch") || "5", 10),
      difficultyCurve: (getPrefField("Difficulty curve") || "adaptive") as "adaptive" | "linear" | "challenging",
    },
  };
}

function serializeProfile(profile: UserProfile): string {
  return `---
nativeLanguage: ${profile.nativeLanguage}
targetLanguage: ${profile.targetLanguage}
cefrLevel: ${profile.cefrLevel}
assessmentDate: ${profile.assessmentDate}
createdAt: ${profile.createdAt}
updatedAt: ${profile.updatedAt}
---

# Grammar Mentor Profile

## Settings
- **Native language:** ${profile.nativeLanguage}
- **Target language:** ${profile.targetLanguage}
- **Current CEFR level:** ${profile.cefrLevel}
- **Assessment date:** ${profile.assessmentDate}

## Preferences
- **Sentences per batch:** ${profile.preferences.sentencesPerBatch}
- **Difficulty curve:** ${profile.preferences.difficultyCurve}
`;
}

export function profileExists(cwd: string): boolean {
  return fs.existsSync(profilePath(cwd));
}

export function readProfile(cwd: string): UserProfile | null {
  try {
    const content = fs.readFileSync(profilePath(cwd), "utf-8");
    return parseProfile(content);
  } catch {
    return null;
  }
}

export function writeProfile(cwd: string, profile: UserProfile): void {
  profile.updatedAt = new Date().toISOString();
  fs.writeFileSync(profilePath(cwd), serializeProfile(profile), "utf-8");
}

export function updateCefrLevel(cwd: string, level: CEFRLevel): void {
  const profile = readProfile(cwd);
  if (!profile) return;
  if (profile.cefrLevel === level) return;
  profile.cefrLevel = level;
  profile.assessmentDate = new Date().toISOString().split("T")[0];
  writeProfile(cwd, profile);
}

export function deleteProfile(cwd: string): void {
  if (fs.existsSync(profilePath(cwd))) {
    fs.unlinkSync(profilePath(cwd));
  }
}
