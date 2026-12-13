/**
 * Builds the generated starter presets in src/simulation/generatedPresets.ts.
 *
 * Each preset is a small circuit from a family (LED and resistor, switch and bulb, relay, sensor, meter, ...).
 * Every candidate is run through the real circuit solver first. A candidate is kept only when it has no
 * short circuit, no over-voltage alert and no burned part, and when the parts it names behave as expected.
 *
 * Run from the project folder: npx tsx scripts/generate-presets.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createComponentInstance } from '../src/data/componentCatalog';
import { solveCircuit } from '../src/simulation/circuitSolver';
import type { CircuitPreset } from '../src/simulation/challenges';
import type { ComponentInstance, ComponentTypeId, WireColorId, WireInstance } from '../src/types/circuit';

type Difficulty = 'Easy' | 'Medium' | 'Hard' | 'Extreme';

interface Candidate {
  family: string;
  difficulty: Difficulty;
  title: string;
  description: string;
  comps: ComponentInstance[];
  wires: WireInstance[];
  /** Components that must light up or run (active) */
  on: string[];
  /** Components that must stay off */
  off: string[];
}

/** Small helper that places parts and wires them by pin name */
class Board {
  comps: ComponentInstance[] = [];
  wires: WireInstance[] = [];

  add(type: ComponentTypeId, id: string, x: number, z: number, props: Partial<ComponentInstance> = {}): string {
    const c = createComponentInstance(type, id, x, z);
    Object.assign(c, props);
    this.comps.push(c);
    return id;
  }

  wire(fromComp: string, fromPin: string, toComp: string, toPin: string, color: WireColorId = 'yellow') {
    this.wires.push({
      id: `w${this.wires.length + 1}`,
      fromCompId: fromComp,
      fromPinId: fromPin,
      toCompId: toComp,
      toPinId: toPin,
      color,
    });
  }
}

const LED_COLOR: Record<string, string> = {
  red: '#ef4444',
  yellow: '#eab308',
  green: '#22c55e',
  blue: '#3b82f6',
  white: '#f8fafc',
};

/** A source at the left end, the (-) rail on the bottom row */
function source(b: Board, type: ComponentTypeId, volts: number): string {
  return b.add(type, 'src', -8, 0, { voltage: volts });
}

function led(b: Board, id: string, x: number, z: number, colour: string): string {
  return b.add('led', id, x, z, { color: LED_COLOR[colour] ?? LED_COLOR.red });
}

function resistor(b: Board, id: string, x: number, z: number, ohms: number): string {
  return b.add('resistor', id, x, z, { resistance: ohms });
}

function sw(b: Board, id: string, x: number, z: number, on: boolean): string {
  return b.add('switch_spst', id, x, z, { switchOn: on });
}

/** Series loop: source (+) -> first part -> ... -> source (-). Parts are given as [id, inPin, outPin] */
function seriesLoop(b: Board, src: string, chain: Array<[string, string, string]>, color: WireColorId = 'yellow') {
  let prev: [string, string] = [src, 'pos'];
  for (const [id, inPin, outPin] of chain) {
    b.wire(prev[0], prev[1], id, inPin, color);
    prev = [id, outPin];
  }
  b.wire(prev[0], prev[1], src, 'neg', 'black');
}

const candidates: Candidate[] = [];

function push(c: Candidate) {
  candidates.push(c);
}

// ---------- EASY ----------

for (const volts of [3, 6, 9, 12]) {
  for (const ohms of [220, 470]) {
    for (const colour of ['red', 'green', 'blue']) {
      const b = new Board();
      const s = source(b, 'battery_aa', volts);
      resistor(b, 'r', -5, 0, ohms);
      led(b, 'led', -2, 0, colour);
      seriesLoop(b, s, [
        ['r', 'a', 'b'],
        ['led', 'pos', 'neg'],
      ], 'red');
      push({
        family: 'led-resistor',
        difficulty: 'Easy',
        title: `LED with a ${ohms} ohm resistor on ${volts} V (${colour})`,
        description: `One ${colour} LED, a ${ohms} ohm resistor and a ${volts} V battery. The resistor keeps the LED safe. Watch the LED light up.`,
        comps: b.comps,
        wires: b.wires,
        on: ['led'],
        off: [],
      });
    }
  }
}

for (const volts of [3, 6, 9, 12]) {
  for (const count of [1, 2]) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    sw(b, 'sw', -6, 0, true);
    const bulbs: string[] = [];
    for (let i = 0; i < count; i++) bulbs.push(b.add('bulb', `bulb${i}`, -2 + i * 2, 0));
    b.wire(s, 'pos', 'sw', 'in', 'red');
    b.wire('sw', 'out', bulbs[0], 'a', 'red');
    for (let i = 1; i < count; i++) b.wire(bulbs[i - 1], 'b', bulbs[i], 'a', 'yellow');
    b.wire(bulbs[count - 1], 'b', s, 'neg', 'black');
    push({
      family: 'switch-bulb',
      difficulty: 'Easy',
      title: `Switched lamp with ${count} bulb${count > 1 ? 's' : ''} on ${volts} V`,
      description: `A switch and ${count} bulb${count > 1 ? 's' : ''} in a line on a ${volts} V battery. Turn the switch on and off and see the light.`,
      comps: b.comps,
      wires: b.wires,
      on: bulbs,
      off: [],
    });
  }
}

for (const volts of [3, 6, 9, 12]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  sw(b, 'sw', -6, 0, true);
  b.add('buzzer', 'buz', -2, 0);
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'buz', 'pos', 'red');
  b.wire('buz', 'neg', s, 'neg', 'black');
  push({
    family: 'switch-buzzer',
    difficulty: 'Easy',
    title: `Switched buzzer on ${volts} V`,
    description: `A piezo buzzer switched on by a switch. Press the switch and the buzzer sounds.`,
    comps: b.comps,
    wires: b.wires,
    on: ['buz'],
    off: [],
  });
}

