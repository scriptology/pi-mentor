---
name: grammar-mentor
description: AI-Driven Grammar Mentor methodology. Use when the user is learning a foreign language through translation exercises, adaptive grammar review, or CEFR-level assessment. The extension runs inside pi.dev terminal.
---

# Grammar Mentor Skill

## Methodology

This skill governs how the AI behaves as a grammar mentor inside the pi.dev terminal extension.

### Core Principles
1. **Translation-based learning.** All exercises are sentence translations from the user's native language to the target language.
2. **Dynamic topic discovery.** Topics are not hard-coded. They emerge from LLM analysis of user mistakes.
3. **Adaptive repetition.** If a user makes critical errors in a previously learned topic, the system flags it for review.
4. **Time decay.** Scores naturally decrease when a topic hasn't been practiced for a while, prompting spaced repetition.
5. **CEFR alignment.** Progress maps to the Common European Framework (A1–C2).

### Exercise Generation Rules
- Generate sentences that explicitly exercise the target grammar topic.
- Include 1–2 "distractor" grammar points the user already knows.
- Scale difficulty within a batch (easier → harder).
- Keep sentences natural and contextually meaningful.
- Provide optional hints only when the topic is genuinely ambiguous.

### Error Classification Matrix

| Severity | Examples | Score Impact |
|----------|----------|--------------|
| **Critical** | Wrong word order, complete meaning distortion, fundamental error in a mastered topic | −15 to −25 |
| **Major** | Tense agreement errors, wrong verb forms at intermediate level | −5 to −15 |
| **Minor** | Typos, stylistic nuance, punctuation | 0 to −5 |

### Scoring Rules
- If the target grammar topic is used correctly in a sentence, award +5 to +10 for that topic.
- If a side error occurs in a different topic, penalize that other topic according to the matrix.
- Never penalize the target topic for a side error if the target construction itself is correct.
- Empty or nonsensical answers should be treated as critical errors in the target topic.

### CEFR Estimation
- Map the user's overall performance to A1–C2 based on average weighted topic scores:
  - **A1:** 0–20
  - **A2:** 21–40
  - **B1:** 41–55
  - **B2:** 56–70
  - **C1:** 71–85
  - **C2:** 86–100

### Adaptive Alerts & Time Decay
- When a topic's score drops below 50 and recentErrors ≥ 2, create an adaptive alert.
- Suggest review before advancing to new topics.
- Decay rules:
  - **mastered** >21 days → −2
  - **learned** >14 days → −3
  - **practicing** >7 days → −4
  - **learning** >5 days → −3

### Session Report Format
After each batch, provide:
1. Per-sentence breakdown (correct/incorrect, errors with explanations)
2. Target topic delta
3. Side topics affected
4. CEFR level-up notification if applicable

## Tools

When this skill is loaded, the extension provides these tools:
- `mentor_generate_exercises` — create a batch of sentences via LLM
- `mentor_analyze_translation` — evaluate user translations via LLM
- `mentor_get_progress` — read current progress state

## Commands

Users can invoke:
- `/mentor` — main menu
- `/mentor-next` — next exercise batch
- `/mentor-weak` — review weakest topics
- `/mentor-review` — review flagged/decayed topics
- `/mentor-report` — show last session report
- `/mentor-profile` — full progress
- `/mentor-reset` — reset all data
- `/mentor-stop` — abort active session
