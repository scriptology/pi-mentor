# План реализации: AI-Driven Grammar Mentor (расширение для pi)

## 1. Архитектура решения

### 1.1. Тип пакета
Расширение для pi в виде **pi-package** (npm/git). Состоит из:
- `extension/` — основное расширение на TypeScript
- `skills/` — skill с инструкциями для LLM по роли грамматического репетитора
- `prompts/` — prompt-шаблоны для быстрого доступа к функциям тьютора

### 1.2. Точки интеграции с pi
| Механизм | Назначение |
|----------|-----------|
| `pi.registerCommand()` | Команды `/mentor`, `/mentor-next`, `/mentor-stats`, `/mentor-profile`, `/mentor-reset` |
| `pi.registerTool()` | Инструменты для LLM: `generate_exercises`, `analyze_translation`, `update_progress`, `get_weak_topics` |
| `pi.on("session_start")` | Проверка наличия профиля, автопредложение онбординга |
| `pi.on("input")` | Перехват режима тьютора (когда активен — ввод идёт как ответ на задание) |
| `ctx.ui.*` | Интерактивные диалоги: select, confirm, input |

### 1.3. Файловая структура проекта
```
pi-grammar-mentor/
├── package.json              # pi-package манифест
├── README.md
├── src/
│   ├── index.ts              # Точка входа расширения
│   ├── state/
│   │   ├── profile.ts        # CRUD для profile.md
│   │   ├── progress.ts       # CRUD для progress.md
│   │   └── history.ts        # История сессий (опционально)
│   ├── core/
│   │   ├── onboarding.ts     # Логика онбординга и диагностики
│   │   ├── session.ts        # Управление учебной сессией
│   │   └── adaptive.ts       # Алгоритм адаптивного повторения
│   ├── ai/
│   │   ├── prompts.ts        # Системные промпты для LLM
│   │   ├── exercises.ts      # Генерация заданий
│   │   └── analysis.ts       # Анализ переводов
│   └── types.ts              # TypeScript интерфейсы
├── skills/
│   └── grammar-mentor/
│       └── SKILL.md          # Инструкция для LLM по методике обучения
└── prompts/
    ├── mentor-start.md        # /mentor-start — начать занятие
    ├── mentor-profile.md      # /mentor-profile — показать прогресс
    └── mentor-weak.md         # /mentor-weak — повторить слабые темы
```

---

## 2. Хранение данных (Markdown-артефакты)

### 2.1. `profile.md` — Профиль пользователя
```markdown
---
created: 2026-05-27
updated: 2026-05-27
---

# Grammar Mentor Profile

## Settings
- **Native language:** Russian
- **Target language:** Spanish
- **Current CEFR level:** B1
- **Assessment date:** 2026-05-27

## Onboarding
- Assessment sentences completed: 5/5
- Initial assessment score: 68/100

## Preferences
- Sentences per batch: 5
- Difficulty curve: adaptive
```

### 2.2. `progress.md` — Прогресс по темам
```markdown
---
updated: 2026-05-27
---

# Grammar Progress

## Topics

### Presente de Indicativo
- **Score:** 85/100
- **Status:** learned
- **Last practiced:** 2026-05-26
- **Errors (last 5):** 1

### Pretérito Perfecto
- **Score:** 62/100
- **Status:** learning
- **Last practiced:** 2026-05-27
- **Errors (last 5):** 2

### Subjuntivo Presente
- **Score:** 30/100
- **Status:** introduced
- **Last practiced:** 2026-05-27
- **Errors (last 5):** 3

## Adaptive Alerts
- **Flagged for review:** Pretérito Perfecto (score dropped from 70 to 62)
```

### 2.3. `session.md` (опционально) — Текущая сессия
```markdown
---
started: 2026-05-27T14:30:00Z
topic: Subjuntivo Presente
---

# Current Session

## Exercises
1. [pending] "Espero que tú ___ (venir) mañana"
2. [pending] "Dudo que ellos ___ (saber) la verdad"
...

## User Answers
1. ...
```

---

## 3. Пользовательский сценарий: Онбординг

### Шаг 1: Инициализация
- При `session_start` проверяем наличие `profile.md` в `ctx.cwd`
- Если файла нет — показываем `ctx.ui.confirm("Grammar Mentor", "Пройти онбординг?")`
- Если пользователь согласен — запускаем онбординг

### Шаг 2: Сбор настроек
- `ctx.ui.select("Родной язык:", ["Russian", "English", "German", ...])`
- `ctx.ui.select("Изучаемый язык:", ["Spanish", "French", "German", "Italian", ...])`