const SPINNERS: Array<[ComponentTypeId, string]> = [
  ['dc_motor', 'DC motor'],
  ['dc_fan', 'two-way DC fan'],
  ['vibration_motor', 'vibration motor'],
  ['water_pump', 'water pump'],
  ['air_cooler', 'air cooler'],
  ['electric_drill', 'electric drill'],
  ['washing_motor', 'washing machine drum motor'],
  ['crane_motor', 'crane winch motor'],
];
for (const [type, label] of SPINNERS) {
  for (const volts of [6, 12]) {
    const b = new Board();
    const s = source(b, 'battery_car', volts);
    sw(b, 'sw', -6, 0, true);
    b.add(type, 'load', -2, 0);
    b.wire(s, 'pos', 'sw', 'in', 'red');
    b.wire('sw', 'out', 'load', 'pos', 'red');
    b.wire('load', 'neg', s, 'neg', 'black');
    push({
      family: 'switch-motor',
      difficulty: 'Easy',
      title: `Switched ${label} on ${volts} V`,
      description: `A ${label} run from a ${volts} V car battery through a switch. Switch it on to start it.`,
      comps: b.comps,
      wires: b.wires,
      on: ['load'],
      off: [],
    });
  }
}

for (const volts of [3, 6, 9]) {
  for (const colour of ['red', 'green']) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    b.add('push_button', 'btn', -6, 0, { pressed: true });
    resistor(b, 'r', -4, 0, 220);
    led(b, 'led', -1, 0, colour);
    b.wire(s, 'pos', 'btn', 'in', 'red');
    b.wire('btn', 'out', 'r', 'a', 'red');
    b.wire('r', 'b', 'led', 'pos', 'yellow');
    b.wire('led', 'neg', s, 'neg', 'black');
    push({
      family: 'button-led',
      difficulty: 'Easy',
      title: `Push button lights a ${colour} LED on ${volts} V`,
      description: `Hold the push button down and the LED lights. Let go and it goes out.`,
      comps: b.comps,
      wires: b.wires,
      on: ['led'],
      off: [],
    });
  }
}

for (const volts of [3, 6, 9]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  resistor(b, 'r', -5, 0, 220);
  b.add('pixel_screen', 'px', -2, 0, { voltage: 3 });
  b.wire(s, 'pos', 'r', 'a', 'red');
  b.wire('r', 'b', 'px', 'pos', 'red');
  b.wire('px', 'neg', s, 'neg', 'black');
  push({
    family: 'pixel-screen',
    difficulty: 'Easy',
    title: `8x8 pixel screen on ${volts} V`,
    description: `The 8x8 dot screen shows its picture when power reaches it through a 220 ohm resistor.`,
    comps: b.comps,
    wires: b.wires,
    on: ['px'],
    off: [],
  });
}

// ---------- MEDIUM ----------

for (const count of [2, 3, 4]) {
  for (const volts of count === 4 ? [9, 12] : [6, 9, 12]) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    resistor(b, 'r', -6, 0, 220);
    const leds: string[] = [];
    for (let i = 0; i < count; i++) leds.push(led(b, `led${i}`, -4 + i * 2, 0, i % 2 ? 'green' : 'red'));
    b.wire(s, 'pos', 'r', 'a', 'red');
    b.wire('r', 'b', leds[0], 'pos', 'yellow');
    for (let i = 1; i < count; i++) b.wire(leds[i - 1], 'neg', leds[i], 'pos', 'yellow');
    b.wire(leds[count - 1], 'neg', s, 'neg', 'black');
    push({
      family: 'series-leds',
      difficulty: 'Medium',
      title: `${count} LEDs in a row on ${volts} V`,
      description: `${count} LEDs one after another share one resistor. Each LED gets a smaller share of the voltage, so the supply must be high enough.`,
      comps: b.comps,
      wires: b.wires,
      on: leds,
      off: [],
    });
  }
}

for (const count of [2, 3, 4]) {
  for (const volts of [3, 6, 9]) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    const leds: string[] = [];
    for (let i = 0; i < count; i++) {
      resistor(b, `r${i}`, -6, -4 + i * 3, 220);
      led(b, `led${i}`, -3, -4 + i * 3, i % 2 ? 'blue' : 'red');
      b.wire(s, 'pos', `r${i}`, 'a', 'red');
      b.wire(`r${i}`, 'b', `led${i}`, 'pos', 'yellow');
      b.wire(`led${i}`, 'neg', s, 'neg', 'black');
      leds.push(`led${i}`);
    }
    push({
      family: 'parallel-leds',
      difficulty: 'Medium',
      title: `${count} LEDs side by side on ${volts} V`,
      description: `${count} branches, each with its own resistor and LED, run from the same battery. Each LED lights on its own.`,
      comps: b.comps,
      wires: b.wires,
      on: leds,
      off: [],
    });
  }
}

for (const volts of [6, 9, 12]) {
  // AND: two switches in series, both must be on
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  sw(b, 's1', -6, 0, true);
  sw(b, 's2', -4, 0, true);
  resistor(b, 'r', -2, 0, 220);
  led(b, 'led', 1, 0, 'green');
  b.wire(s, 'pos', 's1', 'in', 'red');
  b.wire('s1', 'out', 's2', 'in', 'red');
  b.wire('s2', 'out', 'r', 'a', 'red');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  push({
    family: 'and-switches',
    difficulty: 'Medium',
    title: `Two switches in series (AND) on ${volts} V`,
    description: `Both switches must be on for the LED to light. Turn one off and the LED goes out.`,
    comps: b.comps,
    wires: b.wires,
    on: ['led'],
    off: [],
  });

  // OR: two switches in parallel, either one lights it
  const c = new Board();
  const s2 = source(c, 'battery_aa', volts);
  sw(c, 's1', -6, -2, false);
  sw(c, 's2', -6, 2, true);
  resistor(c, 'r', -2, 0, 220);
  led(c, 'led', 1, 0, 'red');
  c.wire(s2, 'pos', 's1', 'in', 'red');
  c.wire(s2, 'pos', 's2', 'in', 'red');
  c.wire('s1', 'out', 'r', 'a', 'yellow');
  c.wire('s2', 'out', 'r', 'a', 'yellow');
  c.wire('r', 'b', 'led', 'pos', 'yellow');
  c.wire('led', 'neg', s2, 'neg', 'black');
  push({
    family: 'or-switches',
    difficulty: 'Medium',
    title: `Two switches in parallel (OR) on ${volts} V`,
    description: `Either switch lights the LED. Here the second switch is on, so the LED is lit.`,
    comps: c.comps,
    wires: c.wires,
    on: ['led'],
    off: [],
  });
}

