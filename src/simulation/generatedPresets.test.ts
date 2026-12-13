import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIRCUIT_PRESETS } from './challenges';
import { GENERATED_PRESETS, GENERATED_PRESET_CHECKS } from './generatedPresets';
import { solveCircuit } from './circuitSolver';

test('there are at least 100 generated presets', () => {
  assert.ok(GENERATED_PRESETS.length >= 100, `found ${GENERATED_PRESETS.length}`);
  assert.ok(CIRCUIT_PRESETS.length >= GENERATED_PRESETS.length + 1);
});

test('generated preset ids are unique and listed in the starter list', () => {
  const ids = GENERATED_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const all = new Set(CIRCUIT_PRESETS.map((p) => p.id));
  for (const id of ids) assert.ok(all.has(id), `${id} missing from CIRCUIT_PRESETS`);
});

test('every difficulty from easy to extreme is covered and named in the title', () => {
  const levels = new Set(GENERATED_PRESETS.map((p) => p.difficulty));
  for (const level of ['Easy', 'Medium', 'Hard', 'Extreme']) assert.ok(levels.has(level as never), level);
  for (const p of GENERATED_PRESETS) assert.ok(p.name.startsWith(`[${p.difficulty}] `), p.id);
});

test('every generated preset has wires that point at real parts', () => {
  for (const p of GENERATED_PRESETS) {
    const ids = new Set(p.components.map((c) => c.id));
    for (const w of p.wires) {
      assert.ok(ids.has(w.fromCompId), `${p.id}: missing ${w.fromCompId}`);
      assert.ok(ids.has(w.toCompId), `${p.id}: missing ${w.toCompId}`);
    }
  }
});

test('every generated preset runs with no short, no over-voltage and no burned part', () => {
  for (const p of GENERATED_PRESETS) {
    const comps = p.components.map((c) => ({ ...c }));
    const sim = solveCircuit(comps, p.wires, true);
    assert.ok(!sim.shortCircuit, `${p.id} short circuit`);
    assert.ok(!sim.overVoltageAlert, `${p.id} over-voltage`);
    assert.ok(!comps.some((c) => c.burned), `${p.id} burned part`);
  }
});

test('lit and dark parts match the expected results for every generated preset', () => {
  for (const p of GENERATED_PRESETS) {
    const check = GENERATED_PRESET_CHECKS[p.id];
    assert.ok(check, `${p.id} has no check`);
    const sim = solveCircuit(p.components.map((c) => ({ ...c })), p.wires, true);
    for (const id of check.on) assert.equal(sim.components[id]?.active, true, `${p.id}: ${id} should be on`);
    for (const id of check.off) assert.equal(sim.components[id]?.active, false, `${p.id}: ${id} should be off`);
  }
});
