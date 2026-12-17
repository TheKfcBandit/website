import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initMotion, createSway, toScreen } from '../js/motion.js';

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

const peak = (sways, i) => Math.max(...sways.map(s => Math.abs(s[i])));

test('turning the phone leaves the card lagging behind, then it springs back', () => {
  const s = createSway();
  s.orient(40, 0);
  assert.ok(Object.values(s.step(0.1)).every(v => v === 0));
  s.orient(60, 0); // top of the phone tips toward you
  const first = s.step(1 / 60);
  assert.ok(first.rx > 5, `the card keeps pointing where it was, got ${first.rx}`);
  let overshoot = 0;
  for (let i = 0; i < 60; i++) overshoot = Math.min(overshoot, s.step(1 / 60).rx);
  assert.ok(overshoot < 0, 'it swings past before settling');
  for (let i = 0; i < 400; i++) s.step(1 / 60);
  assert.ok(Math.abs(s.step(1 / 60).rx) < 0.05);
  assert.equal(s.moving, false);
});

test('rolling the phone right swings the card the other way', () => {
  const s = createSway();
  s.orient(0, 0);
  s.orient(0, 20); // right edge tips away
  assert.ok(s.step(1 / 60).ry < -5, 'its right edge comes toward you');
});

test('pushing the phone sideways leaves the card behind, within limits', () => {
  const s = createSway();
  s.accelerate(4, 0); // phone accelerates to the right
  let x = 0;
  for (let i = 0; i < 6; i++) x = s.step(1 / 60).dx;
  assert.ok(x < -1, `card drifts left on screen, got ${x}`);
  s.accelerate(0, 30);
  for (let i = 0; i < 30; i++) assert.ok(Math.abs(s.step(1 / 60).dy) < 22);
  s.accelerate(0, 0);
  for (let i = 0; i < 600; i++) s.step(1 / 60);
  assert.equal(s.moving, false);
});

test('resistance grows toward the edges instead of snapping to them', () => {
  const peakFor = deg => {
    const s = createSway();
    s.orient(0, 0);
    let peak = 0;
    for (let i = 0; i < 300; i++) {
      s.orient(0, deg * Math.min(1, i / 12));
      peak = Math.max(peak, Math.abs(s.step(1 / 60).ry));
    }
    return peak;
  };
  const small = peakFor(5), medium = peakFor(20), large = peakFor(90);
  assert.ok(small > 0.5, `small turns still float, got ${small}`);
  assert.ok(medium / 20 < small / 5, 'bigger turns meet more resistance');
  assert.ok(large < 9, `the limit is approached, not hit, got ${large}`);
});

test('a sensor wrap near vertical does not fling the card', () => {
  const s = createSway();
  s.orient(0, 175);
  s.orient(0, -175); // 10 degrees, across the wrap
  assert.ok(Math.abs(s.step(1 / 60).ry) < 11);
  const t = createSway();
  t.orient(10, 80);
  t.orient(170, -80); // axes flip as the phone passes upright
  assert.ok(Math.abs(t.step(1 / 60).rx) < 1 && Math.abs(t.step(1 / 60).ry) < 1);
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
  win.emit('deviceorientation', { beta: 30, gamma: 0 });
  win.run(50);
  win.emit('deviceorientation', { beta: 50, gamma: 0 });
  win.emit('devicemotion', { acceleration: { x: 3, y: 0, z: 0 } });
  win.run(100);
  assert.ok(peak(sways, 0) > 5);
  assert.ok(peak(sways, 2) > 1);
  win.run(10000);
  assert.ok(win.idle, 'no frames requested at rest');
  assert.ok(Math.abs(sways.at(-1)[0]) < 0.1 && Math.abs(sways.at(-1)[2]) < 0.1);
});

test('while disabled the card stays still', () => {
  const win = fakeWindow(), sways = [];
  initMotion({ target: win, enabled: () => false, onSway: (...a) => sways.push(a) });
  win.emit('deviceorientation', { beta: 10, gamma: 10 });
  win.emit('deviceorientation', { beta: 50, gamma: 10 });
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
