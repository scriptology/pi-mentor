import * as fs from "node:fs";
import * as path from "node:path";
import type { ProgressData, GrammarTopic, AdaptiveAlert, TopicStatus, CEFRLevel } from "../types";

const PROGRESS_FILE = "progress.md";

function progressPath(cwd: string): string {
  return path.join(cwd, PROGRESS_FILE);
}

function statusFromScore(score: number): TopicStatus {
  if (score === 0) return "unknown";
  if (score <= 30) return "introduced";
  if (score <= 50) return "learning";
  if (score <= 70) return "practicing";
  if (score <= 85) return "learned";
  return "mastered";
}

function weightForStatus(status: TopicStatus): number {
  switch (status) {
    case "mastered": return 1.0;
    case "learned": return 0.8;
    case "practicing": return 0.6;
    case "learning": return 0.4;
    case "introduced": return 0.2;
    default: return 0.0;
  }
}

const MIN_TOPICS_FOR_CEFR = 5;

export function calculateWeightedScore(data: ProgressData): number {
  if (data.topics.length === 0) return 0;
  const totalWeight = data.topics.reduce((sum, t) => sum + weightForStatus(t.status), 0);
  if (totalWeight === 0) return 0;
  const weightedSum = data.topics.reduce((sum, t) => sum + t.score * weightForStatus(t.status), 0);
  const score = Math.round(weightedSum / totalWeight);
  // Require minimum topics before trusting the weighted score for CEFR
  return data.topics.length >= MIN_TOPICS_FOR_CEFR ? score : 0;
}

export function scoreToCEFR(score: number): CEFRLevel {
  if (score <= 20) return "A1";
  if (score <= 40) return "A2";
  if (score <= 55) return "B1";
  if (score <= 70) return "B2";
  if (score <= 85) return "C1";
  return "C2";
}

/** Days since last practice; null if never practiced. */
function daysSince(lastPracticed: string | null): number | null {
  if (!lastPracticed) return null;
  const last = new Date(lastPracticed).getTime();
  const now = Date.now();
  return Math.floor((now - last) / (1000 * 60 * 60 * 24));
}

/** True if topic has decayed due to inactivity. */
function isDecayed(topic: GrammarTopic): boolean {
  const days = daysSince(topic.lastPracticed);
  if (days === null) return false;
  if (topic.status === "mastered" && days > 21) return true;
  if (topic.status === "learned" && days > 14) return true;
  if (topic.status === "practicing" && days > 7) return true;
  return false;
}

/** True if topic needs review based on recent error accumulation. */
function needsErrorReview(topic: GrammarTopic): boolean {
  if (topic.recentErrors >= 3) return true;
  if (topic.score >= 70 && topic.recentErrors >= 2) return true;
  if (topic.score >= 50 && topic.recentErrors >= 3) return true;
  return false;
}

function parseProgress(content: string): ProgressData {
  const lines = content.split("\n");
  const topics: GrammarTopic[] = [];
  const alerts: AdaptiveAlert[] = [];

  let currentTopic: Partial<GrammarTopic> | null = null;
  let inTopics = false;
  let inAlerts = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line === "## Topics") {
      inTopics = true;
      inAlerts = false;
      continue;
    }
    if (line === "## Adaptive Alerts") {
      inTopics = false;
      inAlerts = true;
      continue;
    }

    if (inTopics && line.startsWith("### ")) {
      if (currentTopic && currentTopic.name) {
        topics.push(currentTopic as GrammarTopic);
      }
      currentTopic = {
        name: line.replace("### ", "").trim(),
        score: 0,
        status: "unknown",
        lastPracticed: null,
        recentErrors: 0,
        history: [],
      };
      continue;
    }

    if (currentTopic && line.startsWith("- **Score:**")) {
      currentTopic.score = parseInt(line.match(/(\d+)/)?.[0] || "0", 10);
      currentTopic.status = statusFromScore(currentTopic.score);
    }
    if (currentTopic && line.startsWith("- **Status:**")) {
      currentTopic.status = line.replace("- **Status:**", "").trim() as TopicStatus;
    }
    if (currentTopic && line.startsWith("- **Last practiced:**")) {
      const val = line.replace("- **Last practiced:**", "").trim();
      currentTopic.lastPracticed = val === "null" || val === "never" ? null : val;
    }
    if (currentTopic && line.startsWith("- **Recent errors:**")) {
      currentTopic.recentErrors = parseInt(line.match(/(\d+)/)?.[0] || "0", 10);
    }

    if (inAlerts && line.startsWith("- **")) {
      const match = line.match(/- \\*\\*(.+?)\\*\\*:\\s*(.+)/);
      if (match) {
        alerts.push({
          topic: match[1].trim(),
          reason: match[2].trim(),
          createdAt: new Date().toISOString().split("T")[0],
        });
      }
    }
  }

  if (currentTopic && currentTopic.name) {
    topics.push(currentTopic as GrammarTopic);
  }

  return {
    topics,
    adaptiveAlerts: alerts,
    updatedAt: new Date().toISOString(),
  };
}

function serializeProgress(data: ProgressData): string {
  let out = `---\nupdatedAt: ${data.updatedAt}\n---\n\n# Grammar Progress\n\n## Topics\n`;

  for (const topic of data.topics) {
    out += `\n### ${topic.name}\n`;
    out += `- **Score:** ${topic.score}/100\n`;
    out += `- **Status:** ${topic.status}\n`;
    out += `- **Last practiced:** ${topic.lastPracticed ?? "never"}\n`;
    out += `- **Recent errors:** ${topic.recentErrors}\n`;
  }

  out += `\n## Adaptive Alerts\n`;
  if (data.adaptiveAlerts.length === 0) {
    out += "_No alerts at this time._\n";
  } else {
    for (const alert of data.adaptiveAlerts) {
      out += `- **${alert.topic}:** ${alert.reason}\n`;
    }
  }

  return out;
}

