import { COMPONENT_CATALOG } from '../data/componentCatalog';
import type {
  CircuitSimulationResult,
  ComponentInstance,
  ComponentSimOutput,
  WireInstance,
  WireSimOutput,
} from '../types/circuit';

const POWER_SOURCE_TYPES = new Set([
  'battery_aa',
  'battery_car',
  'dc_supply',
  'ac_generator',
  'solar_panel',
  'power_bank',
]);

function pinKey(compId: string, pinId: string): string {
  return `${compId}::${pinId}`;
}

/**
 * Union-Find Disjoint Set for electrical net merging
 */
class UnionFind {
  private parent = new Map<string, string>();

  add(x: string) {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
    }
  }

  find(x: string): string {
    this.add(x);
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const nxt = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = nxt;
    }
    return root;
  }

  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(rb, ra);
    }
  }
}

/**
 * Dense Gaussian elimination with partial pivoting for small nodal conductance matrices (N <= 150)
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        maxRow = r;
      }
    }
    if (maxRow !== col) {
      const tmp = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmp;
    }
    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-12) continue;
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => (Number.isFinite(row[n]) ? row[n] : 0));
}

function getLedForwardVoltage(color: string): number {
  const c = color.toLowerCase();
  if (c === '#ef4444' || c === '#eab308' || c === 'red' || c === 'yellow') return 1.8;
  if (c === '#22c55e' || c === 'green') return 2.2;
  return 2.9; // blue, white, rgb
}

/** The three colour dies inside one RGB LED; each one is a LED from its own pin to the common (-) pin */
const RGB_LED_CHANNELS = ['red', 'green', 'blue'] as const;

/** A silicon diode starts to conduct at about 0.7 V from (+) to (-) and blocks in reverse */
const DIODE_FORWARD_VOLTAGE = 0.7;

/** NPN transistor: Base-Emitter turns on near 0.65V; Collector-Emitter then loses about 0.2V */
const TRANSISTOR_BE_VOLTAGE = 0.65;
const TRANSISTOR_SAT_VOLTAGE = 0.2;
/** Base current above 50mA burns the base junction (add a base resistor) */
const TRANSISTOR_MAX_BASE_CURRENT = 0.05;

/** Op-amp: open-loop gain, and the output stage resistance it drives through */
const OPAMP_GAIN = 1e5;
const OPAMP_OUT_R = 50;
/** Seven-segment display: bars a to g and the dot; each bar is one LED to the common (-) leg */
const SEG_CHANNELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;
const SEG_FORWARD_VOLTAGE = 1.9;
/** LM35: 10mV per degree Celsius, read from 0 to 150 degrees on the sensor slider */
const LM35_VOLTS_PER_DEGREE = 0.01;
const LM35_MAX_DEGREES = 150;
/** A zener holds this voltage across it when reverse-biased past breakdown */
const ZENER_VOLTAGE = 5.1;
/** An infrared LED drops about this much when on (invisible light, same one-way rule as a LED) */
const IR_LED_FORWARD_VOLTAGE = 1.3;
/** A varistor clamps any voltage above this (either direction) to about this value */
const VARISTOR_CLAMP_VOLTAGE = 12;

/** The dots of a Pixel Screen light together once this much voltage reaches its (+) and (-) pins */
const PIXEL_SCREEN_FORWARD_VOLTAGE = 3.0;

/** A Picture Screen shows picture N once its Pick N pin reaches this much voltage (against its -) */
const PICTURE_PICK_VOLTAGE = 2.5;
const PICTURE_PICK_PINS = ['pick1', 'pick2', 'pick3', 'pick4'] as const;
/** The Monitor 16:9 also has a Text pin: when it gets power (and no picture pin does), the screen shows its text */
const MONITOR_PICK_PINS = [...PICTURE_PICK_PINS, 'pick5'] as const;
const TEXT_PICK_INDEX = 4;
/** Each Pick pin is pulled down to the screen's (-) so an open switch reads as 0 V */
const PICTURE_PICK_PULLDOWN = 1e4;
/** The Monitor 16:9 follows exactly the same Pick rule as the Picture Screen */
const isPictureScreen = (type: string): boolean =>
  type === 'picture_screen' || type === 'monitor_16_9';

interface BranchStamp {
  compId: string;
  pinA: string;
  pinB: string;
  conductance: number;
  sourceVoltage: number; // positive from pinB to pinA: I = G * (Va - Vb - sourceVoltage)
}

/**
 * Pure deterministic circuit physics solver (Modified Nodal Analysis + KCL wire current distribution).
 * Zero Three.js or DOM dependencies so it runs identically in Node unit tests and browser simulation.
 */
