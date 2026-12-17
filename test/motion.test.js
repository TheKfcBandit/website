import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initMotion, createSway, toScreen, orientationMatrix, turnBetween } from '../js/motion.js';

function fakeWindow({ permission } = {}) {
  const listeners = {};
  let frames = [], clock = 0;
  const win = {
    screen: { orientation: { angle: 0 } },
    performance: { now: () => clock },
    addEventListener(name, fn) { (listeners[name] ??= new Set()).add(fn); },
    removeEventListener(name, fn) { listeners[name]?.delete(fn); },
    requestAnimationFrame(fn) { frames.push(fn); return frames.length; },
    emit(name, e = {}) { for (const fn of [...(listeners[name] ?? [])]) fn(e); },
    run(ms) {
      for (const end = clock + ms; clock < end;) {
        clock += 1000 / 60;
        const due = frames; frames = []; due.forEach(fn => fn(clock));
      }
    },
    get idle() { return frames.length === 0; },
    listening: name => (listeners[name]?.size ?? 0) > 0,
    DeviceOrientationEvent: class {},
    DeviceMotionEvent: class {},
  };
  if (permission) {
    win.DeviceOrientationEvent.requestPermission = async () => permission;
    win.DeviceMotionEvent.requestPermission = async () => permission;
  }
  return win;
}

// Turn the phone by `deg` over `frames` frames about one axis, then hold; returns every output.
function sweep(axis, deg, frames = 10, total = 400) {
  const s = createSway(), out = [];
  for (let i = 0; i < total; i++) {
    const d = i < frames ? deg / frames : 0;
    s.turn(axis === 'pitch' ? d : 0, axis === 'roll' ? d : 0, axis === 'twist' ? d : 0);
    out.push(s.step(1 / 60));
  }
  return { s, out };
}

test('turning the phone leaves the card lagging behind, then it eases back without rebounding', () => {
  const { s, out } = sweep('pitch', 20); // top of the phone tips toward you
  const rx = out.map(o => o.rx);
  assert.ok(Math.max(...rx) > 3, 'the card keeps pointing where it was, so its top tips away');
  assert.ok(Math.min(...rx) > -0.01, 'it never swings past centre');
  assert.ok(Math.abs(rx.at(-1)) < 0.05);
  assert.equal(s.moving, false);
});

test('rolling the phone right swings the card the other way', () => {
  const ry = sweep('roll', 20).out.map(o => o.ry);
  assert.ok(Math.min(...ry) < -3, 'its right edge comes toward you');
  assert.ok(Math.max(...ry) < 0.01);
});

test('twisting the phone spins the card a little the other way', () => {
  const rz = sweep('twist', 20).out.map(o => o.rz); // counter-clockwise twist
  assert.ok(Math.max(...rz) > 1 && Math.max(...rz) < 5);
  assert.ok(Math.min(...rz) > -0.01);
});

test('resistance grows toward the edges instead of snapping to them', () => {
  const peak = deg => Math.max(...sweep('roll', deg, 12, 300).out.map(o => Math.abs(o.ry)));
  const small = peak(5), medium = peak(20), large = peak(90);
  assert.ok(small > 0.5, `small turns still float, got ${small}`);
  assert.ok(medium / 20 < small / 5, 'bigger turns meet more resistance');
  assert.ok(large < 10, `the limit is approached, not hit, got ${large}`);
});

test('pushing the phone sideways leaves the card behind, within limits', () => {
  const s = createSway();
  s.accelerate(4, 0); // phone accelerates to the right
  let x = 0;
  for (let i = 0; i < 6; i++) x = s.step(1 / 60).dx;
  assert.ok(x < -1, `card drifts left on screen, got ${x}`);
  s.accelerate(0, 30);
  for (let i = 0; i < 30; i++) assert.ok(Math.abs(s.step(1 / 60).dy) < 20);
  s.accelerate(0, 0);
  for (let i = 0; i < 600; i++) s.step(1 / 60);
  assert.equal(s.moving, false);
});