### Шаг 3: Диагностика уровня
- Вызываем LLM через tool `generate_exercises` с параметром `assessment: true`
- LLM генерирует 5 предложений на родном языке для перевода (градиент сложности A1→C1)
- Показываем по одному через `ctx.ui.input("Переведите:", sentence)`
- После сбора всех 5 ответов — отправляем LLM на анализ через tool `analyze_translation`
- LLM возвращает:
  - Оценочный балл (0-100)
  - Уровень CEFR (A1-C2)
  - Обнаруженные темы со скорами

### Шаг 4: Сохранение профиля
- Записываем `profile.md` и `progress.md`
- Уведомление: `ctx.ui.notify("Профиль создан. Уровень: B1", "info")`

---

## 4. Пользовательский сценарий: Основное обучение

### 4.1. Запуск занятия
Команда `/mentor` или `/mentor-next`:
1. Читаем `progress.md`, определяем текущую/следующую тему
2. Если есть флаг `adaptive_alert` — предлагаем повторение слабой темы
3. Вызываем `generate_exercises` для целевой темы (batch=5)
4. Переводим расширение в режим "mentor session" (в памяти или флаг в сессии)
5. Показываем задания по очереди через `ctx.ui.input()`

### 4.2. Режим сессии
- `pi.on("input")` — если активна сессия, перехватываем ввод как ответ на задание
- Сохраняем ответ в массив
- Когда batch завершён (5 ответов) — отправляем на анализ

### 4.3. Анализ переводов
- LLM получает все 5 пар (оригинал → перевод пользователя)
- Анализирует каждое предложение по матрице критичности:
  - **Базовая (критичная):** -15..-25 баллов в затронутой теме
  - **Грамматически критичная:** -5..-15 баллов
  - **Некритичная:** -0..-5 баллов или без штрафа
- Если целевая тема выполнена верно — +5..+10 баллов
- Возвращает структурированный JSON с результатами

### 4.4. Обновление прогресса
- Обновляем `progress.md`:
  - Пересчитываем скоры по всем затронутым темам
  - Обновляем `last_practiced`
  - Добавляем ошибки в историю (последние 5)
  - Если скор базовой темы падает ниже порога — выставляем `adaptive_alert`
- Показываем пользователю краткий отчёт

### 4.5. Адаптивное повторение
- После анализа проверяем `adaptive_alert`
- Если есть критические ошибки в пройденных темах:
  - `ctx.ui.confirm("Внимание", "Обнаружены ошибки в теме 'Pretérito Perfecto'. Повторить?")`
  - Если да — переключаемся на повторение
  - Если нет — продолжаем текущую тему, но alert остаётся

---

## 5. Система оценивания

### 5.1. Шкала темы (0-100)
| Диапазон | Статус | Действие |
|----------|--------|----------|
| 0 | `unknown` | Тема не изучалась |
| 1-30 | `introduced` | Только знакомство |
| 31-50 | `learning` | Активное изучение |
| 51-70 | `practicing` | Закрепление |
| 71-85 | `learned` | Освоено, поддержка |
| 86-100 | `mastered` | Полное владение |

### 5.2. Матрица критичности ошибок
| Категория | Примеры | Влияние на целевую тему | Влияние на затронутую тему |
|-----------|---------|------------------------|---------------------------|
| Базовая | Порядок слов, искажение смысла, фундаментальная ошибка в пройденной теме | +0 (если целевая верна) | -15..-25 |
| Грамматически критичная | Согласование времен, неправильная форма глагола (средний уровень) | +3..+5 (если целевая частично верна) | -5..-15 |
| Некритичная | Опечатка, стилистическая неточность | +5..+10 (если целевая верна) | 0..-5 |

### 5.3. CEFR расчёт
- Средневзвешенный балл по всем известным темам
- Веса: `mastered=1.0`, `learned=0.8`, `practicing=0.6`, `learning=0.4`, `introduced=0.2`
- Маппинг: A1(0-20), A2(21-40), B1(41-55), B2(56-70), C1(71-85), C2(86-100)

---

## 6. AI-промпты (ядро логики)

