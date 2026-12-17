import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initMotion } from '../js/motion.js';

function fakeWindow({ permission } = {}) {
  const listeners = {};
  const win = {
    screen: { orientation: { angle: 0 } },
    addEventListener(name, fn) { (listeners[name] ??= new Set()).add(fn); },
    removeEventListener(name, fn) { listeners[name]?.delete(fn); },
    emit(name, e = {}) { for (const fn of [...(listeners[name] ?? [])]) fn(e); },
    listening: name => (listeners[name]?.size ?? 0) > 0,
    DeviceOrientationEvent: class {},
  };
  if (permission) win.DeviceOrientationEvent.requestPermission = async () => permission;
  return win;
}

test('tilting the phone tilts the card relative to how it is held', () => {
  const win = fakeWindow(), tilts = [];
  initMotion({ target: win, onTilt: (x, y) => tilts.push([x, y]) });
  win.emit('deviceorientation', { beta: 40, gamma: 0, timeStamp: 0 });
  assert.deepEqual(tilts.at(-1), [0, 0]);
  win.emit('deviceorientation', { beta: 50, gamma: -10, timeStamp: 16 });
  const [x, y] = tilts.at(-1);
  assert.ok(x > 3 && x < 4.1, `pitch follows beta, got ${x}`);
  assert.ok(y < -3 && y > -4.1, `roll follows gamma, got ${y}`);
});

test('the lean is capped and settles back when a tilt is held', () => {
  const win = fakeWindow(), tilts = [];
  initMotion({ target: win, onTilt: (x, y) => tilts.push([x, y]) });
  win.emit('deviceorientation', { beta: 0, gamma: 0, timeStamp: 0 });
  win.emit('deviceorientation', { beta: 0, gamma: 80, timeStamp: 16 });
  assert.equal(tilts.at(-1)[1], 8);
  for (let t = 32; t < 20000; t += 16) win.emit('deviceorientation', { beta: 0, gamma: 80, timeStamp: t });
  assert.ok(Math.abs(tilts.at(-1)[1]) < 0.1);
});

test('landscape swaps the axes', () => {
  const win = fakeWindow(), tilts = [];
  win.screen.orientation.angle = 90;
  initMotion({ target: win, onTilt: (x, y) => tilts.push([x, y]) });
  win.emit('deviceorientation', { beta: 0, gamma: 0, timeStamp: 0 });
  win.emit('deviceorientation', { beta: 10, gamma: 0, timeStamp: 16 });
  assert.equal(tilts.at(-1)[0], 0);
  assert.ok(tilts.at(-1)[1] > 3);
});

test('nothing moves while disabled or without readings', () => {
  const win = fakeWindow(), tilts = [];
  let on = false;
  initMotion({ target: win, enabled: () => on, onTilt: (x, y) => tilts.push([x, y]) });
  win.emit('deviceorientation', { beta: 10, gamma: 10 });
  win.emit('deviceorientation', { beta: null, gamma: null });
  assert.equal(tilts.length, 0);
  on = true;
  win.emit('deviceorientation', { beta: 10, gamma: 10, timeStamp: 0 });
  assert.deepEqual(tilts, [[0, 0]]);
});

test('iOS asks for motion access on the first tap', async () => {
  const win = fakeWindow({ permission: 'granted' });
  initMotion({ target: win, onTilt() {} });
  assert.equal(win.listening('deviceorientation'), false);
  win.emit('touchend');
  await new Promise(r => setTimeout(r));
  assert.equal(win.listening('deviceorientation'), true);
  assert.equal(win.listening('touchend'), false);
});

test('a denied request leaves the card alone', async () => {
  const win = fakeWindow({ permission: 'denied' });
  initMotion({ target: win, onTilt() {} });
  win.emit('touchend');
  await new Promise(r => setTimeout(r));
  assert.equal(win.listening('deviceorientation'), false);
});

test('browsers without orientation support are skipped', () => {
  assert.equal(initMotion({ target: { addEventListener() {} }, onTilt() {} }), null);
});