for (const volts of [6, 9]) {
  for (const pick of ['a', 'b'] as const) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    b.add('switch_spdt', 'sel', -6, 0, { dpdtState: pick === 'b' });
    resistor(b, 'r1', -3, -3, 220);
    resistor(b, 'r2', -3, 3, 220);
    led(b, 'redled', 0, -3, 'red');
    led(b, 'grnled', 0, 3, 'green');
    b.wire(s, 'pos', 'sel', 'com', 'red');
    b.wire('sel', 'a', 'r1', 'a', 'yellow');
    b.wire('sel', 'b', 'r2', 'a', 'blue');
    b.wire('r1', 'b', 'redled', 'pos', 'yellow');
    b.wire('r2', 'b', 'grnled', 'pos', 'blue');
    b.wire('redled', 'neg', s, 'neg', 'black');
    b.wire('grnled', 'neg', s, 'neg', 'black');
    const lit = pick === 'a' ? 'redled' : 'grnled';
    const dark = pick === 'a' ? 'grnled' : 'redled';
    push({
      family: 'selector',
      difficulty: 'Medium',
      title: `Selector switch picks the ${pick === 'a' ? 'red' : 'green'} LED on ${volts} V`,
      description: `The selector switch sends power to one of two LEDs. Turn it over to change which LED lights.`,
      comps: b.comps,
      wires: b.wires,
      on: [lit],
      off: [dark],
    });
  }
}

for (const count of [2, 3]) {
  for (const volts of [9, 12]) {
    for (const mode of ['series', 'parallel'] as const) {
      const b = new Board();
      const s = source(b, 'battery_car', volts);
      sw(b, 'sw', -6, 0, true);
      const bulbs: string[] = [];
      if (mode === 'series') {
        for (let i = 0; i < count; i++) bulbs.push(b.add('bulb', `bulb${i}`, -4 + i * 2, 0));
        b.wire(s, 'pos', 'sw', 'in', 'red');
        b.wire('sw', 'out', bulbs[0], 'a', 'red');
        for (let i = 1; i < count; i++) b.wire(bulbs[i - 1], 'b', bulbs[i], 'a', 'yellow');
        b.wire(bulbs[count - 1], 'b', s, 'neg', 'black');
      } else {
        for (let i = 0; i < count; i++) bulbs.push(b.add('bulb', `bulb${i}`, -2, -4 + i * 4));
        b.wire(s, 'pos', 'sw', 'in', 'red');
        for (const id of bulbs) {
          b.wire('sw', 'out', id, 'a', 'red');
          b.wire(id, 'b', s, 'neg', 'black');
        }
      }
      push({
        family: 'bulbs-series-parallel',
        difficulty: 'Medium',
        title: `${count} bulbs in ${mode} on ${volts} V`,
        description: mode === 'series'
          ? `${count} bulbs share the voltage, so each one is dimmer than a single bulb.`
          : `${count} bulbs each get the full voltage, so they all shine as bright as one bulb.`,
        comps: b.comps,
        wires: b.wires,
        on: bulbs,
        off: [],
      });
    }
  }
}

for (const volts of [6, 9, 12]) {
  for (const baseOhms of [1000, 4700]) {
    for (const baseOn of [true, false]) {
      const b = new Board();
      const s = source(b, 'battery_aa', volts);
      sw(b, 'sw', -7, -3, baseOn);
      resistor(b, 'rb', -5, -3, baseOhms);
      b.add('npn_transistor', 'q', -3, -3);
      led(b, 'led', -5, 2, 'red');
      resistor(b, 'rc', -2, 2, 220);
      b.wire(s, 'pos', 'sw', 'in', 'red');
      b.wire('sw', 'out', 'rb', 'a', 'yellow');
      b.wire('rb', 'b', 'q', 'b', 'yellow');
      b.wire(s, 'pos', 'led', 'pos', 'red');
      b.wire('led', 'neg', 'rc', 'a', 'yellow');
      b.wire('rc', 'b', 'q', 'c', 'yellow');
      b.wire('q', 'e', s, 'neg', 'black');
      push({
        family: 'transistor-switch',
        difficulty: 'Medium',
        title: `Transistor switch on ${volts} V, base ${baseOhms} ohm, switch ${baseOn ? 'on' : 'off'}`,
        description: baseOn
          ? `A small switch turns on the transistor, which lets current flow through the LED. The LED lights.`
          : `The switch is off, so no current reaches the transistor base and the LED stays dark.`,
        comps: b.comps,
        wires: b.wires,
        on: baseOn ? ['led'] : [],
        off: baseOn ? [] : ['led'],
      });
    }
  }
}

for (const pos of [0.2, 0.5, 0.8, 1]) {
  const b = new Board();
  const s = source(b, 'battery_aa', 9);
  b.add('potentiometer', 'pot', -6, 0, { potPosition: pos, resistance: 1000 });
  resistor(b, 'r', -3, 0, 220);
  led(b, 'led', -1, 0, 'red');
  b.wire(s, 'pos', 'pot', 'a', 'red');
  b.wire('pot', 'wiper', 'r', 'a', 'yellow');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  push({
    family: 'pot-dimmer',
    difficulty: 'Medium',
    title: `Potentiometer dimmer at ${Math.round(pos * 100)}%`,
    description: `Turn the knob of the potentiometer to change the voltage that reaches the LED. Here the knob sits at ${Math.round(pos * 100)}%.`,
    comps: b.comps,
    wires: b.wires,
    on: [],
    off: [],
  });
}

