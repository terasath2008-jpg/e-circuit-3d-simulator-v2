import { GENERATED_PRESET_CHECKS, GENERATED_PRESETS, type GeneratedPresetDifficulty } from './generatedPresets';

export type CourseLevel = GeneratedPresetDifficulty;

export interface CourseLesson {
  /** 1 to 100, shown to the player */
  number: number;
  level: CourseLevel;
  title: string;
  /** Preset the lesson opens on the workbench */
  presetId: string;
  explanation: string;
  tryThis: string;
}

export const COURSE_LESSON_COUNT = 100;

/** How many lessons come from each level. Easy first, extreme last. */
export const COURSE_LEVEL_PLAN: Array<[CourseLevel, number]> = [
  ['Easy', 30],
  ['Medium', 35],
  ['Hard', 25],
  ['Extreme', 10],
];

/** Picks `count` items spread evenly across `items`, so one lesson group covers all its families */
function spreadPick<T>(items: T[], count: number): T[] {
  if (count >= items.length) return [...items];
  const picked: T[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(items[Math.floor((i * items.length) / count)]);
  }
  return picked;
}

function tryThisFor(presetId: string): string {
  const check = GENERATED_PRESET_CHECKS[presetId];
  if (check && check.on.length > 0) return 'Turn the power on. The part that should light up or run will show it.';
  if (check && check.off.length > 0) return 'Some parts should stay dark. Change a switch or the selector and watch what happens.';
  return 'Turn the power on and watch what changes. Then change one value and compare.';
}

export function buildCourseLessons(): CourseLesson[] {
  const lessons: CourseLesson[] = [];
  for (const [level, count] of COURSE_LEVEL_PLAN) {
    const group = GENERATED_PRESETS.filter((p) => p.difficulty === level);
    for (const preset of spreadPick(group, count)) {
      lessons.push({
        number: lessons.length + 1,
        level,
        title: preset.name.replace(/^\[[^\]]+\]\s*/, ''),
        presetId: preset.id,
        explanation: preset.description,
        tryThis: tryThisFor(preset.id),
      });
    }
  }
  return lessons;
}

export const COURSE_LESSONS: CourseLesson[] = buildCourseLessons();
