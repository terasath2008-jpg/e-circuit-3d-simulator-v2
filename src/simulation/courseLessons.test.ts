import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_LESSONS, COURSE_LESSON_COUNT, COURSE_LEVEL_PLAN } from './courseLessons';
import { CIRCUIT_PRESETS } from './challenges';

test('the course has exactly 100 lessons numbered 1 to 100', () => {
  assert.equal(COURSE_LESSON_COUNT, 100);
  assert.equal(COURSE_LESSONS.length, 100);
  COURSE_LESSONS.forEach((lesson, i) => assert.equal(lesson.number, i + 1));
});

test('lessons go from easy to hard in the planned counts', () => {
  const order = ['Easy', 'Medium', 'Hard', 'Extreme'];
  let last = 0;
  for (const lesson of COURSE_LESSONS) {
    const rank = order.indexOf(lesson.level);
    assert.ok(rank >= last, `lesson ${lesson.number} goes back to ${lesson.level}`);
    last = rank;
  }
  for (const [level, count] of COURSE_LEVEL_PLAN) {
    assert.equal(COURSE_LESSONS.filter((l) => l.level === level).length, count, level);
  }
});

test('every lesson opens a preset that exists, with text to read', () => {
  const presetIds = new Set(CIRCUIT_PRESETS.map((p) => p.id));
  for (const lesson of COURSE_LESSONS) {
    assert.ok(presetIds.has(lesson.presetId), `lesson ${lesson.number} preset missing`);
    assert.ok(lesson.title.length > 0 && lesson.explanation.length > 0 && lesson.tryThis.length > 0);
  }
});

test('lesson presets are not reused', () => {
  const ids = COURSE_LESSONS.map((l) => l.presetId);
  assert.equal(new Set(ids).size, ids.length);
});