for (const volts of [6, 12]) {
  for (const press of [true, false]) {
    const b = new Board();
    const s = source(b, 'battery_car', volts);
    b.add('push_button', 'btn', -6, 0, { pressed: press });
    b.add('relay_module', 'rly', -3, 0);
    b.add('bulb', 'bulb', 2, 0);
    b.wire(s, 'pos', 'btn', 'in', 'red');
    b.wire('btn', 'out', 'rly', 'coil_pos', 'yellow');
    b.wire('rly', 'coil_neg', s, 'neg', 'black');
    b.wire(s, 'pos', 'rly', 'com', 'red');
    b.wire('rly', 'no', 'bulb', 'a', 'red');
    b.wire('bulb', 'b', s, 'neg', 'black');
    push({
      family: 'relay',
      difficulty: 'Medium',
      title: `Relay switches a bulb from a button on ${volts} V (button ${press ? 'pressed' : 'up'})`,
      description: `A small button energises a relay coil. The relay contact then sends power to a bulb on the far side.`,
      comps: b.comps,
      wires: b.wires,
      on: press ? ['bulb'] : [],
      off: press ? [] : ['bulb'],
    });
  }
}

for (const volts of [6, 9, 12]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  sw(b, 'sw', -6, 0, true);
  b.add('fuse', 'fz', -4, 0);
  resistor(b, 'r', -2, 0, 220);
  led(b, 'led', 0, 0, 'red');
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'fz', 'in', 'red');
  b.wire('fz', 'out', 'r', 'a', 'red');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  push({
    family: 'fuse-led',
    difficulty: 'Medium',
    title: `Fuse protects an LED on ${volts} V`,
    description: `A glass fuse sits in the power line. Under normal current it stays whole and the LED lights.`,
    comps: b.comps,
    wires: b.wires,
    on: ['led'],
    off: [],
  });

  const c = new Board();
  const s2 = source(c, 'battery_car', volts);
  sw(c, 'sw', -6, 0, true);
  c.add('varistor', 'vr', -2, 2);
  c.add('bulb', 'bulb', -2, -2);
  c.wire(s2, 'pos', 'sw', 'in', 'red');
  c.wire('sw', 'out', 'bulb', 'a', 'red');
  c.wire('bulb', 'b', s2, 'neg', 'black');
  c.wire('sw', 'out', 'vr', 'a', 'yellow');
  c.wire('vr', 'b', s2, 'neg', 'black');
  push({
    family: 'varistor',
    difficulty: 'Medium',
    title: `Surge guard (varistor) across a bulb on ${volts} V`,
    description: `A varistor sits across the bulb. Normal voltage passes through the bulb and the varistor stays idle.`,
    comps: c.comps,
    wires: c.wires,
    on: ['bulb'],
    off: [],
  });
}

for (const volts of [6, 9, 12]) {
  for (const forward of [true, false]) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    sw(b, 'sw', -6, 0, true);
    b.add('diode', 'd', -4, 0);
    resistor(b, 'r', -2, 0, 220);
    led(b, 'led', 0, 0, 'red');
    b.wire(s, 'pos', 'sw', 'in', 'red');
    b.wire('sw', 'out', 'd', forward ? 'pos' : 'neg', 'red');
    b.wire('d', forward ? 'neg' : 'pos', 'r', 'a', 'yellow');
    b.wire('r', 'b', 'led', 'pos', 'yellow');
    b.wire('led', 'neg', s, 'neg', 'black');
    push({
      family: 'diode-direction',
      difficulty: 'Medium',
      title: `Diode ${forward ? 'forward' : 'reversed'} in series with an LED on ${volts} V`,
      description: forward
        ? `The diode points the right way, so current passes and the LED lights.`
        : `The diode is turned around. It blocks the current, so the LED stays dark.`,
      comps: b.comps,
      wires: b.wires,
      on: forward ? ['led'] : [],
      off: forward ? [] : ['led'],
    });
  }
}

for (const [label, sensorType] of [
  ['light sensor (LDR)', 'ldr_sensor'],
  ['temperature sensor (thermistor)', 'thermistor'],
] as const) {
  for (const level of [0.1, 0.5, 0.9]) {
    const b = new Board();
    const s = source(b, 'battery_aa', 9);
    b.add(sensorType, 'sensor', -6, 0, { sensorValue: level });
    resistor(b, 'r', -3, 0, 220);
    led(b, 'led', -1, 0, 'red');
    b.wire(s, 'pos', 'sensor', 'a', 'red');
    b.wire('sensor', 'b', 'r', 'a', 'yellow');
    b.wire('r', 'b', 'led', 'pos', 'yellow');
    b.wire('led', 'neg', s, 'neg', 'black');
    push({
      family: 'sensor-led',
      difficulty: 'Medium',
      title: `LED controlled by a ${label} at level ${Math.round(level * 100)}%`,
      description: `The ${label} changes its resistance as its reading changes, so the LED gets more or less current.`,
      comps: b.comps,
      wires: b.wires,
      on: [],
      off: [],
    });
  }
}

// ---------- HARD ----------

