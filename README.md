# pi-grammar-mentor

AI-Driven Grammar Mentor extension for [pi.dev](https://pi.dev). Learn foreign languages through adaptive translation exercises right in your terminal.

## Features

- 🎯 **Translation-based learning** — practice by translating sentences from your native language
- 🤖 **LLM-powered generation & analysis** — exercises and grammar feedback via the active pi model
- 📊 **Dynamic progress tracking** — topics and scores stored locally in `profile.md` and `progress.md`
- 🧠 **Adaptive repetition** — system detects weak topics and suggests review
- ⏳ **Time decay** — scores decrease with inactivity to enable spaced repetition
- 🏷️ **CEFR-aligned** — automatic level assessment (A1–C2) with weighted scoring
- 💻 **Terminal-native** — works inside pi's chat interface

## Installation

As a local pi package:

```bash
cd pi-grammar-mentor
pi install .
```

Or from git (when published):

```bash
pi install git:github.com/yourusername/pi-grammar-mentor
```

## Usage

Run inside any directory (state files are created locally):

```
/mentor              # Onboarding or main menu
/mentor-next         # Start next exercise batch
/mentor-weak         # Review weakest topics
/mentor-review       # Review flagged/decayed topics
/mentor-report       # Show last session report
/mentor-profile      # View progress
/mentor-reset        # Reset all data
```

During a session, simply type your translation. The widget shows the current exercise.
Type `/mentor-stop` to abort the session.

## File Structure

```
.
├── src/
│   ├── index.ts              # Extension entry point (commands, tools, events)
│   ├── types.ts              # Shared TypeScript types
│   ├── ai/
│   │   ├── llm.ts            # LLM wrapper (uses active pi model)
│   │   └── prompts.ts        # System prompts for exercise gen / analysis / assessment
│   ├── state/
│   │   ├── profile.ts        # profile.md CRUD
│   │   ├── progress.ts       # progress.md CRUD + decay + adaptive alerts
│   │   └── history.ts        # session-history.md CRUD
│   └── core/
│       ├── onboarding.ts     # Onboarding & AI-powered assessment
│       └── session.ts        # Session engine + detailed reports
├── skills/
│   └── grammar-mentor/
│       └── SKILL.md          # AI methodology skill
├── prompts/
│   ├── mentor-start.md
│   ├── mentor-profile.md
│   └── mentor-weak.md
└── package.json
```

## Architecture

- **State:** Human-readable Markdown files (`profile.md`, `progress.md`, `session-history.md`) in the working directory
- **Session:** In-memory state managed by the extension; resets when pi restarts
- **AI:** Uses pi's active model via `ctx.model` + `@earendil-works/pi-ai/complete` — no separate API key needed

### Adaptive Algorithm

1. **Error-based alerts** — if a topic drops below 50/100 with ≥2 recent errors, it's flagged
2. **Time decay** — scores decrease based on days since last practice (mastered >21d, learned >14d, etc.)
3. **Weighted CEFR** — overall level is computed from weighted average (mastered=1.0, learned=0.8, ...)
4. **Review queue** — `/mentor-review` surfaces all topics needing attention

## License

MIT
