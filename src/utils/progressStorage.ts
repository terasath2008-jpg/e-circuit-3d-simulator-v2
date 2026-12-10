import type { ComponentInstance, WireInstance } from '../types/circuit';
import {
  parseCircuitJson,
  serializeCircuitState,
  type SerializedCircuitPayload,
  type StorageLike,
} from './circuitStorage';

export const LAST_BOARD_STORAGE_KEY = 'ecircuit_last_board_v1';
export const OPENED_PRESETS_STORAGE_KEY = 'ecircuit_opened_presets_v1';

export interface BoardState {
  components: ComponentInstance[];
  wires: WireInstance[];
  masterVoltage: number;
  useMasterVoltage: boolean;
  resistanceScale: number;
  masterPowerOn: boolean;
}

// Keeps only the current board: each save replaces the previous one
export function saveLastBoard(storage: StorageLike, board: BoardState): void {
  const payload = serializeCircuitState({ name: 'Last circuit', ...board });
  storage.setItem(LAST_BOARD_STORAGE_KEY, JSON.stringify(payload));
}

// Returns null when nothing usable is saved, so the game just starts normally
export function loadLastBoard(storage: StorageLike): SerializedCircuitPayload | null {
  try {
    const raw = storage.getItem(LAST_BOARD_STORAGE_KEY);
    if (!raw) return null;
    const result = parseCircuitJson(raw);
    if (!result.ok || !result.payload || result.payload.components.length === 0) return null;
    return result.payload;
  } catch {
    return null;
  }
}

export function loadOpenedPresets(storage: StorageLike): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(OPENED_PRESETS_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((id): id is string => typeof id === 'string')));
  } catch {
    return [];
  }
}

export function saveOpenedPresets(storage: StorageLike, ids: string[]): void {
  storage.setItem(OPENED_PRESETS_STORAGE_KEY, JSON.stringify(ids));
}