for (const volts of [9, 12]) {
  for (const ohms of [220, 470]) {
    const b = new Board();
    const s = source(b, 'battery_car', volts);
    resistor(b, 'r1', -6, 0, ohms * 1.5);
    b.add('zener_diode', 'zd', -4, 3);
    resistor(b, 'r2', -3, 0, ohms);
    led(b, 'led', -1, 0, 'green');
    b.wire(s, 'pos', 'r1', 'a', 'red');
    b.wire('r1', 'b', 'r2', 'a', 'yellow');
    b.wire('r2', 'b', 'led', 'pos', 'yellow');
    b.wire('led', 'neg', s, 'neg', 'black');
    b.wire('zd', 'pos', s, 'neg', 'black');
    b.wire('zd', 'neg', 'r2', 'a', 'yellow');
    push({
      family: 'zener',
      difficulty: 'Hard',
      title: `Zener-steadied LED on ${volts} V (${ohms} ohm)`,
      description: `A 5.1 V zener diode keeps the voltage steady for the LED, even when the battery drops a little.`,
      comps: b.comps,
      wires: b.wires,
      on: ['led'],
      off: [],
    });
  }
}

for (const volts of [6, 9, 12]) {
  for (const colour of ['red', 'green', 'blue']) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    b.add('opamp', 'oa', -4, 0);
    resistor(b, 'r', -1, 0, 220);
    led(b, 'led', 1, 0, colour);
    b.wire(s, 'pos', 'oa', 'vcc', 'red');
    b.wire(s, 'neg', 'oa', 'gnd', 'black');
    b.wire(s, 'pos', 'oa', 'inp', 'red');
    b.wire('oa', 'out', 'oa', 'inn', 'yellow');
    b.wire('oa', 'out', 'r', 'a', 'yellow');
    b.wire('r', 'b', 'led', 'pos', 'yellow');
    b.wire('led', 'neg', s, 'neg', 'black');
    push({
      family: 'opamp-buffer',
      difficulty: 'Hard',
      title: `Op-amp buffer drives a ${colour} LED on ${volts} V`,
      description: `The op-amp copies its input to its output and can drive the LED with its own power pins.`,
      comps: b.comps,
      wires: b.wires,
      on: ['led'],
      off: [],
    });
  }
}

for (const volts of [6, 9, 12]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  sw(b, 'sw', -7, 0, true);
  b.add('not_gate', 'not', -4, 0);
  resistor(b, 'r', -1, 0, 220);
  led(b, 'led', 1, 0, 'red');
  b.wire(s, 'pos', 'not', 'vcc', 'red');
  b.wire(s, 'neg', 'not', 'gnd', 'black');
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'not', 'in', 'yellow');
  b.wire('not', 'out', 'r', 'a', 'yellow');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  push({
    family: 'not-gate',
    difficulty: 'Hard',
    title: `NOT chip: switch on turns the LED off (${volts} V)`,
    description: `The NOT chip flips its input. With the switch on, the input is high and the LED stays dark.`,
    comps: b.comps,
    wires: b.wires,
    on: [],
    off: ['led'],
  });

  const c = new Board();
  const s2 = source(c, 'battery_aa', volts);
  sw(c, 'sw', -7, 0, false);
  c.add('not_gate', 'not', -4, 0);
  resistor(c, 'r', -1, 0, 220);
  led(c, 'led', 1, 0, 'red');
  c.wire(s2, 'pos', 'not', 'vcc', 'red');
  c.wire(s2, 'neg', 'not', 'gnd', 'black');
  c.wire(s2, 'pos', 'sw', 'in', 'red');
  c.wire('sw', 'out', 'not', 'in', 'yellow');
  c.wire('not', 'out', 'r', 'a', 'yellow');
  c.wire('r', 'b', 'led', 'pos', 'yellow');
  c.wire('led', 'neg', s2, 'neg', 'black');
  push({
    family: 'not-gate',
    difficulty: 'Hard',
    title: `NOT chip: switch off lights the LED (${volts} V)`,
    description: `With the switch off the input is low, so the NOT chip sends high out and the LED lights.`,
    comps: c.comps,
    wires: c.wires,
    on: ['led'],
    off: [],
  });
}

for (const volts of [9, 12]) {
  for (const segment of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
    const b = new Board();
    const s = source(b, 'battery_car', volts);
    resistor(b, 'r', -5, 0, 220);
    b.add('seven_segment', 'seg', -2, 0);
    b.wire(s, 'pos', 'r', 'a', 'red');
    b.wire('r', 'b', 'seg', segment, 'yellow');
    b.wire('seg', 'com', s, 'neg', 'black');
    b.wire('seg', 'com2', s, 'neg', 'black');
    push({
      family: 'seven-segment',
      difficulty: 'Hard',
      title: `7-segment display: segment ${segment.toUpperCase()} on ${volts} V`,
      description: `Only segment ${segment.toUpperCase()} is wired to power, so only that bar of the digit lights up.`,
      comps: b.comps,
      wires: b.wires,
      on: [],
      off: [],
    });
  }
}

for (const volts of [6, 12]) {
  const b = new Board();
  const s = source(b, 'battery_car', volts);
  sw(b, 'sw', -6, 0, true);
  b.add('dc_motor', 'mot', -2, 0);
  b.add('diode', 'd', -2, 3);
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'mot', 'pos', 'red');
  b.wire('mot', 'neg', s, 'neg', 'black');
  b.wire('d', 'neg', 'mot', 'pos', 'red');
  b.wire('d', 'pos', 'mot', 'neg', 'black');
  push({
    family: 'motor-diode',
    difficulty: 'Hard',
    title: `Motor with a protection diode across it on ${volts} V`,
    description: `The diode sits across the motor. When the motor switches off, the diode lets the stored energy circulate safely.`,
    comps: b.comps,
    wires: b.wires,
    on: ['mot'],
    off: [],
  });
}

for (const volts of [6, 9, 12]) {
  for (const colour of ['red', 'green', 'blue']) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    b.add('ammeter', 'am', -6, 0);
    resistor(b, 'r', -3, 0, 220);
    led(b, 'led', -1, 0, colour);
    b.wire(s, 'pos', 'am', 'pos', 'red');
    b.wire('am', 'neg', 'r', 'a', 'yellow');
    b.wire('r', 'b', 'led', 'pos', 'yellow');
    b.wire('led', 'neg', s, 'neg', 'black');
    push({
      family: 'ammeter',
      difficulty: 'Hard',
      title: `Ammeter in series with a ${colour} LED on ${volts} V`,
      description: `The ammeter sits in the line like a gap in the wire and shows how much current flows.`,
      comps: b.comps,
      wires: b.wires,
      on: ['led'],
      off: [],
    });
  }
}

