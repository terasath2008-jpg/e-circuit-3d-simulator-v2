import test from 'node:test';
import assert from 'node:assert/strict';
import { createComponentInstance } from '../data/componentCatalog';
import {
  loadLastBoard,
  loadOpenedPresets,
  LAST_BOARD_STORAGE_KEY,
  OPENED_PRESETS_STORAGE_KEY,
  saveLastBoard,
  saveOpenedPresets,
  type BoardState,
} from './progressStorage';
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

function sampleBoard(): BoardState {
  const bat = { ...createComponentInstance('battery_aa', 'b1', -2, 0, 0), voltage: 9 };
  const sw = { ...createComponentInstance('switch_spst', 's1', 0, 0, 0), switchOn: true };
  const res = { ...createComponentInstance('resistor', 'r1', 2, 0, 0), resistance: 330 };
  return {
    components: [bat, sw, res],
    wires: [
      { id: 'w1', fromCompId: 'b1', fromPinId: 'pos', toCompId: 's1', toPinId: 'in', color: 'red' },
      { id: 'w2', fromCompId: 's1', fromPinId: 'out', toCompId: 'r1', toPinId: 'a', color: 'green' },
    ],
    masterVoltage: 9,
    useMasterVoltage: true,
    resistanceScale: 2,
    masterPowerOn: true,
  };
}

test('saveLastBoard and loadLastBoard restore parts, wires, values and switch states', () => {
  const storage = createMemoryStorage();
  saveLastBoard(storage, sampleBoard());

  const restored = loadLastBoard(storage);
  assert.ok(restored);
  assert.equal(restored.components.length, 3);
  assert.equal(restored.components[0].voltage, 9);
  assert.equal(restored.components[1].switchOn, true);
  assert.equal(restored.components[2].resistance, 330);
  assert.deepEqual(
    restored.wires.map((w) => [w.id, w.color]),
    [
      ['w1', 'red'],
      ['w2', 'green'],
    ]
  );
  assert.equal(restored.masterVoltage, 9);
  assert.equal(restored.useMasterVoltage, true);
  assert.equal(restored.resistanceScale, 2);
});

test('saving again replaces the previous board in the same key', () => {
  const storage = createMemoryStorage();
  saveLastBoard(storage, sampleBoard());
  saveLastBoard(storage, { ...sampleBoard(), components: [], wires: [] });
  assert.equal(loadLastBoard(storage), null);
});

test('loadLastBoard returns null for empty, broken or blocked storage', () => {
  assert.equal(loadLastBoard(createMemoryStorage()), null);
  assert.equal(loadLastBoard(createMemoryStorage({ [LAST_BOARD_STORAGE_KEY]: '{not json' })), null);

  const blocked: StorageLike = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(loadLastBoard(blocked), null);
  assert.throws(() => saveLastBoard(blocked, sampleBoard()));
});

test('opened preset ids are saved as a unique list and survive a reload', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadOpenedPresets(storage), []);
  saveOpenedPresets(storage, ['showcase', 'dpdt_reverser', 'showcase']);
  assert.deepEqual(loadOpenedPresets(storage), ['showcase', 'dpdt_reverser']);
});

test('loadOpenedPresets ignores anything that is not a list of text ids', () => {
  assert.deepEqual(loadOpenedPresets(createMemoryStorage({ [OPENED_PRESETS_STORAGE_KEY]: '{"a":1}' })), []);
  assert.deepEqual(
    loadOpenedPresets(createMemoryStorage({ [OPENED_PRESETS_STORAGE_KEY]: '["ok", 3, null]' })),
    ['ok']
  );
  assert.deepEqual(loadOpenedPresets(createMemoryStorage({ [OPENED_PRESETS_STORAGE_KEY]: 'oops' })), []);
});