test('turns are read from whole orientations, so the upright position does not shake', () => {
  const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.05);
  assert.ok(close(turnBetween(orientationMatrix(0, 40, 0), orientationMatrix(0, 42, 0)), [2, 0, 0]));
  assert.ok(close(turnBetween(orientationMatrix(0, 40, 0), orientationMatrix(0, 40, 2)), [0, 2, 0]));
  assert.ok(close(turnBetween(orientationMatrix(0, 0, 0), orientationMatrix(2, 0, 0)), [0, 0, 2]));
  // Upright, the sensor can trade alpha for gamma: a large swing in the angles, but no real turn.
  assert.ok(close(turnBetween(orientationMatrix(0, 89.9, 0), orientationMatrix(20, 89.9, -20)), [0, 0, 0]));
});

test('device axes follow the screen rotation', () => {
  assert.deepEqual(toScreen(1, 2, 0), [1, 2]);
  assert.deepEqual(toScreen(1, 2, 90), [-2, 1]);
  assert.deepEqual(toScreen(1, 2, -90), [2, -1]);
  assert.deepEqual(toScreen(1, 2, 180), [-1, -2]);
});

test('events animate the card and the loop stops once it settles', () => {
  const win = fakeWindow(), sways = [];
  initMotion({ target: win, onSway: (...a) => sways.push(a) });
  win.emit('deviceorientation', { alpha: 0, beta: 30, gamma: 0 });
  win.emit('deviceorientation', { alpha: 0, beta: 30, gamma: 0 });
  for (let b = 32; b <= 50; b += 2) { win.emit('deviceorientation', { alpha: 0, beta: b, gamma: 0 }); win.run(17); }
  win.emit('devicemotion', { acceleration: { x: 3, y: 0, z: 0 } });
  win.run(100);
  assert.ok(Math.max(...sways.map(s => s[0])) > 3, 'leans');
  assert.ok(Math.max(...sways.map(s => Math.abs(s[3]))) > 0.5, 'shifts');
  assert.ok(Math.max(...sways.map(s => Math.abs(s[1]))) < 0.01, 'a pure tilt does not roll');
  win.run(10000);
  assert.ok(win.idle, 'no frames requested at rest');
  assert.ok(sways.at(-1).every(v => Math.abs(v) < 0.1));
});

test('a sensor jump is ignored', () => {
  const win = fakeWindow(), sways = [];
  initMotion({ target: win, onSway: (...a) => sways.push(a) });
  win.emit('deviceorientation', { alpha: 0, beta: 30, gamma: 0 });
  win.emit('deviceorientation', { alpha: 170, beta: 30, gamma: 0 });
  win.run(100);
  assert.equal(sways.length, 0);
});

test('while disabled the card stays still', () => {
  const win = fakeWindow(), sways = [];
  initMotion({ target: win, enabled: () => false, onSway: (...a) => sways.push(a) });
  win.emit('deviceorientation', { alpha: 0, beta: 10, gamma: 10 });
  win.emit('deviceorientation', { alpha: 0, beta: 20, gamma: 10 });
  win.emit('deviceorientation', { beta: null, gamma: null });
  win.run(100);
  assert.ok(sways.every(s => s.every(v => v === 0)));
});

test('iOS asks for motion access on the first tap', async () => {
  const win = fakeWindow({ permission: 'granted' });
  initMotion({ target: win, onSway() {} });
  assert.equal(win.listening('deviceorientation'), false);
  win.emit('touchend');
  await new Promise(r => setTimeout(r));
  assert.equal(win.listening('deviceorientation'), true);
  assert.equal(win.listening('devicemotion'), true);
  assert.equal(win.listening('touchend'), false);
});

test('a denied request leaves the card alone', async () => {
  const win = fakeWindow({ permission: 'denied' });
  initMotion({ target: win, onSway() {} });
  win.emit('touchend');
  await new Promise(r => setTimeout(r));
  assert.equal(win.listening('deviceorientation'), false);
});

test('browsers without orientation support are skipped', () => {
  assert.equal(initMotion({ target: { addEventListener() {} }, onSway() {} }), null);
});