for (const volts of [6, 9, 12]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  resistor(b, 'r', -5, 0, 220);
  led(b, 'led', -2, 0, 'red');
  b.add('voltmeter', 'vm', -4, -3);
  b.wire(s, 'pos', 'r', 'a', 'red');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  b.wire('vm', 'pos', 'r', 'b', 'blue');
  b.wire('vm', 'neg', s, 'neg', 'black');
  push({
    family: 'voltmeter',
    difficulty: 'Hard',
    title: `Voltmeter across the resistor on ${volts} V`,
    description: `The voltmeter reads the voltage across the resistor while the LED keeps working.`,
    comps: b.comps,
    wires: b.wires,
    on: ['led'],
    off: [],
  });
}

for (const volts of [6, 9]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  b.add('multimeter', 'mm', -4, 0);
  resistor(b, 'r', -2, 0, 470);
  b.wire(s, 'pos', 'mm', 'pos', 'red');
  b.wire('mm', 'neg', 'r', 'a', 'yellow');
  b.wire('r', 'b', s, 'neg', 'black');
  push({
    family: 'multimeter',
    difficulty: 'Hard',
    title: `Multimeter as a measuring point on ${volts} V`,
    description: `The multimeter goes in the line to read the current through the resistor.`,
    comps: b.comps,
    wires: b.wires,
    on: [],
    off: [],
  });
}

for (const volts of [6, 9, 12]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  resistor(b, 'r', -5, 0, 220);
  b.add('capacitor', 'c', -2, 0);
  led(b, 'led', -2, 3, 'red');
  b.wire(s, 'pos', 'r', 'a', 'red');
  b.wire('r', 'b', 'c', 'pos', 'yellow');
  b.wire('c', 'neg', s, 'neg', 'black');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  push({
    family: 'capacitor',
    difficulty: 'Hard',
    title: `Capacitor and LED charge together on ${volts} V`,
    description: `A capacitor stores charge from the resistor and the LED runs alongside it.`,
    comps: b.comps,
    wires: b.wires,
    on: ['led'],
    off: [],
  });
}

for (const colour of ['red', 'green', 'blue'] as const) {
  const b = new Board();
  const s = source(b, 'battery_aa', 9);
  b.add('rgb_led', 'rgb', -2, 0);
  const channel = colour;
  resistor(b, 'r', -5, 0, 220);
  b.wire(s, 'pos', 'r', 'a', 'red');
  b.wire('r', 'b', 'rgb', channel, 'yellow');
  b.wire('rgb', 'common', s, 'neg', 'black');
  push({
    family: 'rgb',
    difficulty: 'Hard',
    title: `RGB LED shows ${colour} only`,
    description: `One resistor feeds the ${colour} colour pin of the RGB LED, so it glows ${colour}.`,
    comps: b.comps,
    wires: b.wires,
    on: ['rgb'],
    off: [],
  });
}

for (const volts of [3, 5]) {
  for (const pick of ['pick1', 'pick2', 'pick3', 'pick4'] as const) {
    const b = new Board();
    const s = source(b, 'battery_aa', volts);
    sw(b, 'sw', -6, 0, true);
    b.add('picture_screen', 'scr', -2, 0);
    b.wire(s, 'pos', 'sw', 'in', 'red');
    b.wire('sw', 'out', 'scr', pick, 'yellow');
    b.wire(s, 'pos', 'scr', 'pos', 'red');
    b.wire('scr', 'neg', s, 'neg', 'black');
    push({
      family: 'picture-screen',
      difficulty: 'Medium',
      title: `Picture screen shows picture ${pick.replace('pick', '')} on ${volts} V`,
      description: `Switching on the ${pick.replace('pick', 'Pick ')} line makes the 8x8 screen show its matching picture.`,
      comps: b.comps,
      wires: b.wires,
      on: ['scr'],
      off: [],
    });
  }
}

for (const message of ['HELLO', 'OK', 'GO', 'STOP', 'HI!']) {
  const b = new Board();
  const s = source(b, 'battery_aa', 3);
  sw(b, 'sw', -6, 0, true);
  b.add('monitor_16_9', 'mon', -2, 0, { screenText: message });
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'mon', 'pick5', 'yellow');
  b.wire(s, 'pos', 'mon', 'pos', 'red');
  b.wire('mon', 'neg', s, 'neg', 'black');
  push({
    family: 'monitor-text',
    difficulty: 'Hard',
    title: `Monitor shows the text "${message}"`,
    description: `Power on the Text pin and the widescreen monitor shows the message "${message}".`,
    comps: b.comps,
    wires: b.wires,
    on: ['mon'],
    off: [],
  });
}

// ---------- EXTREME ----------

for (const lit of [0, 1, 2]) {
  const colours = ['red', 'yellow', 'green'] as const;
  const b = new Board();
  const s = source(b, 'battery_car', 12);
  const names = colours.map((c, i) => {
    sw(b, `sw${i}`, -6, -4 + i * 4, i === lit);
    resistor(b, `r${i}`, -4, -4 + i * 4, 470);
    led(b, `led${i}`, -2, -4 + i * 4, c);
    return i;
  });
  for (const i of names) {
    b.wire(s, 'pos', `sw${i}`, 'in', 'red');
    b.wire(`sw${i}`, 'out', `r${i}`, 'a', 'yellow');
    b.wire(`r${i}`, 'b', `led${i}`, 'pos', 'yellow');
    b.wire(`led${i}`, 'neg', s, 'neg', 'black');
  }
  push({
    family: 'traffic-light',
    difficulty: 'Extreme',
    title: `Traffic light board: ${colours[lit]} lamp on`,
    description: `Three lamps (red, yellow, green) each have their own switch. Only the ${colours[lit]} switch is on here.`,
    comps: b.comps,
    wires: b.wires,
    on: [`led${lit}`],
    off: [0, 1, 2].filter((i) => i !== lit).map((i) => `led${i}`),
  });
}