export function progressExists(cwd: string): boolean {
  return fs.existsSync(progressPath(cwd));
}

export function readProgress(cwd: string): ProgressData {
  try {
    const content = fs.readFileSync(progressPath(cwd), "utf-8");
    return parseProgress(content);
  } catch {
    return { topics: [], adaptiveAlerts: [], updatedAt: new Date().toISOString() };
  }
}

export function writeProgress(cwd: string, data: ProgressData): void {
  data.updatedAt = new Date().toISOString();
  fs.writeFileSync(progressPath(cwd), serializeProgress(data), "utf-8");
}

export function ensureProgress(cwd: string): ProgressData {
  if (!progressExists(cwd)) {
    const empty: ProgressData = { topics: [], adaptiveAlerts: [], updatedAt: new Date().toISOString() };
    writeProgress(cwd, empty);
    return empty;
  }
  return readProgress(cwd);
}

export function updateTopicScore(
  cwd: string,
  topicName: string,
  scoreDelta: number,
  reason: string
): ProgressData {
  const data = readProgress(cwd);
  let topic = data.topics.find((t) => t.name === topicName);

  if (!topic) {
    topic = {
      name: topicName,
      score: Math.max(0, Math.min(100, 50 + scoreDelta)),
      status: "introduced",
      lastPracticed: new Date().toISOString().split("T")[0],
      recentErrors: scoreDelta < 0 ? 1 : 0,
      history: [{ date: new Date().toISOString(), scoreDelta, reason }],
    };
    data.topics.push(topic);
  } else {
    topic.score = Math.max(0, Math.min(100, topic.score + scoreDelta));
    topic.status = statusFromScore(topic.score);
    topic.lastPracticed = new Date().toISOString().split("T")[0];
    if (scoreDelta < 0) topic.recentErrors = Math.min(5, topic.recentErrors + 1);
    else topic.recentErrors = Math.max(0, topic.recentErrors - 1);
    topic.history.push({ date: new Date().toISOString(), scoreDelta, reason });
    if (topic.history.length > 10) topic.history.shift();
  }

  // Manage adaptive alerts
  if (topic.score < 50 && topic.status === "learning" && topic.recentErrors >= 2) {
    const existing = data.adaptiveAlerts.find((a) => a.topic === topicName);
    if (!existing) {
      data.adaptiveAlerts.push({
        topic: topicName,
        reason: `Score dropped to ${topic.score} with repeated errors`,
        createdAt: new Date().toISOString().split("T")[0],
      });
    }
  }

  writeProgress(cwd, data);
  return data;
}

export function clearAdaptiveAlert(cwd: string, topicName: string): void {
  const data = readProgress(cwd);
  data.adaptiveAlerts = data.adaptiveAlerts.filter((a) => a.topic !== topicName);
  writeProgress(cwd, data);
}

export function getWeakTopics(data: ProgressData, limit = 3): GrammarTopic[] {
  return data.topics
    .filter((t) => t.score < 70)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit);
}

export function getCurrentTopic(data: ProgressData): GrammarTopic | null {
  const learning = data.topics.filter((t) => t.status === "learning" || t.status === "practicing");
  if (learning.length > 0) {
    return learning.sort((a, b) => (a.lastPracticed ?? "").localeCompare(b.lastPracticed ?? ""))[0];
  }
  const introduced = data.topics.filter((t) => t.status === "introduced");
  if (introduced.length > 0) return introduced[0];
  return null;
}

/** Topics that should be reviewed: decayed, error-prone, or below threshold. */
export function getTopicsForReview(data: ProgressData): GrammarTopic[] {
  return data.topics
    .filter((t) => {
      if (t.score === 0) return false;
      if (t.score < 50) return true;
      if (needsErrorReview(t)) return true;
      if (isDecayed(t)) return true;
      return false;
    })
    .sort((a, b) => a.score - b.score);
}

/** Apply time-based decay to scores and create alerts. Mutates and saves progress. */
export function applyDecay(cwd: string): ProgressData {
  const data = readProgress(cwd);
  let changed = false;

  for (const topic of data.topics) {
    const days = daysSince(topic.lastPracticed);
    if (days === null) continue;

    let decay = 0;
    if (topic.status === "mastered" && days > 21) decay = -2;
    else if (topic.status === "learned" && days > 14) decay = -3;
    else if (topic.status === "practicing" && days > 7) decay = -4;
    else if (topic.status === "learning" && days > 5) decay = -3;

    if (decay < 0) {
      topic.score = Math.max(0, topic.score + decay);
      topic.status = statusFromScore(topic.score);
      topic.history.push({ date: new Date().toISOString(), scoreDelta: decay, reason: "Time decay" });
      if (topic.history.length > 10) topic.history.shift();
      changed = true;
    }

    // Create adaptive alert for decayed topics
    if ((decay < 0 && topic.score < 60) || needsErrorReview(topic)) {
      const existing = data.adaptiveAlerts.find((a) => a.topic === topic.name);
      if (!existing) {
        data.adaptiveAlerts.push({
          topic: topic.name,
          reason: needsErrorReview(topic)
            ? `${topic.recentErrors} recent errors, score ${topic.score}`
            : `Decayed to ${topic.score} after ${days} days`,
          createdAt: new Date().toISOString().split("T")[0],
        });
        changed = true;
      }
    }
  }

  if (changed) writeProgress(cwd, data);
  return data;
}
