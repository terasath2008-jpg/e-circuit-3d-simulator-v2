import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COURSE_DONE_STORAGE_KEY,
  COURSE_ENABLED_STORAGE_KEY,
  loadCourseDone,
  loadCourseEnabled,
  nextCourseLesson,
  saveCourseDone,
  saveCourseEnabled,
} from './courseStorage';
import type { StorageLike } from './circuitStorage';

function createMemoryStorage(initial?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('course is off by default and stays on only after opting in', () => {
  const storage = createMemoryStorage();
  assert.equal(loadCourseEnabled(storage), false);
  saveCourseEnabled(storage, true);
  assert.equal(loadCourseEnabled(storage), true);
  saveCourseEnabled(storage, false);
  assert.equal(loadCourseEnabled(storage), false);
});

test('finished lessons are saved and come back sorted and unique', () => {
  const storage = createMemoryStorage();
  saveCourseDone(storage, [5, 2, 5, 9]);
  assert.deepEqual(loadCourseDone(storage, 100), [2, 5, 9]);
});

test('bad saved lesson numbers are dropped on load', () => {
  const storage = createMemoryStorage({
    [COURSE_DONE_STORAGE_KEY]: JSON.stringify([0, 1, 2.5, 101, '3', null, 100]),
  });
  assert.deepEqual(loadCourseDone(storage, 100), [1, 100]);
});

test('broken saved data falls back to an empty list and off', () => {
  const storage = createMemoryStorage({
    [COURSE_DONE_STORAGE_KEY]: '{not json',
    [COURSE_ENABLED_STORAGE_KEY]: 'maybe',
  });
  assert.deepEqual(loadCourseDone(storage, 100), []);
  assert.equal(loadCourseEnabled(storage), false);
});

test('next lesson is the first unfinished one, or null when all are done', () => {
  assert.equal(nextCourseLesson([], 3), 1);
  assert.equal(nextCourseLesson([1, 2], 3), 3);
  assert.equal(nextCourseLesson([1, 3], 3), 2);
  assert.equal(nextCourseLesson([1, 2, 3], 3), null);
});
