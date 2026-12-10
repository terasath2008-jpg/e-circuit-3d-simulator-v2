import test from 'node:test';
import assert from 'node:assert/strict';
import { createComponentInstance } from '../data/componentCatalog';
import { solveCircuit } from './circuitSolver';
import { CHALLENGES, CIRCUIT_PRESETS } from './challenges';
import type { WireInstance } from '../types/circuit';

test('Ohm Law series resistor divider yields exact current and voltage drops', () => {
  const bat = createComponentInstance('battery_aa', 'bat', 0, 0);
  bat.voltage = 12;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = 100;
  const r2 = createComponentInstance('resistor', 'r2', 4, 0);
  r2.resistance = 200;

  const wires: WireInstance[] = [
    { id: 'w1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'r1', toPinId: 'a', color: 'red' },
    { id: 'w2', fromCompId: 'r1', fromPinId: 'b', toCompId: 'r2', toPinId: 'a', color: 'yellow' },
    { id: 'w3', fromCompId: 'r2', fromPinId: 'b', toCompId: 'bat', toPinId: 'neg', color: 'black' },
  ];

  const sim = solveCircuit([bat, r1, r2], wires, true);
  assert.equal(sim.shortCircuit, false);
  // I = 12 / 300 = 0.04 A
  assert.ok(Math.abs(sim.components['r1'].current - 0.04) < 0.002);
  assert.ok(Math.abs(sim.components['r1'].voltageDrop - 4.0) < 0.1);
  assert.ok(Math.abs(sim.components['r2'].voltageDrop - 8.0) < 0.1);
});

test('SPST switch opens and closes circuit current', () => {
  const bat = createComponentInstance('battery_aa', 'bat', 0, 0);
  bat.voltage = 12;
  const sw = createComponentInstance('switch_spst', 'sw', 2, 0);
  sw.switchOn = false;
  const bulb = createComponentInstance('bulb', 'bulb', 4, 0);

  const wires: WireInstance[] = [
    { id: 'w1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'sw', toPinId: 'in', color: 'red' },
    { id: 'w2', fromCompId: 'sw', fromPinId: 'out', toCompId: 'bulb', toPinId: 'a', color: 'red' },
    { id: 'w3', fromCompId: 'bulb', fromPinId: 'b', toCompId: 'bat', toPinId: 'neg', color: 'black' },
  ];

  const openSim = solveCircuit([bat, sw, bulb], wires, true);
  assert.equal(openSim.components['bulb'].active, false);

  sw.switchOn = true;
  const closedSim = solveCircuit([bat, sw, bulb], wires, true);
  assert.equal(closedSim.components['bulb'].active, true);
  assert.ok(closedSim.components['bulb'].voltageDrop > 11);
});

test('DPDT 6-pin switch cleanly reverses DC Fan rotation direction', () => {
  const dpdtPreset = CIRCUIT_PRESETS.find((p) => p.id === 'dpdt_reverser')!;
  const comps1 = dpdtPreset.components.map((c) => ({ ...c }));
  const sim1 = solveCircuit(comps1, dpdtPreset.wires, true);
  assert.equal(sim1.components['p_fan'].active, true);
  const dir1 = sim1.components['p_fan'].direction;
  assert.notEqual(dir1, 0);

  const comps2 = dpdtPreset.components.map((c) =>
    c.id === 'p_dpdt' ? { ...c, dpdtState: true } : { ...c }
  );
  const sim2 = solveCircuit(comps2, dpdtPreset.wires, true);
  assert.equal(sim2.components['p_fan'].active, true);
  assert.equal(sim2.components['p_fan'].direction, -dir1);
});

test('Short circuit directly across battery triggers fault and flags fault wire', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 12;
  const wires: WireInstance[] = [
    { id: 'w_short', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'bat', toPinId: 'neg', color: 'red' },
  ];

  const sim = solveCircuit([bat], wires, true);
  assert.equal(sim.shortCircuit, true);
  assert.equal(sim.wires['w_short'].isShorted, true);
  assert.match(sim.shortCircuitMessage ?? '', /SHORT CIRCUIT/i);
});

test('Over-voltage LED without resistor burns out with alert', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 24;
  const led = createComponentInstance('led', 'led', 2, 0);
  const wires: WireInstance[] = [
    { id: 'w1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'led', toPinId: 'pos', color: 'red' },
    { id: 'w2', fromCompId: 'led', fromPinId: 'neg', toCompId: 'bat', toPinId: 'neg', color: 'black' },
  ];

  const sim = solveCircuit([bat, led], wires, true);
  assert.equal(led.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('led'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

test('Relay coil energizes at >= 5V and closes COM -> NO to drive motor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 12;
  const relay = createComponentInstance('relay_module', 'rel', 2, 0);
  const motor = createComponentInstance('dc_motor', 'mtr', 4, 0);

  const wires: WireInstance[] = [
    { id: 'w1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'rel', toPinId: 'coil_pos', color: 'red' },
    { id: 'w2', fromCompId: 'bat', fromPinId: 'neg', toCompId: 'rel', toPinId: 'coil_neg', color: 'black' },
    { id: 'w3', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'rel', toPinId: 'com', color: 'yellow' },
    { id: 'w4', fromCompId: 'rel', fromPinId: 'no', toCompId: 'mtr', toPinId: 'pos', color: 'green' },
    { id: 'w5', fromCompId: 'mtr', fromPinId: 'neg', toCompId: 'bat', toPinId: 'neg', color: 'black' },
  ];

  const sim = solveCircuit([bat, relay, motor], wires, true);
  assert.equal(sim.components['rel'].relayEnergized, true);
  assert.equal(sim.components['mtr'].active, true);
});

test('Pixel Screen lights through a 220 ohm resistor with no alert', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = 220;
  const screen = createComponentInstance('pixel_screen', 'screen', 4, 0);

  const wires: WireInstance[] = [
    { id: 'w1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'r1', toPinId: 'a', color: 'red' },
    { id: 'w2', fromCompId: 'r1', fromPinId: 'b', toCompId: 'screen', toPinId: 'pos', color: 'yellow' },
    { id: 'w3', fromCompId: 'screen', fromPinId: 'neg', toCompId: 'bat', toPinId: 'neg', color: 'black' },
  ];

  const sim = solveCircuit([bat, r1, screen], wires, true);
  assert.equal(sim.components['screen'].active, true);
  assert.equal(screen.burned, false);
  assert.equal(sim.overVoltageAlert, null);
  assert.ok(sim.components['screen'].intensity > 0);
});

test('Pixel Screen burns when 9V is wired straight across it without a resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const screen = createComponentInstance('pixel_screen', 'screen', 2, 0);

  const wires: WireInstance[] = [
    { id: 'w1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'screen', toPinId: 'pos', color: 'red' },
    { id: 'w2', fromCompId: 'screen', fromPinId: 'neg', toCompId: 'bat', toPinId: 'neg', color: 'black' },
  ];

  const sim = solveCircuit([bat, screen], wires, true);
  assert.equal(screen.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('screen'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

/** 9V battery, a 220 ohm resistor feeding the screen (+), a switch from the battery to each chosen Pick pin */
function pictureCircuit(
  picks: Array<{ pin: string; on: boolean }>,
  withResistor = true,
  screenType: 'picture_screen' | 'monitor_16_9' = 'picture_screen'
) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const screen = createComponentInstance(screenType, 'screen', 4, 0);
  const comps = [bat, screen];
  const wires: WireInstance[] = [];
  if (withResistor) {
    const r1 = createComponentInstance('resistor', 'r1', 2, 0);
    r1.resistance = 220;
    comps.push(r1);
    wires.push({ id: 'wr1', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'r1', toPinId: 'a', color: 'red' });
    wires.push({ id: 'wr2', fromCompId: 'r1', fromPinId: 'b', toCompId: 'screen', toPinId: 'pos', color: 'yellow' });
  } else {
    wires.push({ id: 'wr2', fromCompId: 'bat', fromPinId: 'pos', toCompId: 'screen', toPinId: 'pos', color: 'red' });
  }
  wires.push({ id: 'wn', fromCompId: 'screen', fromPinId: 'neg', toCompId: 'bat', toPinId: 'neg', color: 'black' });
  picks.forEach((pick, i) => {
    const sw = createComponentInstance('switch_spst', `sw${i}`, -2, i);
    sw.switchOn = pick.on;
    comps.push(sw);
    wires.push({ id: `wsi${i}`, fromCompId: 'bat', fromPinId: 'pos', toCompId: sw.id, toPinId: 'in', color: 'red' });
    wires.push({ id: `wso${i}`, fromCompId: sw.id, fromPinId: 'out', toCompId: 'screen', toPinId: pick.pin, color: 'blue' });
  });
  return { comps, wires, screen };
}

test('Picture Screen shows the picture of each Pick pin that gets power', () => {
  const pins = ['pick1', 'pick2', 'pick3', 'pick4'];
  pins.forEach((pin, i) => {
    const { comps, wires, screen } = pictureCircuit([{ pin, on: true }]);
    const sim = solveCircuit(comps, wires, true);
    assert.equal(sim.components['screen'].pictureShown, i, `${pin} should show picture ${i}`);
    assert.equal(sim.components['screen'].active, true);
    assert.equal(screen.burned, false);
    assert.equal(sim.overVoltageAlert, null);
  });
});

test('Picture Screen stays dark with every switch off and raises no alert', () => {
  const { comps, wires, screen } = pictureCircuit([
    { pin: 'pick1', on: false },
    { pin: 'pick2', on: false },
  ]);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(sim.components['screen'].pictureShown, -1);
  assert.equal(sim.components['screen'].active, false);
  assert.equal(screen.burned, false);
  assert.equal(sim.overVoltageAlert, null);
});

test('Picture Screen shows the lowest-numbered picked picture when several switches are on', () => {
  const { comps, wires } = pictureCircuit([
    { pin: 'pick3', on: true },
    { pin: 'pick4', on: true },
  ]);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(sim.components['screen'].pictureShown, 2);
});

test('Picture Screen burns when a picture is chosen and 9V goes straight across it', () => {
  const { comps, wires, screen } = pictureCircuit([{ pin: 'pick1', on: true }], false);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(screen.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('screen'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

test('Monitor 16:9 shows the same picture as the Picture Screen for each Pick pin', () => {
  const pins = ['pick1', 'pick2', 'pick3', 'pick4'];
  pins.forEach((pin, i) => {
    const { comps, wires, screen } = pictureCircuit([{ pin, on: true }], true, 'monitor_16_9');
    const sim = solveCircuit(comps, wires, true);
    assert.equal(sim.components['screen'].pictureShown, i, `${pin} should show picture ${i}`);
    assert.equal(sim.components['screen'].active, true);
    assert.equal(screen.burned, false);
    assert.equal(sim.overVoltageAlert, null);
  });
});

test('Monitor 16:9 stays dark with every switch off and raises no alert', () => {
  const { comps, wires, screen } = pictureCircuit(
    [
      { pin: 'pick1', on: false },
      { pin: 'pick3', on: false },
    ],
    true,
    'monitor_16_9'
  );
  const sim = solveCircuit(comps, wires, true);
  assert.equal(sim.components['screen'].pictureShown, -1);
  assert.equal(sim.components['screen'].active, false);
  assert.equal(screen.burned, false);
  assert.equal(sim.overVoltageAlert, null);
});

test('Monitor 16:9 shows the lowest-numbered picked picture when several switches are on', () => {
  const { comps, wires } = pictureCircuit(
    [
      { pin: 'pick2', on: true },
      { pin: 'pick4', on: true },
    ],
    true,
    'monitor_16_9'
  );
  const sim = solveCircuit(comps, wires, true);
  assert.equal(sim.components['screen'].pictureShown, 1);
});

test('Monitor 16:9 burns when a picture is chosen and 9V goes straight across it', () => {
  const { comps, wires, screen } = pictureCircuit([{ pin: 'pick1', on: true }], false, 'monitor_16_9');
  const sim = solveCircuit(comps, wires, true);
  assert.equal(screen.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('screen'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

test('Monitor 16:9 and Picture Screen on the same Pick switches show the same picture', () => {
  const picks = [{ pin: 'pick3', on: true }];
  const monitor = pictureCircuit(picks, true, 'monitor_16_9');
  const screen = pictureCircuit(picks, true, 'picture_screen');
  const monitorSim = solveCircuit(monitor.comps, monitor.wires, true);
  const screenSim = solveCircuit(screen.comps, screen.wires, true);
  assert.equal(monitorSim.components['screen'].pictureShown, 2);
  assert.equal(screenSim.components['screen'].pictureShown, 2);
});

test('Challenge Mode includes 50+ levels and Challenge #3 passes with DPDT preset', () => {
  assert.ok(CHALLENGES.length >= 50, `Expected >= 50 challenges, got ${CHALLENGES.length}`);
  const ch3 = CHALLENGES.find((c) => c.id === 3)!;
  const dpdtPreset = CIRCUIT_PRESETS.find((p) => p.id === 'dpdt_reverser')!;
  const comps = dpdtPreset.components.map((c) => ({ ...c }));
  const sim = solveCircuit(comps, dpdtPreset.wires, true);
  const result = ch3.evaluate(comps, dpdtPreset.wires, sim);
  assert.equal(result.passed, true, result.issues.join('; '));
});

function diodeLinkWire(id: string, fromCompId: string, fromPinId: string, toCompId: string, toPinId: string): WireInstance {
  return { id, fromCompId, fromPinId, toCompId, toPinId, color: 'red' };
}

/** Battery (9V) -> resistor -> diode, forward (+ to anode) or reversed (cathode toward the battery) */
function siliconDiodeLoop(forward: boolean) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = 220;
  const d1 = createComponentInstance('diode', 'd1', 4, 0);
  const comps = [bat, r1, d1];
  const wires: WireInstance[] = forward
    ? [
        diodeLinkWire('a1', 'bat', 'pos', 'r1', 'a'),
        diodeLinkWire('a2', 'r1', 'b', 'd1', 'pos'),
        diodeLinkWire('a3', 'd1', 'neg', 'bat', 'neg'),
      ]
    : [
        diodeLinkWire('a1', 'bat', 'pos', 'r1', 'a'),
        diodeLinkWire('a2', 'r1', 'b', 'd1', 'neg'),
        diodeLinkWire('a3', 'd1', 'pos', 'bat', 'neg'),
      ];
  return { comps, wires, diode: d1 };
}

test('Silicon Diode passes current forward with about 0.7V drop', () => {
  const { comps, wires, diode } = siliconDiodeLoop(true);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['d1'];
  assert.equal(diode.burned, false);
  assert.equal(out.active, true);
  assert.equal(out.direction, 1);
  assert.ok(Math.abs(out.voltageDrop - 0.7) < 0.05, `forward drop ${out.voltageDrop}`);
  assert.ok(out.current > 0.03 && out.current < 0.045, `forward current ${out.current}`);
});

test('Silicon Diode blocks current when reversed and is not burned', () => {
  const { comps, wires, diode } = siliconDiodeLoop(false);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['d1'];
  assert.equal(diode.burned, false);
  assert.equal(sim.newlyBurnedIds.includes('d1'), false);
  assert.ok(Math.abs(out.current) < 0.0001, `reverse current ${out.current}`);
  assert.equal(out.active, false);
});

test('Silicon Diode burns when 9V goes straight across it with no resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const d1 = createComponentInstance('diode', 'd1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('b1', 'bat', 'pos', 'd1', 'pos'),
    diodeLinkWire('b2', 'd1', 'neg', 'bat', 'neg'),
  ];
  const sim = solveCircuit([bat, d1], wires, true);
  assert.equal(d1.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('d1'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

/** Battery (9V) -> resistor -> zener, forward (anode toward battery +) or reversed (cathode toward battery +) */
function zenerLoop(forward: boolean) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = 220;
  const z1 = createComponentInstance('zener_diode', 'z1', 4, 0);
  const comps = [bat, r1, z1];
  const wires: WireInstance[] = forward
    ? [
        diodeLinkWire('z1a', 'bat', 'pos', 'r1', 'a'),
        diodeLinkWire('z1b', 'r1', 'b', 'z1', 'pos'),
        diodeLinkWire('z1c', 'z1', 'neg', 'bat', 'neg'),
      ]
    : [
        diodeLinkWire('z1a', 'bat', 'pos', 'r1', 'a'),
        diodeLinkWire('z1b', 'r1', 'b', 'z1', 'neg'),
        diodeLinkWire('z1c', 'z1', 'pos', 'bat', 'neg'),
      ];
  return { comps, wires, zener: z1 };
}

test('Zener Diode (5.1V) conducts forward like a diode with about 0.7V drop', () => {
  const { comps, wires, zener } = zenerLoop(true);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['z1'];
  assert.equal(zener.burned, false);
  assert.equal(out.active, true);
  assert.equal(out.direction, 1);
  assert.ok(Math.abs(out.voltageDrop - 0.7) < 0.05, `forward drop ${out.voltageDrop}`);
});

test('Zener Diode (5.1V) holds about 5.1V when reversed and is not burned', () => {
  const { comps, wires, zener } = zenerLoop(false);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['z1'];
  assert.equal(zener.burned, false);
  assert.equal(sim.newlyBurnedIds.includes('z1'), false);
  assert.ok(Math.abs(Math.abs(out.voltageDrop) - 5.1) < 0.1, `breakdown drop ${out.voltageDrop}`);
  assert.ok(Math.abs(Math.abs(out.current) - 0.0177) < 0.002, `breakdown current ${out.current}`);
  assert.equal(out.active, true);
});

test('Zener Diode (5.1V) burns when 9V goes straight across it reversed with no resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const z1 = createComponentInstance('zener_diode', 'z1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('zb1', 'bat', 'pos', 'z1', 'neg'),
    diodeLinkWire('zb2', 'z1', 'pos', 'bat', 'neg'),
  ];
  const sim = solveCircuit([bat, z1], wires, true);
  assert.equal(z1.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('z1'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

/** Battery (9V) -> fuse -> resistor (value set by caller), all in one loop */
function fuseLoop(resistance: number) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const f1 = createComponentInstance('fuse', 'f1', 2, 0);
  const r1 = createComponentInstance('resistor', 'r1', 4, 0);
  r1.resistance = resistance;
  const comps = [bat, f1, r1];
  const wires: WireInstance[] = [
    diodeLinkWire('f1a', 'bat', 'pos', 'f1', 'in'),
    diodeLinkWire('f1b', 'f1', 'out', 'r1', 'a'),
    diodeLinkWire('f1c', 'r1', 'b', 'bat', 'neg'),
  ];
  return { comps, wires, fuse: f1, load: r1 };
}

test('Glass Fuse (1A) carries a normal 40mA with almost no drop and does not blow', () => {
  const { comps, wires, fuse } = fuseLoop(220);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['f1'];
  assert.equal(fuse.burned, false);
  assert.equal(sim.newlyBurnedIds.includes('f1'), false);
  assert.ok(out.current > 0.03 && out.current < 0.05, `normal current ${out.current}`);
  assert.ok(Math.abs(out.voltageDrop) < 0.05, `fuse drop ${out.voltageDrop}`);
});

test('Glass Fuse (1A) blows above 1A, shows a fuse alert, and stays open afterwards', () => {
  const { comps, wires, fuse, load } = fuseLoop(1);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(fuse.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('f1'));
  assert.match(sim.overVoltageAlert ?? '', /FUSE BLOWN/);
  // Even with the load swapped back to a safe value, the blown fuse keeps the circuit open
  load.resistance = 220;
  const after = solveCircuit(comps, wires, true);
  assert.equal(fuse.burned, true);
  assert.ok(Math.abs(after.components['r1'].current) < 0.0001, `after blow current ${after.components['r1'].current}`);
});

/** Battery -> series resistor -> varistor (or reversed polarity) */
function varistorLoop(batteryVolts: number, resistance: number, reversed = false) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = batteryVolts;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = resistance;
  const v1 = createComponentInstance('varistor', 'v1', 4, 0);
  const wires: WireInstance[] = reversed
    ? [
        diodeLinkWire('vb1', 'bat', 'pos', 'v1', 'b'),
        diodeLinkWire('vb2', 'v1', 'a', 'r1', 'a'),
        diodeLinkWire('vb3', 'r1', 'b', 'bat', 'neg'),
      ]
    : [
        diodeLinkWire('vb1', 'bat', 'pos', 'r1', 'a'),
        diodeLinkWire('vb2', 'r1', 'b', 'v1', 'a'),
        diodeLinkWire('vb3', 'v1', 'b', 'bat', 'neg'),
      ];
  return { comps: [bat, r1, v1], wires, varistor: v1 };
}

test('Varistor stays off at a normal 9V: almost no current and it does not burn', () => {
  const { comps, wires, varistor } = varistorLoop(9, 220);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(varistor.burned, false);
  assert.equal(sim.newlyBurnedIds.includes('v1'), false);
  assert.ok(Math.abs(sim.components['v1'].current) < 0.001, `leak ${sim.components['v1'].current}`);
});

test('Varistor clamps a 30V surge to about 12V and survives (forward)', () => {
  const { comps, wires, varistor } = varistorLoop(30, 10000);
  const sim = solveCircuit(comps, wires, true);
  const drop = Math.abs(sim.components['v1'].voltageDrop);
  assert.ok(drop > 11 && drop < 13, `clamp voltage ${drop}`);
  assert.equal(varistor.burned, false);
  assert.ok(Math.abs(sim.components['v1'].current) < 0.005, `surge current ${sim.components['v1'].current}`);
});

test('Varistor clamps a reversed 30V surge to about 12V and survives', () => {
  const { comps, wires, varistor } = varistorLoop(30, 10000, true);
  const sim = solveCircuit(comps, wires, true);
  const drop = Math.abs(sim.components['v1'].voltageDrop);
  assert.ok(drop > 11 && drop < 13, `clamp voltage ${drop}`);
  assert.equal(varistor.burned, false);
});

test('Varistor burns when a 30V surge hits it with no series resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 30;
  const v1 = createComponentInstance('varistor', 'v1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('vb1', 'bat', 'pos', 'v1', 'a'),
    diodeLinkWire('vb3', 'v1', 'b', 'bat', 'neg'),
  ];
  const sim = solveCircuit([bat, v1], wires, true);
  const varistor = v1;
  assert.equal(varistor.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('v1'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

/** Battery -> resistor -> IR LED, all in one loop (battery voltage set by caller) */
function irLedLoop(batteryVolts: number, resistance: number) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = batteryVolts;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = resistance;
  const ir1 = createComponentInstance('ir_led', 'ir1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('ib1', 'bat', 'pos', 'r1', 'a'),
    diodeLinkWire('ib2', 'r1', 'b', 'ir1', 'pos'),
    diodeLinkWire('ib3', 'ir1', 'neg', 'bat', 'neg'),
  ];
  return { comps: [bat, r1, ir1], wires, irLed: ir1 };
}

test('IR LED lights with a resistor on 9V, drops about 1.3V and does not burn', () => {
  const { comps, wires, irLed } = irLedLoop(9, 220);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['ir1'];
  assert.equal(irLed.burned, false);
  assert.equal(out.active, true);
  assert.ok(out.voltageDrop > 1.2 && out.voltageDrop < 1.4, `IR drop ${out.voltageDrop}`);
  assert.ok(out.current > 0.02 && out.current < 0.05, `IR current ${out.current}`);
});

test('IR LED burns when 9V goes straight across it with no resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const ir1 = createComponentInstance('ir_led', 'ir1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('ib1', 'bat', 'pos', 'ir1', 'pos'),
    diodeLinkWire('ib2', 'ir1', 'neg', 'bat', 'neg'),
  ];
  const sim = solveCircuit([bat, ir1], wires, true);
  assert.equal(ir1.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('ir1'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

test('IR LED burns when 9V is put on it in reverse', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const r1 = createComponentInstance('resistor', 'r1', 2, 0);
  r1.resistance = 220;
  const ir1 = createComponentInstance('ir_led', 'ir1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('ib1', 'bat', 'pos', 'r1', 'a'),
    diodeLinkWire('ib2', 'r1', 'b', 'ir1', 'neg'),
    diodeLinkWire('ib3', 'ir1', 'pos', 'bat', 'neg'),
  ];
  solveCircuit([bat, r1, ir1], wires, true);
  assert.equal(ir1.burned, true);
});

/** Battery -> photodiode (reverse, light set by caller) -> resistor -> battery; or forward when `forward` */
function photodiodeLoop(light: number, batteryVolts: number, forward = false) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = batteryVolts;
  const pd = createComponentInstance('photodiode', 'pd1', 2, 0);
  pd.sensorValue = light;
  const r1 = createComponentInstance('resistor', 'r1', 4, 0);
  r1.resistance = 220;
  const wires: WireInstance[] = forward
    ? [
        diodeLinkWire('pb1', 'bat', 'pos', 'pd1', 'pos'),
        diodeLinkWire('pb2', 'pd1', 'neg', 'r1', 'a'),
        diodeLinkWire('pb3', 'r1', 'b', 'bat', 'neg'),
      ]
    : [
        diodeLinkWire('pb1', 'bat', 'pos', 'pd1', 'neg'),
        diodeLinkWire('pb2', 'pd1', 'pos', 'r1', 'a'),
        diodeLinkWire('pb3', 'r1', 'b', 'bat', 'neg'),
      ];
  return { comps: [bat, pd, r1], wires, photo: pd };
}

test('Photodiode in the dark (reverse) lets almost no current through', () => {
  const { comps, wires, photo } = photodiodeLoop(0, 9);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(photo.burned, false);
  assert.ok(Math.abs(sim.components['pd1'].current) < 0.0001, `dark current ${sim.components['pd1'].current}`);
});

test('Photodiode in bright light (reverse) passes more current, and more than in dim light', () => {
  const bright = photodiodeLoop(1, 9);
  const brightSim = solveCircuit(bright.comps, bright.wires, true);
  const dim = photodiodeLoop(0.5, 9);
  const dimSim = solveCircuit(dim.comps, dim.wires, true);
  const iBright = Math.abs(brightSim.components['pd1'].current);
  const iDim = Math.abs(dimSim.components['pd1'].current);
  assert.equal(bright.photo.burned, false);
  assert.ok(iBright > 0.005 && iBright < 0.01, `bright current ${iBright}`);
  assert.ok(iBright > iDim, `bright ${iBright} should beat dim ${iDim}`);
});

test('Photodiode forward with a resistor works like a diode (about 0.7V drop) and does not burn', () => {
  const { comps, wires, photo } = photodiodeLoop(0.75, 9, true);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['pd1'];
  assert.equal(photo.burned, false);
  assert.ok(out.voltageDrop > 0.6 && out.voltageDrop < 0.8, `forward drop ${out.voltageDrop}`);
});

test('Photodiode burns when 9V goes straight across it forward with no resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const pd = createComponentInstance('photodiode', 'pd1', 2, 0);
  pd.sensorValue = 0.75;
  const wires: WireInstance[] = [
    diodeLinkWire('pb1', 'bat', 'pos', 'pd1', 'pos'),
    diodeLinkWire('pb2', 'pd1', 'neg', 'bat', 'neg'),
  ];
  const sim = solveCircuit([bat, pd], wires, true);
  assert.equal(pd.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('pd1'));
});

/** Battery -> one resistor per colour -> RGB LED colour legs; common leg goes back to battery (-) */
function rgbLedLoop(colours: Array<'red' | 'green' | 'blue'>, resistance: number, batteryVolts = 9) {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = batteryVolts;
  const rgb = createComponentInstance('rgb_led', 'rgb1', 6, 0);
  const comps = [bat, rgb];
  const wires: WireInstance[] = [];
  colours.forEach((colour, i) => {
    const r = createComponentInstance('resistor', `r_${colour}`, 2, i);
    r.resistance = resistance;
    comps.push(r);
    wires.push(diodeLinkWire(`rw_in_${colour}`, 'bat', 'pos', `r_${colour}`, 'a'));
    wires.push(diodeLinkWire(`rw_out_${colour}`, `r_${colour}`, 'b', 'rgb1', colour));
  });
  wires.push(diodeLinkWire('rw_common', 'rgb1', 'common', 'bat', 'neg'));
  return { comps, wires, rgb };
}

test('RGB LED red colour lights on 9V with a 470 ohm resistor and does not burn', () => {
  const { comps, wires, rgb } = rgbLedLoop(['red'], 470);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['rgb1'];
  assert.equal(rgb.burned, false);
  assert.equal(out.active, true);
  assert.ok(out.voltageDrop > 1.5 && out.voltageDrop < 2.2, `red drop ${out.voltageDrop}`);
  assert.ok(out.current > 0.01 && out.current < 0.02, `red current ${out.current}`);
});

test('RGB LED mixes all three colours on 9V with 470 ohm each and does not burn', () => {
  const { comps, wires, rgb } = rgbLedLoop(['red', 'green', 'blue'], 470);
  const sim = solveCircuit(comps, wires, true);
  const out = sim.components['rgb1'];
  assert.equal(rgb.burned, false);
  assert.equal(out.active, true);
  assert.ok(out.current > 0.035 && out.current < 0.05, `total current ${out.current}`);
});

test('RGB LED burns when one colour gets too much current (100 ohm on 9V)', () => {
  const { comps, wires, rgb } = rgbLedLoop(['green'], 100);
  const sim = solveCircuit(comps, wires, true);
  assert.equal(rgb.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('rgb1'));
  assert.match(rgb.burnReason ?? '', /Over-current/);
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

test('RGB LED burns when 9V goes straight onto a colour leg with no resistor', () => {
  const bat = createComponentInstance('battery_car', 'bat', 0, 0);
  bat.voltage = 9;
  const rgb = createComponentInstance('rgb_led', 'rgb1', 4, 0);
  const wires: WireInstance[] = [
    diodeLinkWire('rd1', 'bat', 'pos', 'rgb1', 'red'),
    diodeLinkWire('rd2', 'rgb1', 'common', 'bat', 'neg'),
  ];
  const sim = solveCircuit([bat, rgb], wires, true);
  assert.equal(rgb.burned, true);
  assert.ok(sim.newlyBurnedIds.includes('rgb1'));
  assert.match(sim.overVoltageAlert ?? '', /OVER VOLTAGE/i);
});

test('RGB LED burns when 9V is put on a colour leg in reverse', () => {
  const { comps, wires, rgb } = rgbLedLoop(['blue'], 470);
  // Flip the colour leg and the common leg so the battery pushes backwards through the blue die
  const flipped = wires.map((w) => {
    if (w.id === 'rw_out_blue') return diodeLinkWire('rw_out_blue', 'r_blue', 'b', 'rgb1', 'common');
    if (w.id === 'rw_common') return diodeLinkWire('rw_common', 'rgb1', 'blue', 'bat', 'neg');
    return w;
  });
  solveCircuit(comps, flipped, true);
  assert.equal(rgb.burned, true);
});
