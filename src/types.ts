export interface UserProfile {
  nativeLanguage: string;
  targetLanguage: string;
  cefrLevel: CEFRLevel;
  assessmentDate: string;
  createdAt: string;
  updatedAt: string;
  preferences: {
    sentencesPerBatch: number;
    difficultyCurve: "adaptive" | "linear" | "challenging";
  };
}

export type CEFRLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

export interface GrammarTopic {
  name: string;
  score: number; // 0-100
  status: TopicStatus;
  lastPracticed: string | null;
  recentErrors: number; // errors in last 5 attempts
  history: TopicHistoryEntry[];
}

export type TopicStatus =
  | "unknown"
  | "introduced"
  | "learning"
  | "practicing"
  | "learned"
  | "mastered";

export interface TopicHistoryEntry {
  date: string;
  scoreDelta: number;
  reason: string;
}

export interface ProgressData {
  topics: GrammarTopic[];
  adaptiveAlerts: AdaptiveAlert[];
  updatedAt: string;
}

export interface AdaptiveAlert {
  topic: string;
  reason: string;
  createdAt: string;
}

export interface Exercise {
  source: string; // sentence in native language
  hint?: string;
  expectedPatterns: string[];
}

export interface UserAnswer {
  exerciseIndex: number;
  answer: string;
}

export interface AnalysisResult {
  overall: {
    targetScoreDelta: number;
    cefrEstimate: CEFRLevel;
  };
  sentences: SentenceAnalysis[];
  topicsAffected: Record<string, number>;
}

export interface SentenceAnalysis {
  index: number;
  targetCorrect: boolean;
  errors: GrammarError[];
}

export interface GrammarError {
  type: "critical" | "major" | "minor";
  topic: string;
  explanation: string;
  scoreDelta: number;
}

export interface SessionHistoryEntry {
  date: string;
  topic: string;
  mode: "learning" | "review" | "assessment";
  exercises: Exercise[];
  answers: string[];
  analysis: AnalysisResult;
  newCefr?: CEFRLevel;
}

export interface MentorSession {
  active: boolean;
  topic: string;
  mode: "learning" | "review" | "assessment";
  exercises: Exercise[];
  answers: string[];
  currentIndex: number;
}