### 6.1. Промпт генерации заданий (`generate_exercises`)
```
You are a grammar exercise generator for language learning.

User profile:
- Native: {nativeLang}
- Target: {targetLang}
- Level: {cefrLevel}
- Topic: {topic}

Generate {count} sentences in {nativeLang} for the user to translate into {targetLang}.
Requirements:
1. Sentences MUST exercise the target grammar topic: {topic}
2. Gradual difficulty within the batch
3. Include 1-2 distractors (other grammar points the user already knows)
4. Return as JSON array: [{ "source": "...", "hint": "...", "expectedPatterns": ["..."] }]

If assessment=true: generate a diagnostic set covering A1→C1 range.
```

### 6.2. Промпт анализа перевода (`analyze_translation`)
```
You are a strict but encouraging grammar mentor.

User profile:
- Native: {nativeLang}
- Target: {targetLang}
- Current level: {cefrLevel}

For each sentence pair, analyze:
1. Is the TARGET grammar topic used correctly?
2. What OTHER grammar errors exist?
3. Classify each error: "critical" | "major" | "minor"

Return JSON:
{
  "overall": { "targetScoreDelta": +N, "cefrEstimate": "B1" },
  "sentences": [
    {
      "index": 0,
      "targetCorrect": true|false,
      "errors": [
        { "type": "critical|major|minor", "topic": "topicName", "explanation": "...", "scoreDelta": -N }
      ]
    }
  ],
  "topicsAffected": { "topicName": scoreDelta }
}
```

### 6.3. Skill `SKILL.md`
Содержит методологию:
- Фокус на переводе как методе проверки
- Правила генерации заданий
- Матрицу критичности ошибок
- Инструкции по адаптивному повторению
- Правила определения CEFR

---

## 7. Технические детали реализации

### 7.1. Управление состоянием сессии
```typescript
// В памяти расширения
interface MentorSession {
  active: boolean;
  topic: string;
  exercises: Exercise[];
  answers: string[];
  currentIndex: number;
  mode: 'learning' | 'review' | 'assessment';
}
```
- Состояние хранится в замыкании модуля расширения
- При `session_shutdown` — сбрасываем (сессия не должна переживать рестарт pi)

### 7.2. Формат Markdown-файлов
- Используем YAML frontmatter для метаданных
- Тело — human-readable markdown
- Парсинг: regex + YAML parse для frontmatter, markdown-it или ручной парсинг для тела

### 7.3. Зависимости
```json
{
  "peerDependencies": {
    "@earendil-works/pi-coding-agent": "*",
    "typebox": "*"
  },
  "dependencies": {
    "yaml": "^2.4.0"
  }
}
```

### 7.4. Обработка ошибок
- Если `profile.md` повреждён — предлагать сброс `/mentor-reset`
- Если LLM вернул невалидный JSON — retry с уточнением (до 3 раз)
- Если `progress.md` не записывается — логировать в `ctx.ui.notify(..., "error")`

---

## 8. Этапы разработки (приоритеты)

### Этап 1: MVP Core (без LLM-интеграции)
- [ ] Создать структуру pi-package
- [ ] Реализовать CRUD для `profile.md` и `progress.md`
- [ ] Реализовать команды `/mentor`, `/mentor-profile`, `/mentor-reset`
- [ ] Заглушки для AI-tools (возвращают моковые данные)
- [ ] Базовый онбординг (ручной ввод уровня вместо диагностики)

### Этап 2: AI-интеграция
- [ ] Промпт `generate_exercises` + tool
- [ ] Промпт `analyze_translation` + tool
- [ ] Диагностика уровня через 5 предложений
- [ ] Динамическая генерация тем (не зашиты в код)

### Этап 3: Адаптивность
- [ ] Алгоритм адаптивного повторения
- [ ] Флаги `adaptive_alert` в `progress.md`
- [ ] Переключение на повторение слабых тем
- [ ] Расчёт CEFR на основе средневзвешенного балла

### Этап 4: UX и Polish
- [ ] Skill `SKILL.md` с методологией
- [ ] Prompt-шаблоны `/mentor-start`, `/mentor-weak`
- [ ] Улучшенный рендеринг отчётов (markdown-таблицы)
- [ ] Обработка edge cases (повторная инициализация, сброс прогресса)

---

## 9. Критерии готовности

- [ ] Пользователь может пройти онбординг и получить уровень CEFR
- [ ] Пользователь может решать batch из 5 заданий по переводу
- [ ] Система корректно анализирует ошибки и обновляет скоры
- [ ] Адаптивное повторение предлагается при критических ошибках в старых темах
- [ ] Все данные хранятся в `profile.md` и `progress.md` в рабочей директории
- [ ] Расширение работает как pi-package (установка через `pi install`)