for (const volts of [9, 12]) {
  const b = new Board();
  const s = source(b, 'battery_car', volts);
  sw(b, 'sw', -7, 0, true);
  b.add('fuse', 'fz', -5, 0);
  b.add('diode', 'd', -3, 0);
  const leds = ['led0', 'led1', 'led2'];
  leds.forEach((id, i) => led(b, id, -1 + i * 2, 0, 'white'));
  resistor(b, 'r', 5, 0, 33);
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'fz', 'in', 'red');
  b.wire('fz', 'out', 'd', 'pos', 'red');
  b.wire('d', 'neg', 'led0', 'pos', 'yellow');
  b.wire('led0', 'neg', 'led1', 'pos', 'yellow');
  b.wire('led1', 'neg', 'led2', 'pos', 'yellow');
  b.wire('led2', 'neg', 'r', 'a', 'yellow');
  b.wire('r', 'b', s, 'neg', 'black');
  push({
    family: 'chain-protected',
    difficulty: 'Extreme',
    title: `Protected LED chain: fuse, diode and 3 white LEDs on ${volts} V`,
    description: `A fuse, a diode and three LEDs in one line with a limiting resistor. Each part protects or drives the next.`,
    comps: b.comps,
    wires: b.wires,
    on: leds,
    off: [],
  });
}

for (const forward of [true, false]) {
  const b = new Board();
  const s = source(b, 'battery_car', 12);
  b.add('switch_dpdt', 'dp', -6, 0, { dpdtState: forward });
  b.add('dc_fan', 'fan', -2, 0);
  resistor(b, 'r', -2, 4, 220);
  led(b, 'led', 1, 4, 'green');
  b.wire(s, 'pos', 'dp', 'com1', 'red');
  b.wire(s, 'pos', 'dp', 'com2', 'red');
  b.wire('dp', 'a1', 'fan', 'pos', 'red');
  b.wire('dp', 'b1', 'fan', 'neg', 'black');
  b.wire('dp', 'a2', 'r', 'a', 'yellow');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  b.wire('fan', 'neg', s, 'neg', 'black');
  push({
    family: 'reversing-fan',
    difficulty: 'Extreme',
    title: `Reversing fan with a lamp, switch ${forward ? 'forward' : 'back'}`,
    description: `A 6-pin switch reverses the fan and lights a small indicator LED at the same time.`,
    comps: b.comps,
    wires: b.wires,
    on: ['fan'],
    off: [],
  });
}

for (const pressed of [true, false]) {
  const b = new Board();
  const s = source(b, 'battery_car', 12);
  b.add('push_button', 'btn', -6, 0, { pressed });
  b.add('relay_module', 'rly', -3, 0);
  b.add('dc_motor', 'mot', 2, 0);
  b.wire(s, 'pos', 'btn', 'in', 'red');
  b.wire('btn', 'out', 'rly', 'coil_pos', 'yellow');
  b.wire('rly', 'coil_neg', s, 'neg', 'black');
  b.wire(s, 'pos', 'rly', 'com', 'red');
  b.wire('rly', 'no', 'mot', 'pos', 'red');
  b.wire('mot', 'neg', s, 'neg', 'black');
  push({
    family: 'relay-motor',
    difficulty: 'Extreme',
    title: `Button, relay and motor on 12 V (button ${pressed ? 'pressed' : 'up'})`,
    description: `A small button drives a relay coil. The relay contact then switches a motor that needs more current.`,
    comps: b.comps,
    wires: b.wires,
    on: pressed ? ['mot'] : [],
    off: pressed ? [] : ['mot'],
  });
}

for (const volts of [6, 12]) {
  const b = new Board();
  const s = source(b, 'solar_panel', volts);
  b.add('diode', 'd', -6, 0);
  b.add('power_bank', 'pb', -3, 0, { voltage: 5 });
  resistor(b, 'r', 0, 0, 220);
  led(b, 'led', 2, 0, 'white');
  b.wire(s, 'pos', 'd', 'pos', 'red');
  b.wire('d', 'neg', 'pb', 'pos', 'red');
  b.wire('pb', 'neg', s, 'neg', 'black');
  b.wire('pb', 'pos', 'r', 'a', 'red');
  b.wire('r', 'b', 'led', 'pos', 'yellow');
  b.wire('led', 'neg', s, 'neg', 'black');
  push({
    family: 'solar-charge',
    difficulty: 'Extreme',
    title: `Solar panel charges a power bank that lights an LED (${volts} V panel)`,
    description: `The solar panel fills the power bank through a diode, which stops power flowing backwards. The bank then lights the LED.`,
    comps: b.comps,
    wires: b.wires,
    on: ['led'],
    off: [],
  });
}

for (const volts of [12, 24]) {
  const b = new Board();
  const s = source(b, 'battery_car', volts);
  b.add('inverter', 'inv', -4, 0, { voltage: 110 });
  b.add('bulb', 'bulb', 1, 0);
  b.wire(s, 'pos', 'inv', 'dc_pos', 'red');
  b.wire(s, 'neg', 'inv', 'dc_neg', 'black');
  b.wire('inv', 'ac_l', 'bulb', 'a', 'red');
  b.wire('bulb', 'b', 'inv', 'ac_n', 'black');
  push({
    family: 'inverter',
    difficulty: 'Extreme',
    title: `Inverter turns ${volts} V battery into mains for a bulb`,
    description: `The inverter turns battery power into a mains-like supply to run the bulb.`,
    comps: b.comps,
    wires: b.wires,
    on: ['bulb'],
    off: [],
  });
}

