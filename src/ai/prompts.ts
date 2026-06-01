export function buildExercisePrompt(
  nativeLanguage: string,
  targetLanguage: string,
  topic: string,
  cefrLevel: string,
  count: number
): string {
  return `You are a grammar exercise generator.

Task: Generate ${count} sentences in ${nativeLanguage} for the student to translate into ${targetLanguage}.
Target grammar topic: "${topic}"
Student level: ${cefrLevel}

Rules:
1. Each sentence MUST exercise "${topic}".
2. Include 1-2 distractor grammar points the student already knows.
3. Scale difficulty: easier first, harder last.
4. Return ONLY a JSON array. No markdown, no explanations, no code blocks.

Format:
[
  {"source": "sentence", "hint": "optional hint", "expectedPatterns": ["pattern"]}
]`;
}

export function buildAnalysisPrompt(
  nativeLanguage: string,
  targetLanguage: string,
  topic: string,
  cefrLevel: string,
  pairs: { source: string; userTranslation: string }[]
): string {
  const pairsText = pairs
    .map((p, i) => `Sentence ${i + 1}:\nOriginal (${nativeLanguage}): ${p.source}\nUser (${targetLanguage}): ${p.userTranslation}`)
    .join("\n\n");

  return `You are a strict grammar mentor.

Task: Analyze translations from ${nativeLanguage} to ${targetLanguage}.
Target topic: "${topic}"
Student level: ${cefrLevel}

For each sentence:
1. Is the target topic used correctly?
2. What other grammar errors exist?
3. Classify: critical | major | minor

Scoring:
- Target correct: +5 to +10
- Target partially correct: +0 to +5
- Target wrong: 0
- Side errors penalize their topics:
  critical: -15 to -25, major: -5 to -15, minor: 0 to -5

Return ONLY valid JSON. No markdown, no explanations.

Format:
{
  "overall": {"targetScoreDelta": number, "cefrEstimate": "A1"},
  "sentences": [
    {"index": 0, "targetCorrect": true, "errors": [
      {"type": "major", "topic": "Articles", "explanation": "...", "scoreDelta": -5}
    ]}
  ],
  "topicsAffected": {"Articles": -5}
}

Translations to analyze:
${pairsText}`;
}

export function buildDiagnosticPrompt(nativeLanguage: string, targetLanguage: string): string {
  return `You are a language placement test designer.

Task: Generate 5 sentences in ${nativeLanguage} for translation into ${targetLanguage}.
Difficulty gradient: A1, A2, B1, B2, C1.

Return ONLY a JSON array. No markdown.

Format:
[
  {"source": "simple A1 sentence"},
  {"source": "slightly harder A2 sentence"},
  {"source": "intermediate B1 sentence"},
  {"source": "advanced B2 sentence"},
  {"source": "complex C1 sentence"}
]`;
}

export function buildAssessmentPrompt(
  nativeLanguage: string,
  targetLanguage: string,
  pairs: { source: string; userTranslation: string }[]
): string {
  const pairsText = pairs
    .map((p, i) => `Sentence ${i + 1}:\nOriginal (${nativeLanguage}): ${p.source}\nUser (${targetLanguage}): ${p.userTranslation}`)
    .join("\n\n");

  return `You are a language assessment expert.

Task: Evaluate 5 translations from ${nativeLanguage} to ${targetLanguage}.
Determine CEFR level (A1-C2).

Return ONLY valid JSON. No markdown.

Format:
{
  "cefrLevel": "B1",
  "score": 55,
  "detectedTopics": [
    {"name": "Present Perfect", "score": 60, "strength": "fair"}
  ],
  "summary": "brief summary"
}

Translations:
${pairsText}`;
}
