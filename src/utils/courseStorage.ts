import type { StorageLike } from './circuitStorage';

export const COURSE_ENABLED_STORAGE_KEY = 'ecircuit_course_enabled_v1';
export const COURSE_DONE_STORAGE_KEY = 'ecircuit_course_done_v1';

/** The course is optional: it stays off until the player turns it on */
export function loadCourseEnabled(storage: StorageLike): boolean {
  try {
    return storage.getItem(COURSE_ENABLED_STORAGE_KEY) === 'yes';
  } catch {
    return false;
  }
}

export function saveCourseEnabled(storage: StorageLike, enabled: boolean): void {
  storage.setItem(COURSE_ENABLED_STORAGE_KEY, enabled ? 'yes' : 'no');
}

/** Lesson numbers the player has finished. Only whole numbers from 1 to `maxLesson` are kept. */
export function loadCourseDone(storage: StorageLike, maxLesson: number): number[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(COURSE_DONE_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= maxLesson,
    );
    return Array.from(new Set(valid)).sort((a, b) => a - b);
  } catch {
    return [];
  }
}

export function saveCourseDone(storage: StorageLike, done: number[]): void {
  storage.setItem(COURSE_DONE_STORAGE_KEY, JSON.stringify(done));
}

/** The first lesson not yet finished, or null when the whole course is done */
export function nextCourseLesson(done: number[], maxLesson: number): number | null {
  const finished = new Set(done);
  for (let n = 1; n <= maxLesson; n++) {
    if (!finished.has(n)) return n;
  }
  return null;
}