for (const volts of [6, 9]) {
  const b = new Board();
  const s = source(b, 'battery_aa', volts);
  sw(b, 'sw', -7, 0, true);
  b.add('thermistor', 'th', -5, 0, { sensorValue: 0.5 });
  b.add('npn_transistor', 'q', -2, 0);
  resistor(b, 'rb', -3, -3, 1000);
  resistor(b, 'rc', 0, 3, 220);
  led(b, 'led', 0, 0, 'red');
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'th', 'a', 'red');
  b.wire('th', 'b', 'rb', 'a', 'yellow');
  b.wire('rb', 'b', 'q', 'b', 'yellow');
  b.wire(s, 'pos', 'led', 'pos', 'red');
  b.wire('led', 'neg', 'rc', 'a', 'yellow');
  b.wire('rc', 'b', 'q', 'c', 'yellow');
  b.wire('q', 'e', s, 'neg', 'black');
  push({
    family: 'thermistor-transistor',
    difficulty: 'Extreme',
    title: `Warm-sensing transistor switch on ${volts} V`,
    description: `A thermistor feeds the base of a transistor, which decides when the LED is allowed to light.`,
    comps: b.comps,
    wires: b.wires,
    on: [],
    off: [],
  });
}

for (const volts of [12]) {
  const b = new Board();
  const s = source(b, 'battery_car', volts);
  sw(b, 'sw', -7, 0, true);
  b.add('soldering_iron', 'iron', -3, 0);
  b.add('fuse', 'fz', -5, 0);
  b.wire(s, 'pos', 'sw', 'in', 'red');
  b.wire('sw', 'out', 'fz', 'in', 'red');
  b.wire('fz', 'out', 'iron', 'a', 'red');
  b.wire('iron', 'b', s, 'neg', 'black');
  push({
    family: 'iron-fuse',
    difficulty: 'Extreme',
    title: `Soldering iron on a fused 12 V car battery`,
    description: `A soldering iron with a fuse in its feed line. Use it only with supervision.`,
    comps: b.comps,
    wires: b.wires,
    on: [],
    off: [],
  });
}

// ---------- VALIDATION AND OUTPUT ----------

interface Result {
  candidate: Candidate;
  ok: boolean;
  reason: string;
}

function check(c: Candidate): Result {
  const comps = c.comps.map((x) => ({ ...x }));
  const sim = solveCircuit(comps, c.wires, true);
  if (sim.shortCircuit) return { candidate: c, ok: false, reason: 'short circuit' };
  if (sim.overVoltageAlert) return { candidate: c, ok: false, reason: 'over-voltage' };
  if (comps.some((x) => x.burned)) return { candidate: c, ok: false, reason: 'burned' };
  for (const id of c.on) {
    if (!sim.components[id]?.active) return { candidate: c, ok: false, reason: `${id} not active` };
  }
  for (const id of c.off) {
    if (sim.components[id]?.active) return { candidate: c, ok: false, reason: `${id} active but should be off` };
  }
  return { candidate: c, ok: true, reason: '' };
}

const results = candidates.map(check);
const kept = results.filter((r) => r.ok).map((r) => r.candidate);
const dropped = results.filter((r) => !r.ok);

const TARGET_MIN = 100;
if (kept.length < TARGET_MIN) {
  console.error(`Only ${kept.length} valid presets, need at least ${TARGET_MIN}.`);
  for (const d of dropped) console.error(`  dropped ${d.candidate.family}: ${d.candidate.title} (${d.reason})`);
  process.exit(1);
}

const counts: Record<string, number> = {};
for (const k of kept) counts[k.difficulty] = (counts[k.difficulty] ?? 0) + 1;
console.log(`Candidates: ${candidates.length}, kept: ${kept.length}, dropped: ${dropped.length}`, counts);
for (const d of dropped) console.log(`  dropped ${d.candidate.family}: ${d.candidate.title} (${d.reason})`);

const presets: Array<CircuitPreset & { difficulty: Difficulty }> = kept.map((c, i) => ({
  id: `gen_${String(i + 1).padStart(3, '0')}`,
  name: `[${c.difficulty}] ${c.title}`,
  description: c.description,
  components: c.comps,
  wires: c.wires,
  difficulty: c.difficulty,
}));

const checks = Object.fromEntries(kept.map((c, i) => [`gen_${String(i + 1).padStart(3, '0')}`, { on: c.on, off: c.off }]));

const line = (value: unknown) => JSON.stringify(value);
const body = presets
  .map((p) => {
    const comps = p.components.map((c) => `    ${line(c)},`).join('\n');
    const wires = p.wires.map((w) => `    ${line(w)},`).join('\n');
    return [
      '  {',
      `    id: ${line(p.id)},`,
      `    name: ${line(p.name)},`,
      `    difficulty: ${line(p.difficulty)},`,
      `    description: ${line(p.description)},`,
      '    components: [',
      comps,
      '    ],',
      '    wires: [',
      wires,
      '    ],',
      '  },',
    ].join('\n');
  })
  .join('\n');

const out = `// Generated by scripts/generate-presets.ts. Do not edit by hand: change the script and run it again.
import type { CircuitPreset } from './challenges';

export type GeneratedPresetDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Extreme';

export type GeneratedPreset = CircuitPreset & { difficulty: GeneratedPresetDifficulty };

/** Parts that must be lit or running, and parts that must stay off, once the preset is powered */
export const GENERATED_PRESET_CHECKS: Record<string, { on: string[]; off: string[] }> = ${JSON.stringify(checks, null, 2)};

export const GENERATED_PRESETS: GeneratedPreset[] = [
${body}
];
`;

const target = resolve(import.meta.dirname, '../src/simulation/generatedPresets.ts');
writeFileSync(target, out);
console.log(`Wrote ${presets.length} presets to ${target}`);