export function solveCircuit(
  components: ComponentInstance[],
  wires: WireInstance[],
  masterPowerOn: boolean,
  dt = 0.016,
  globalVoltageOverride?: number,
  globalResistanceScale = 1
): CircuitSimulationResult {
  const uf = new UnionFind();
  const compMap = new Map<string, ComponentInstance>();

  for (const c of components) {
    compMap.set(c.id, c);
    const def = COMPONENT_CATALOG[c.type];
    for (const p of def.pins) {
      uf.add(pinKey(c.id, p.id));
    }
    // Internal static bus connections on breadboard & PCB
    if (c.type === 'breadboard') {
      uf.union(pinKey(c.id, 'rail_pos_a'), pinKey(c.id, 'rail_pos_b'));
      uf.union(pinKey(c.id, 'rail_neg_a'), pinKey(c.id, 'rail_neg_b'));
      uf.union(pinKey(c.id, 'bus_1a'), pinKey(c.id, 'bus_1b'));
      uf.union(pinKey(c.id, 'bus_2a'), pinKey(c.id, 'bus_2b'));
    } else if (c.type === 'pcb_board') {
      uf.union(pinKey(c.id, 'bus_a1'), pinKey(c.id, 'bus_a2'));
      uf.union(pinKey(c.id, 'bus_b1'), pinKey(c.id, 'bus_b2'));
    }
  }

  for (const w of wires) {
    if (compMap.has(w.fromCompId) && compMap.has(w.toCompId)) {
      uf.union(pinKey(w.fromCompId, w.fromPinId), pinKey(w.toCompId, w.toPinId));
    }
  }

  // Assign net indices
  const rootToIdx = new Map<string, number>();
  const getNet = (compId: string, pId: string): number => {
    const r = uf.find(pinKey(compId, pId));
    if (!rootToIdx.has(r)) {
      rootToIdx.set(r, rootToIdx.size);
    }
    return rootToIdx.get(r)!;
  };

  for (const c of components) {
    const def = COMPONENT_CATALOG[c.type];
    for (const p of def.pins) {
      getNet(c.id, p.id);
    }
  }

  const numNets = rootToIdx.size;
  const relayEnergizedMap = new Map<string, boolean>();
  const ledConductingMap = new Map<string, boolean>();
  const zenerModeMap = new Map<string, 'fwd' | 'rev' | 'off'>();
  const opampModeMap = new Map<string, 'lin' | 'high' | 'low' | 'off'>();
  const varistorModeMap = new Map<string, 'pos' | 'neg' | 'off'>();
  const photodiodeModeMap = new Map<string, 'fwd' | 'off'>();

  // Run 4 iterative passes for nonlinear elements (LED diodes, Relays, Inverters)
  let nodeVoltages = new Array<number>(numNets).fill(0);
  let lastBranches: BranchStamp[] = [];

  const pickPinsFor = (type: string): readonly string[] =>
    type === 'monitor_16_9' ? MONITOR_PICK_PINS : PICTURE_PICK_PINS;

  /** Lowest-numbered Pick pin that has enough voltage (4 is the Text pin of a Monitor), or -1 when none does */
  const pickedPictureIndex = (compId: string, type: string): number => {
    const vNeg = nodeVoltages[getNet(compId, 'neg')] ?? 0;
    const pins = pickPinsFor(type);
    for (let i = 0; i < pins.length; i++) {
      const vPick = nodeVoltages[getNet(compId, pins[i])] ?? 0;
      if (vPick - vNeg >= PICTURE_PICK_VOLTAGE) return i;
    }
    return -1;
  };

  for (let iter = 0; iter < 4; iter++) {
    const G = Array.from({ length: numNets }, () => new Array<number>(numNets).fill(0));
    const I = new Array<number>(numNets).fill(0);
    const branches: BranchStamp[] = [];

    // Weak leakage to ground reference so disconnected islands never cause singular matrix
    for (let i = 0; i < numNets; i++) {
      G[i][i] += 1e-8;
    }

    // Pin first active power source negative terminal to 0V reference
    let groundedRef = false;
    for (const c of components) {
      if (POWER_SOURCE_TYPES.has(c.type)) {
        const negNet = getNet(c.id, 'neg');
        G[negNet][negNet] += 1e4;
        groundedRef = true;
        break;
      }
    }
    if (!groundedRef && numNets > 0) {
      G[0][0] += 1e4;
    }

    const stampResistor = (
      compId: string,
      pinA: string,
      pinB: string,
      resistance: number
    ) => {
      const a = getNet(compId, pinA);
      const b = getNet(compId, pinB);
      const r = Math.max(0.005, resistance);
      const g = 1 / r;
      if (a !== b) {
        G[a][a] += g;
        G[b][b] += g;
        G[a][b] -= g;
        G[b][a] -= g;
      }
      branches.push({ compId, pinA, pinB, conductance: g, sourceVoltage: 0 });
    };

    const stampVoltageSource = (
      compId: string,
      pinPos: string,
      pinNeg: string,
      voltage: number,
      internalR = 0.08
    ) => {
      const a = getNet(compId, pinPos);
      const b = getNet(compId, pinNeg);
      const g = 1 / Math.max(0.01, internalR);
      if (a !== b) {
        G[a][a] += g;
        G[b][b] += g;
        G[a][b] -= g;
        G[b][a] -= g;
        I[a] += voltage * g;
        I[b] -= voltage * g;
      }
      branches.push({ compId, pinA: pinPos, pinB: pinNeg, conductance: g, sourceVoltage: voltage });
    };

    for (const c of components) {
      if (c.burned) {
        // Burned components behave as open circuits
        continue;
      }

      if (POWER_SOURCE_TYPES.has(c.type)) {
        let v = globalVoltageOverride !== undefined ? globalVoltageOverride : c.voltage;
        if (c.type === 'solar_panel') {
          v = v * (0.2 + 0.8 * c.sensorValue);
        }
        const activeV = masterPowerOn ? v : 0;
        stampVoltageSource(c.id, 'pos', 'neg', activeV, 0.08);
        continue;
      }

      switch (c.type) {
        case 'switch_spst': {
          stampResistor(c.id, 'in', 'out', c.switchOn ? 0.02 : 1e8);
          break;
        }
        case 'switch_spdt': {
          if (!c.switchOn) {
            stampResistor(c.id, 'com', 'a', 0.02);
            stampResistor(c.id, 'com', 'b', 1e8);
          } else {
            stampResistor(c.id, 'com', 'a', 1e8);
            stampResistor(c.id, 'com', 'b', 0.02);
          }
          break;
        }
        case 'switch_dpdt': {
          if (!c.dpdtState) {
            stampResistor(c.id, 'com1', 'a1', 0.02);
            stampResistor(c.id, 'com2', 'a2', 0.02);
            stampResistor(c.id, 'com1', 'b1', 1e8);
            stampResistor(c.id, 'com2', 'b2', 1e8);
          } else {
            stampResistor(c.id, 'com1', 'b1', 0.02);
            stampResistor(c.id, 'com2', 'b2', 0.02);
            stampResistor(c.id, 'com1', 'a1', 1e8);
            stampResistor(c.id, 'com2', 'a2', 1e8);
          }
          break;
        }
        case 'push_button': {
          const closed = c.pressed || c.switchOn;
          stampResistor(c.id, 'in', 'out', closed ? 0.02 : 1e8);
          break;
        }
        case 'relay_module': {
          stampResistor(c.id, 'coil_pos', 'coil_neg', 120);
          const energized = relayEnergizedMap.get(c.id) ?? false;
          if (energized) {
            stampResistor(c.id, 'com', 'no', 0.02);
            stampResistor(c.id, 'com', 'nc', 1e8);
          } else {
            stampResistor(c.id, 'com', 'nc', 0.02);
            stampResistor(c.id, 'com', 'no', 1e8);
          }
          break;
        }
        case 'joystick': {
          const rJoy = Math.max(0.05, (1 - Math.abs(c.potPosition - 0.5) * 2) * 200);
          stampResistor(c.id, 'in', 'out', Math.abs(c.potPosition - 0.5) < 0.08 ? 1e8 : rJoy);
          break;
        }
        case 'led': {
          const vf = getLedForwardVoltage(c.color);
          const isConducting = ledConductingMap.get(c.id) ?? false;
          if (isConducting) {
            stampVoltageSource(c.id, 'pos', 'neg', vf, 15);
          } else {
            stampResistor(c.id, 'pos', 'neg', 1e7);
          }
          break;
        }
        case 'ir_led': {
          // Same one-way rule as a LED, with a 1.3V drop (low internal resistance keeps the reading near 1.3V)
          if (ledConductingMap.get(c.id) ?? false) {
            stampVoltageSource(c.id, 'pos', 'neg', IR_LED_FORWARD_VOLTAGE, 1.5);
          } else {
            stampResistor(c.id, 'pos', 'neg', 1e7);
          }
          break;
        }
        case 'rgb_led': {
          // Three colour LEDs sharing one common (-) leg; each colour is one-way like a LED
          for (const ch of RGB_LED_CHANNELS) {
            if (ledConductingMap.get(`${c.id}#${ch}`) ?? false) {
              stampVoltageSource(c.id, ch, 'common', getLedForwardVoltage(ch), 1.5);
            } else {
              stampResistor(c.id, ch, 'common', 1e7);
            }
          }
          break;
        }
        case 'npn_transistor': {
          // Base-Emitter acts like a 0.65V diode; Collector-Emitter is a near-short with 0.2V lost while on
          if (ledConductingMap.get(c.id) ?? false) {
            stampVoltageSource(c.id, 'b', 'e', TRANSISTOR_BE_VOLTAGE, 10);
            stampVoltageSource(c.id, 'c', 'e', TRANSISTOR_SAT_VOLTAGE, 0.5);
          } else {
            stampResistor(c.id, 'b', 'e', 1e7);
            stampResistor(c.id, 'c', 'e', 1e8);
          }
          break;
        }
        case 'not_gate': {
          // Logic chip: high-impedance input, output swings to the supply (HIGH) or 0V (LOW)
          stampResistor(c.id, 'vcc', 'gnd', 1e7);
          stampResistor(c.id, 'in', 'gnd', 1e9);
          // Output is pulled up to VCC (HIGH) or down to GND (LOW) through about 50 ohms, so the load draws from the supply
          if (ledConductingMap.get(c.id) ?? false) {
            stampResistor(c.id, 'vcc', 'out', 50);
          } else {
            stampResistor(c.id, 'out', 'gnd', 50);
          }
          break;
        }
        case 'seven_segment': {
          // Common (-) legs are tied together inside the display; each bar is one red LED to COM
          stampResistor(c.id, 'com', 'com2', 0.01);
          for (const ch of SEG_CHANNELS) {
            if (ledConductingMap.get(`${c.id}#${ch}`) ?? false) {
              stampVoltageSource(c.id, ch, 'com', SEG_FORWARD_VOLTAGE, 1.5);
            } else {
              stampResistor(c.id, ch, 'com', 1e7);
            }
          }
          break;
        }
        case 'opamp': {
          // Op-amp: high-impedance inputs; the output is a gain stage (lin), or stuck at the supply (high) or 0V (low)
          stampResistor(c.id, 'vcc', 'gnd', 1e7);
          stampResistor(c.id, 'inp', 'gnd', 1e9);
          stampResistor(c.id, 'inn', 'gnd', 1e9);
          const opMode = opampModeMap.get(c.id) ?? 'lin';
          if (opMode === 'lin') {
            // Norton form of OUT = OPAMP_GAIN * (IN+ - IN-), with OPAMP_OUT_R as the output resistance
            const gOut = 1 / OPAMP_OUT_R;
            const gm = OPAMP_GAIN * gOut;
            const oNet = getNet(c.id, 'out');
            const pNet = getNet(c.id, 'inp');
            const nNet = getNet(c.id, 'inn');
            G[oNet][oNet] += gOut;
            G[oNet][pNet] -= gm;
            G[oNet][nNet] += gm;
          } else if (opMode === 'high' || opMode === 'low') {
            const railNow = opMode === 'high'
              ? Math.max(0, (nodeVoltages[getNet(c.id, 'vcc')] ?? 0) - (nodeVoltages[getNet(c.id, 'gnd')] ?? 0))
              : 0;
            stampVoltageSource(c.id, 'out', 'gnd', railNow, OPAMP_OUT_R);
          } else {
            stampResistor(c.id, 'out', 'gnd', 1e8);
          }
          break;
        }
        case 'lm35_sensor': {
          // Sensor needs its supply; the output is 10mV per degree (0 to 150 degrees)
          stampResistor(c.id, 'vs', 'gnd', 1e7);
          const supplyNowS = (nodeVoltages[getNet(c.id, 'vs')] ?? 0) - (nodeVoltages[getNet(c.id, 'gnd')] ?? 0);
          const degrees = Math.min(LM35_MAX_DEGREES, Math.max(0, c.sensorValue * LM35_MAX_DEGREES));
          const outV = masterPowerOn && supplyNowS > 2 ? degrees * LM35_VOLTS_PER_DEGREE : 0;
          stampVoltageSource(c.id, 'out', 'gnd', outV, 0.5);
          break;
        }
        case 'diode': {
          // One-way valve: a fixed 0.7V drop when conducting, otherwise it blocks
          if (ledConductingMap.get(c.id) ?? false) {
            stampVoltageSource(c.id, 'pos', 'neg', DIODE_FORWARD_VOLTAGE, 0.5);
          } else {
            stampResistor(c.id, 'pos', 'neg', 1e7);
          }
          break;
        }
        case 'zener_diode': {
          // Forward like a diode; reversed past breakdown it holds 5.1V; otherwise it blocks
          const mode = zenerModeMap.get(c.id) ?? 'off';
          if (mode === 'fwd') {
            stampVoltageSource(c.id, 'pos', 'neg', DIODE_FORWARD_VOLTAGE, 0.5);
          } else if (mode === 'rev') {
            stampVoltageSource(c.id, 'neg', 'pos', ZENER_VOLTAGE, 2);
          } else {
            stampResistor(c.id, 'pos', 'neg', 1e7);
          }
          break;
        }
        case 'pixel_screen':
        case 'picture_screen':
        case 'monitor_16_9': {
          if (isPictureScreen(c.type)) {
            // Stamped straight into the matrix (no branch entry), so pin currents stay unchanged
            for (const pin of pickPinsFor(c.type)) {
              const a = getNet(c.id, pin);
              const b = getNet(c.id, 'neg');
              if (a !== b) {
                const g = 1 / PICTURE_PICK_PULLDOWN;
                G[a][a] += g;
                G[b][b] += g;
                G[a][b] -= g;
                G[b][a] -= g;
              }
            }
          }
          if (ledConductingMap.get(c.id) ?? false) {
            stampVoltageSource(c.id, 'pos', 'neg', PIXEL_SCREEN_FORWARD_VOLTAGE, 15);
          } else {
            stampResistor(c.id, 'pos', 'neg', 1e7);
          }
          break;
        }
        case 'resistor': {
          stampResistor(c.id, 'a', 'b', Math.max(1, c.resistance * globalResistanceScale));
          break;
        }
        case 'fuse': {
          // Intact fuse is almost a plain wire; a blown fuse is skipped above (open circuit)
          stampResistor(c.id, 'in', 'out', 0.05);
          break;
        }
        case 'photodiode': {
          // Forward it is a plain diode (0.7V). Reverse it is a resistor set by the light level:
          // dark is almost open, bright light lets a steady current through.
          if ((photodiodeModeMap.get(c.id) ?? 'off') === 'fwd') {
            stampVoltageSource(c.id, 'pos', 'neg', DIODE_FORWARD_VOLTAGE, 0.5);
          } else {
            const light = Math.min(1, Math.max(0, c.sensorValue));
            const rPhoto = 1 / (1e-7 + light * 1e-3);
            stampResistor(c.id, 'neg', 'pos', rPhoto);
          }
          break;
        }
        case 'varistor': {
          // Blocks at normal voltage; above the clamp it holds the voltage near 12V in either direction
          const vMode = varistorModeMap.get(c.id) ?? 'off';
          if (vMode === 'pos') {
            stampVoltageSource(c.id, 'a', 'b', VARISTOR_CLAMP_VOLTAGE, 2);
          } else if (vMode === 'neg') {
            stampVoltageSource(c.id, 'b', 'a', VARISTOR_CLAMP_VOLTAGE, 2);
          } else {
            stampResistor(c.id, 'a', 'b', 1e7);
          }
          break;
        }
        case 'potentiometer': {
          const totalR = Math.max(10, c.resistance * globalResistanceScale);
          const pos = Math.min(0.98, Math.max(0.02, c.potPosition));
          stampResistor(c.id, 'a', 'wiper', totalR * pos);
          stampResistor(c.id, 'wiper', 'b', totalR * (1 - pos));
          break;
        }
        case 'ldr_sensor': {
          const rLdr = 50 + Math.pow(1 - c.sensorValue, 2) * 9950;
          stampResistor(c.id, 'a', 'b', rLdr * globalResistanceScale);
          break;
        }
        case 'thermistor': {
          const rTherm = 40 + Math.pow(1 - c.sensorValue, 2) * 4960;
          stampResistor(c.id, 'a', 'b', rTherm * globalResistanceScale);
          break;
        }
        case 'pir_sensor': {
          stampResistor(c.id, 'in', 'out', c.sensorValue > 0.5 || c.switchOn ? 0.05 : 1e8);
          break;
        }
        case 'capacitor': {
          // Model DC steady/charging branch with gentle leakage + stored voltage
          const vCap = c.storedVoltage ?? 0;
          stampVoltageSource(c.id, 'pos', 'neg', vCap, 8);
          break;
        }
        case 'inductor': {
          stampResistor(c.id, 'a', 'b', Math.max(0.5, c.resistance));
          break;
        }
        case 'transformer': {
          stampResistor(c.id, 'p1', 'p2', 12);
          const vp1 = nodeVoltages[getNet(c.id, 'p1')];
          const vp2 = nodeVoltages[getNet(c.id, 'p2')];
          const vPri = vp1 - vp2;
          // Check if primary is fed by AC source
          const hasAC = components.some(
            (src) => (src.type === 'ac_generator' || src.type === 'inverter') && !src.burned
          );
          const vSec = hasAC ? vPri * 2.0 : 0;
          stampVoltageSource(c.id, 's1', 's2', vSec, 0.5);
          break;
        }
        case 'inverter': {
          stampResistor(c.id, 'dc_pos', 'dc_neg', 14);
          const vDc = nodeVoltages[getNet(c.id, 'dc_pos')] - nodeVoltages[getNet(c.id, 'dc_neg')];
          const acOut = masterPowerOn && Math.abs(vDc) >= 9 ? c.voltage : 0;
          stampVoltageSource(c.id, 'ac_l', 'ac_n', acOut, 0.2);
          break;
        }
        case 'bulb':
        case 'heater_coil':
        case 'inductor':
        case 'soldering_iron':
        case 'ac_induction_motor': {
          const def = COMPONENT_CATALOG[c.type];
          stampResistor(
            c.id,
            def.pins[0].id,
            def.pins[1].id,
            Math.max(2, (c.resistance || def.defaultResistance || 18) * globalResistanceScale)
          );
          break;
        }
        case 'dc_fan':
        case 'dc_motor':
        case 'buzzer':
        case 'vibration_motor':
        case 'water_pump':
        case 'air_cooler':
        case 'washing_motor':
        case 'electric_drill':
        case 'crane_motor':
        case 'voltmeter':
        case 'ammeter':
        case 'multimeter':
        case 'oscilloscope': {
          const def = COMPONENT_CATALOG[c.type];
          stampResistor(
            c.id,
            def.pins[0].id,
            def.pins[1].id,
            Math.max(0.01, c.resistance || def.defaultResistance || 16)
          );
          break;
        }
        case 'breadboard':
        case 'pcb_board': {
          // Pure passive conductors handled via Union-Find
          break;
        }
      }
    }

    nodeVoltages = solveLinearSystem(G, I);
    lastBranches = branches;

    // Update nonlinear states for next iteration
    for (const c of components) {
      if (c.burned) continue;
      if (c.type === 'led' || c.type === 'ir_led' || c.type === 'pixel_screen' || isPictureScreen(c.type)) {
        const va = nodeVoltages[getNet(c.id, 'pos')];
        const vb = nodeVoltages[getNet(c.id, 'neg')];
        const vf =
          c.type === 'led'
            ? getLedForwardVoltage(c.color)
            : c.type === 'ir_led'
              ? IR_LED_FORWARD_VOLTAGE
              : PIXEL_SCREEN_FORWARD_VOLTAGE;
        const pictureChosen = !isPictureScreen(c.type) || pickedPictureIndex(c.id, c.type) >= 0;
        ledConductingMap.set(c.id, va - vb > vf * 0.95 && pictureChosen);
      } else if (c.type === 'rgb_led') {
        const vCommon = nodeVoltages[getNet(c.id, 'common')];
        for (const ch of RGB_LED_CHANNELS) {
          const vCh = nodeVoltages[getNet(c.id, ch)];
          ledConductingMap.set(`${c.id}#${ch}`, vCh - vCommon > getLedForwardVoltage(ch) * 0.95);
        }
      } else if (c.type === 'diode') {
        const va = nodeVoltages[getNet(c.id, 'pos')];
        const vb = nodeVoltages[getNet(c.id, 'neg')];
        ledConductingMap.set(c.id, va - vb > DIODE_FORWARD_VOLTAGE * 0.95);
      } else if (c.type === 'zener_diode') {
        const va = nodeVoltages[getNet(c.id, 'pos')];
        const vb = nodeVoltages[getNet(c.id, 'neg')];
        zenerModeMap.set(
          c.id,
          va - vb > DIODE_FORWARD_VOLTAGE * 0.95 ? 'fwd' : vb - va > ZENER_VOLTAGE * 0.95 ? 'rev' : 'off'
        );
      } else if (c.type === 'photodiode') {
        const va = nodeVoltages[getNet(c.id, 'pos')];
        const vb = nodeVoltages[getNet(c.id, 'neg')];
        photodiodeModeMap.set(c.id, va - vb > DIODE_FORWARD_VOLTAGE * 0.95 ? 'fwd' : 'off');
      } else if (c.type === 'varistor') {
        const va = nodeVoltages[getNet(c.id, 'a')];
        const vb = nodeVoltages[getNet(c.id, 'b')];
        const clampLimit = VARISTOR_CLAMP_VOLTAGE * 0.95;
        varistorModeMap.set(c.id, va - vb > clampLimit ? 'pos' : vb - va > clampLimit ? 'neg' : 'off');
      } else if (c.type === 'npn_transistor') {
        const vbe = nodeVoltages[getNet(c.id, 'b')] - nodeVoltages[getNet(c.id, 'e')];
        ledConductingMap.set(c.id, vbe > TRANSISTOR_BE_VOLTAGE * 0.95);
      } else if (c.type === 'seven_segment') {
        const vComS = nodeVoltages[getNet(c.id, 'com')];
        for (const ch of SEG_CHANNELS) {
          const vCh = nodeVoltages[getNet(c.id, ch)];
          ledConductingMap.set(`${c.id}#${ch}`, vCh - vComS > SEG_FORWARD_VOLTAGE * 0.95);
        }
      } else if (c.type === 'opamp') {
        const vgO = nodeVoltages[getNet(c.id, 'gnd')] ?? 0;
        const supplyO = (nodeVoltages[getNet(c.id, 'vcc')] ?? 0) - vgO;
        const diffO = (nodeVoltages[getNet(c.id, 'inp')] ?? 0) - (nodeVoltages[getNet(c.id, 'inn')] ?? 0);
        const linO = OPAMP_GAIN * diffO;
        opampModeMap.set(
          c.id,
          !masterPowerOn || supplyO <= 1 ? 'off' : linO >= supplyO ? 'high' : linO <= 0 ? 'low' : 'lin'
        );
      } else if (c.type === 'not_gate') {
        const supply = nodeVoltages[getNet(c.id, 'vcc')] - nodeVoltages[getNet(c.id, 'gnd')];
        const vin = nodeVoltages[getNet(c.id, 'in')] - nodeVoltages[getNet(c.id, 'gnd')];
        const inputHigh = supply > 1 && vin > supply * 0.5;
        ledConductingMap.set(c.id, supply > 1 && !inputHigh);
      } else if (c.type === 'relay_module') {
        const va = nodeVoltages[getNet(c.id, 'coil_pos')];
        const vb = nodeVoltages[getNet(c.id, 'coil_neg')];
        relayEnergizedMap.set(c.id, Math.abs(va - vb) >= 4.5);
      }
    }
  }

  // Evaluate component outputs, short circuit detection, and over-voltage burns
  const compOutputs: Record<string, ComponentSimOutput> = {};
  let totalSourcePower = 0;
  let totalSourceCurrent = 0;
  let maxActiveVoltage = 0;
  let shortCircuit = false;
  let shortCircuitMessage: string | null = null;
  let overVoltageAlert: string | null = null;
  const newlyBurnedIds: string[] = [];

  const hasACSource = components.some(
    (c) => (c.type === 'ac_generator' || c.type === 'inverter') && !c.burned && masterPowerOn
  );

  // Pin current injection per net-edge calculation:
  // pinNetCurrent.get(pinKey(compId, pinId)) = current leaving component into the wire net
  const pinCurrentIntoNet = new Map<string, number>();
  const addPinCurrent = (compId: string, pinId: string, amps: number) => {
    const k = pinKey(compId, pinId);
    pinCurrentIntoNet.set(k, (pinCurrentIntoNet.get(k) ?? 0) + amps);
  };

  for (const b of lastBranches) {
    const va = nodeVoltages[getNet(b.compId, b.pinA)];
    const vb = nodeVoltages[getNet(b.compId, b.pinB)];
    // Current flowing through branch from pinA to pinB:
    const iAB = b.conductance * (va - vb - b.sourceVoltage);
    addPinCurrent(b.compId, b.pinA, -iAB);
    addPinCurrent(b.compId, b.pinB, iAB);
  }

  // Summarize per-component metrics
  for (const c of components) {
    const def = COMPONENT_CATALOG[c.type];
    const pinVoltages: Record<string, number> = {};
    for (const p of def.pins) {
      pinVoltages[p.id] = nodeVoltages[getNet(c.id, p.id)] ?? 0;
    }

    const p0 = def.pins[0]?.id;
    const p1 = def.pins[1]?.id;
    const v0 = p0 ? pinVoltages[p0] ?? 0 : 0;
    const v1 = p1 ? pinVoltages[p1] ?? 0 : 0;
    let vDrop = v0 - v1;
    let current = 0;
    let rgbChannelAmps: number[] = [];
    let transistorBaseI = 0;

    if (c.type === 'transformer') {
      const vp = (pinVoltages['p1'] ?? 0) - (pinVoltages['p2'] ?? 0);
      const vs = (pinVoltages['s1'] ?? 0) - (pinVoltages['s2'] ?? 0);
      vDrop = Math.abs(vs) > 0.1 ? vs : vp;
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 's2')) ?? 0);
    } else if (c.type === 'inverter') {
      const vDc = (pinVoltages['dc_pos'] ?? 0) - (pinVoltages['dc_neg'] ?? 0);
      const vAc = (pinVoltages['ac_l'] ?? 0) - (pinVoltages['ac_n'] ?? 0);
      vDrop = Math.abs(vAc) > 0.1 ? vAc : vDc;
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'ac_n')) ?? 0);
    } else if (c.type === 'potentiometer') {
      const va = pinVoltages['a'] ?? 0;
      const vw = pinVoltages['wiper'] ?? 0;
      vDrop = va - vw;
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'wiper')) ?? 0);
    } else if (c.type === 'relay_module') {
      vDrop = (pinVoltages['coil_pos'] ?? 0) - (pinVoltages['coil_neg'] ?? 0);
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'com')) ?? 0);
    } else if (c.type === 'rgb_led') {
      // Voltage reading: the colour with the biggest drop; current: all three colours added up
      const chanV = RGB_LED_CHANNELS.map((ch) => (pinVoltages[ch] ?? 0) - (pinVoltages['common'] ?? 0));
      vDrop = chanV.reduce((best, v) => (Math.abs(v) > Math.abs(best) ? v : best), 0);
      rgbChannelAmps = RGB_LED_CHANNELS.map((ch) => Math.abs(pinCurrentIntoNet.get(pinKey(c.id, ch)) ?? 0));
      current = rgbChannelAmps.reduce((sum, i) => sum + i, 0);
    } else if (c.type === 'npn_transistor') {
      vDrop = (pinVoltages['c'] ?? 0) - (pinVoltages['e'] ?? 0);
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'c')) ?? 0);
      transistorBaseI = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'b')) ?? 0);
    } else if (c.type === 'not_gate') {
      vDrop = (pinVoltages['vcc'] ?? 0) - (pinVoltages['gnd'] ?? 0);
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'out')) ?? 0);
    } else if (c.type === 'seven_segment') {
      // Voltage: the bar with the biggest drop; current: all bars added up, worst bar kept for the burn check
      const segV = SEG_CHANNELS.map((ch) => (pinVoltages[ch] ?? 0) - (pinVoltages['com'] ?? 0));
      vDrop = segV.reduce((best, v) => (Math.abs(v) > Math.abs(best) ? v : best), 0);
      rgbChannelAmps = SEG_CHANNELS.map((ch) => Math.abs(pinCurrentIntoNet.get(pinKey(c.id, ch)) ?? 0));
      current = rgbChannelAmps.reduce((sum, i) => sum + i, 0);
    } else if (c.type === 'opamp') {
      vDrop = (pinVoltages['vcc'] ?? 0) - (pinVoltages['gnd'] ?? 0);
      const opModeNow = opampModeMap.get(c.id) ?? 'lin';
      if (opModeNow === 'lin') {
        // Current the op-amp pushes into the output net: gain stage current minus what the output voltage already holds
        const diffNow = (pinVoltages['inp'] ?? 0) - (pinVoltages['inn'] ?? 0);
        const outRel = (pinVoltages['out'] ?? 0) - (pinVoltages['gnd'] ?? 0);
        current = Math.abs((OPAMP_GAIN * diffNow - outRel) / OPAMP_OUT_R);
      } else {
        current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'out')) ?? 0);
      }
    } else if (c.type === 'lm35_sensor') {
      vDrop = (pinVoltages['out'] ?? 0) - (pinVoltages['gnd'] ?? 0);
      current = Math.abs(pinCurrentIntoNet.get(pinKey(c.id, 'out')) ?? 0);
    } else if (p0 && p1) {
      current = -(pinCurrentIntoNet.get(pinKey(c.id, p0)) ?? 0);
    }

    const absV = Math.abs(vDrop);
    const absI = Math.abs(current);
    const rgbWorstI = Math.max(0, ...rgbChannelAmps);
    const rgbAnyOn =
      c.type === 'seven_segment'
        ? SEG_CHANNELS.some((ch) => ledConductingMap.get(`${c.id}#${ch}`) ?? false)
        : RGB_LED_CHANNELS.some((ch) => ledConductingMap.get(`${c.id}#${ch}`) ?? false);
    const powerWatts = absV * absI;
    const isSource = POWER_SOURCE_TYPES.has(c.type);

    // Update capacitor charge gently
    if (c.type === 'capacitor' && !c.burned) {
      const targetV = vDrop;
      c.storedVoltage = (c.storedVoltage ?? 0) + (targetV - (c.storedVoltage ?? 0)) * Math.min(1, dt * 3);
    }

    if (isSource && masterPowerOn && !c.burned) {
      const targetV = globalVoltageOverride !== undefined ? globalVoltageOverride : c.voltage;
      const effV = c.type === 'solar_panel' ? targetV * (0.2 + 0.8 * c.sensorValue) : targetV;
      maxActiveVoltage = Math.max(maxActiveVoltage, effV);
      totalSourceCurrent += absI;
      totalSourcePower += effV * absI;

      // Short circuit detection on power source: huge current and collapsed terminal voltage, OR same net
      const posNet = getNet(c.id, 'pos');
      const negNet = getNet(c.id, 'neg');
      const shortedDirectly = posNet === negNet && effV > 0.5;
      const collapsedLoop = effV > 1.0 && absI > effV / 0.35 && absV < effV * 0.45;
      if (shortedDirectly || collapsedLoop) {
        shortCircuit = true;
        shortCircuitMessage = 'SHORT CIRCUIT DETECTED! Check Wiring';
      }
    }

    // Over-voltage / over-current burn check on non-source components
    let newlyBurned = false;
    let overVoltage = false;
    // A Picture Screen with no picture chosen draws nothing, so it is not burned by voltage alone
    const pictureIdle = isPictureScreen(c.type) && pickedPictureIndex(c.id, c.type) < 0;
    if (!isSource && !c.burned && masterPowerOn && !pictureIdle) {
      // The LM35 is judged on its supply pin; its OUT pin only carries a small signal
      const burnV = c.type === 'lm35_sensor' ? Math.abs((pinVoltages['vs'] ?? 0) - (pinVoltages['gnd'] ?? 0)) : absV;
      const exceedsV = burnV > def.maxSafeVoltage;
      const exceedsI =
        (c.type === 'npn_transistor' && (absI > def.maxSafeCurrent || transistorBaseI > TRANSISTOR_MAX_BASE_CURRENT)) ||
        ((c.type === 'not_gate' || c.type === 'lm35_sensor' || c.type === 'opamp') && absI > def.maxSafeCurrent) ||
        ((c.type === 'led' || c.type === 'pixel_screen' || isPictureScreen(c.type)) &&
          absI > def.maxSafeCurrent &&
          absV > 3.2) ||
        ((c.type === 'diode' || c.type === 'zener_diode' || c.type === 'ir_led' || c.type === 'photodiode') &&
          absI > def.maxSafeCurrent) ||
        (c.type === 'fuse' && absI > def.maxSafeCurrent) ||
        (c.type === 'varistor' && absI > def.maxSafeCurrent) ||
        (c.type === 'rgb_led' && rgbWorstI > def.maxSafeCurrent) ||
        (c.type === 'seven_segment' && rgbWorstI > def.maxSafeCurrent);
      if (exceedsV || exceedsI) {
        overVoltage = true;
        c.burned = true;
        if (c.type === 'fuse') {
          c.burnReason = `Fuse blew (${(absI * 1000).toFixed(0)}mA > ${(def.maxSafeCurrent * 1000).toFixed(0)}mA rating). It is open now.`;
        } else {
          c.burnReason = exceedsI
            ? `Over-current (${(absI * 1000).toFixed(0)}mA > ${(def.maxSafeCurrent * 1000).toFixed(0)}mA) — add a resistor!`
            : `Over-voltage (${burnV.toFixed(1)}V > ${def.maxSafeVoltage}V max)`;
          if (c.type === 'npn_transistor' && transistorBaseI > TRANSISTOR_MAX_BASE_CURRENT) {
            c.burnReason = `Base current too high (${(transistorBaseI * 1000).toFixed(0)}mA) — add a base resistor (about 1k)!`;
          }
          if (exceedsI && c.type === 'seven_segment') {
            c.burnReason = `Over-current (${(rgbWorstI * 1000).toFixed(0)}mA on one bar > ${(def.maxSafeCurrent * 1000).toFixed(0)}mA) — add a resistor on that bar!`;
          }
          if (exceedsI && c.type === 'rgb_led') {
            c.burnReason = `Over-current (${(rgbWorstI * 1000).toFixed(0)}mA on one colour > ${(def.maxSafeCurrent * 1000).toFixed(0)}mA) — add a resistor on that colour leg!`;
          }
        }
        newlyBurned = true;
        newlyBurnedIds.push(c.id);
        overVoltageAlert =
          c.type === 'fuse' ? 'FUSE BLOWN! Circuit is open. Replace the fuse.' : 'OVER VOLTAGE! Component Burned';
      }
    }

    const active =
      !c.burned &&
      masterPowerOn &&
      (c.type === 'rgb_led' || c.type === 'seven_segment'
        ? rgbAnyOn && absI > 0.001
        : c.type === 'led' || c.type === 'ir_led' || c.type === 'diode' || c.type === 'npn_transistor' || c.type === 'not_gate' || c.type === 'pixel_screen' || isPictureScreen(c.type)
        ? (ledConductingMap.get(c.id) ?? false) && absI > 0.001
        : isSource
          ? absI > 0.001
          : absV > 0.4 && absI > 0.001);

    let direction: -1 | 0 | 1 = 0;
    if (active) {
      direction = vDrop >= 0 ? 1 : -1;
    }

    let intensity = 0;
    if (active) {
      if (c.type === 'led' || c.type === 'ir_led') {
        intensity = Math.min(2.0, absI / 0.02);
      } else if (c.type === 'seven_segment') {
        intensity = Math.min(2.0, rgbWorstI / 0.012);
      } else if (c.type === 'rgb_led') {
        intensity = Math.min(2.0, absI / 0.04);
      } else if (c.type === 'pixel_screen' || isPictureScreen(c.type)) {
        intensity = Math.min(2.0, absI / 0.06);
      } else if (c.type === 'bulb' || c.type === 'heater_coil' || c.type === 'soldering_iron') {
        intensity = Math.min(2.0, absV / 12);
      } else {
        intensity = Math.min(2.0, absV / 12);
      }
    }

    const rpm =
      active &&
      (c.type === 'dc_fan' ||
        c.type === 'dc_motor' ||
        c.type === 'ac_induction_motor' ||
        c.type === 'air_cooler' ||
        c.type === 'washing_motor' ||
        c.type === 'electric_drill' ||
        c.type === 'vibration_motor' ||
        c.type === 'crane_motor' ||
        c.type === 'water_pump')
        ? Math.min(4800, absV * 140)
        : 0;

    const pictureShown = isPictureScreen(c.type) && active ? pickedPictureIndex(c.id, c.type) : -1;

    compOutputs[c.id] = {
      id: c.id,
      voltageDrop: vDrop,
      current,
      powerWatts,
      active,
      direction,
      intensity,
      rpm,
      relayEnergized: relayEnergizedMap.get(c.id) ?? false,
      newlyBurned,
      overVoltage,
      isAC: Boolean(def.isAC) || hasACSource,
      pinVoltages,
      ...(isPictureScreen(c.type) ? { pictureShown } : {}),
    };
  }

  // Solve wire currents along spanning forest of wires inside each net using KCL
  const wireOutputs: Record<string, WireSimOutput> = {};
  const adj = new Map<string, Array<{ neighbor: string; wire: WireInstance; forward: boolean }>>();
  const ensureAdj = (k: string) => {
    if (!adj.has(k)) adj.set(k, []);
  };
  for (const w of wires) {
    if (!compMap.has(w.fromCompId) || !compMap.has(w.toCompId)) continue;
    const ka = pinKey(w.fromCompId, w.fromPinId);
    const kb = pinKey(w.toCompId, w.toPinId);
    ensureAdj(ka);
    ensureAdj(kb);
    adj.get(ka)!.push({ neighbor: kb, wire: w, forward: true });
    adj.get(kb)!.push({ neighbor: ka, wire: w, forward: false });
  }

  // Identify low-resistance short-circuit path wires if shortCircuit is active
  const shortedWireSet = new Set<string>();
  if (shortCircuit) {
    for (const c of components) {
      if (!POWER_SOURCE_TYPES.has(c.type)) continue;
      const start = pinKey(c.id, 'pos');
      const goal = pinKey(c.id, 'neg');
      // BFS across wires + closed low-R switches/buses
      const prev = new Map<string, { parent: string; wireId?: string }>();
      const queue: string[] = [start];
      prev.set(start, { parent: '' });

      const addInternal = (u: string, v: string) => {
        if (!prev.has(v)) {
          prev.set(v, { parent: u });
          queue.push(v);
        }
      };

      while (queue.length > 0) {
        const u = queue.shift()!;
        if (u === goal) break;

        for (const edge of adj.get(u) ?? []) {
          if (!prev.has(edge.neighbor)) {
            prev.set(edge.neighbor, { parent: u, wireId: edge.wire.id });
            queue.push(edge.neighbor);
          }
        }
        // Traverse closed switches / ammeters / breadboards
        const [cid, pid] = u.split('::');
        const comp = compMap.get(cid);
        if (comp) {
          if (comp.type === 'switch_spst' && comp.switchOn) {
            addInternal(u, pinKey(cid, pid === 'in' ? 'out' : 'in'));
          } else if (comp.type === 'push_button' && (comp.pressed || comp.switchOn)) {
            addInternal(u, pinKey(cid, pid === 'in' ? 'out' : 'in'));
          } else if (comp.type === 'ammeter') {
            addInternal(u, pinKey(cid, pid === 'pos' ? 'neg' : 'pos'));
          } else if (comp.type === 'switch_spdt') {
            const activeThrow = comp.switchOn ? 'b' : 'a';
            if (pid === 'com') addInternal(u, pinKey(cid, activeThrow));
            if (pid === activeThrow) addInternal(u, pinKey(cid, 'com'));
          } else if (comp.type === 'switch_dpdt') {
            const pairs: Array<[string, string]> = comp.dpdtState
              ? [['com1', 'b1'], ['com2', 'b2']]
              : [['com1', 'a1'], ['com2', 'a2']];
            for (const [x, y] of pairs) {
              if (pid === x) addInternal(u, pinKey(cid, y));
              if (pid === y) addInternal(u, pinKey(cid, x));
            }
          } else if (comp.type === 'breadboard') {
            if (pid === 'rail_pos_a') addInternal(u, pinKey(cid, 'rail_pos_b'));
            if (pid === 'rail_pos_b') addInternal(u, pinKey(cid, 'rail_pos_a'));
            if (pid === 'rail_neg_a') addInternal(u, pinKey(cid, 'rail_neg_b'));
            if (pid === 'rail_neg_b') addInternal(u, pinKey(cid, 'rail_neg_a'));
            if (pid === 'bus_1a') addInternal(u, pinKey(cid, 'bus_1b'));
            if (pid === 'bus_1b') addInternal(u, pinKey(cid, 'bus_1a'));
            if (pid === 'bus_2a') addInternal(u, pinKey(cid, 'bus_2b'));
            if (pid === 'bus_2b') addInternal(u, pinKey(cid, 'bus_2a'));
          } else if (comp.type === 'pcb_board') {
            if (pid === 'bus_a1') addInternal(u, pinKey(cid, 'bus_a2'));
            if (pid === 'bus_a2') addInternal(u, pinKey(cid, 'bus_a1'));
            if (pid === 'bus_b1') addInternal(u, pinKey(cid, 'bus_b2'));
            if (pid === 'bus_b2') addInternal(u, pinKey(cid, 'bus_b1'));
          }
        }
      }

      if (prev.has(goal)) {
        let cur = goal;
        while (cur && cur !== start) {
          const step = prev.get(cur);
          if (!step) break;
          if (step.wireId) shortedWireSet.add(step.wireId);
          cur = step.parent;
        }
      }
    }
  }

  // DFS spanning tree per wire cluster to compute exact signed current per wire
  const visitedNodes = new Set<string>();
  const wireCurrentMap = new Map<string, number>();

  function dfsCurrent(node: string): number {
    visitedNodes.add(node);
    // Net current injected into wire graph at this pin
    let netOut = pinCurrentIntoNet.get(node) ?? 0;

    // Include internal static breadboard/PCB bridge currents if needed
    for (const edge of adj.get(node) ?? []) {
      if (!visitedNodes.has(edge.neighbor)) {
        const childFlow = dfsCurrent(edge.neighbor);
        // childFlow flows from neighbor into node
        wireCurrentMap.set(edge.wire.id, edge.forward ? -childFlow : childFlow);
        netOut += childFlow;
      }
    }
    return netOut;
  }

  for (const k of adj.keys()) {
    if (!visitedNodes.has(k)) {
      dfsCurrent(k);
    }
  }

  for (const w of wires) {
    const [cid, pid] = [w.fromCompId, w.fromPinId];
    const v = compMap.has(cid) ? compOutputs[cid]?.pinVoltages[pid] ?? 0 : 0;
    const isShorted = shortedWireSet.has(w.id);
    const cur = isShorted ? 25 : wireCurrentMap.get(w.id) ?? 0;
    wireOutputs[w.id] = {
      id: w.id,
      current: masterPowerOn ? cur : 0,
      voltage: v,
      isShorted,
      isAC: hasACSource,
    };
  }

  const eqR =
    totalSourceCurrent > 0.0001 ? maxActiveVoltage / totalSourceCurrent : Infinity;

  return {
    masterPowerOn,
    totalVoltage: maxActiveVoltage,
    totalCurrent: totalSourceCurrent,
    totalPower: totalSourcePower,
    equivalentResistance: eqR,
    shortCircuit,
    shortCircuitMessage,
    overVoltageAlert,
    components: compOutputs,
    wires: wireOutputs,
    newlyBurnedIds,
  };
}
