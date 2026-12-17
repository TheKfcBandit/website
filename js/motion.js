// Make the card drag behind the phone, as if it were floating in oil: when the
// phone turns, twists or moves, the card lags behind and eases back without rebounding.

// Springs are overdamped (no bounce) and stiffen sharply as they stretch (reach: where
// the resistance has tripled); what is shown follows the motion up to half its limit,
// then is squeezed hard, so small motions float freely but the edges are hard to reach.
const TURN = { stiffness: 9, damping: 7.5, reach: 6, gain: 0.4, max: 10 };    // lean, degrees
const TWIST = { stiffness: 9, damping: 7.5, reach: 6, gain: 0.15, max: 2 };   // in-plane spin, degrees
const SHIFT = { stiffness: 16, damping: 9, reach: 14, push: 140, max: 20 };    // offset, px
const STEP = 1 / 120;
const GLITCH = 25; // degrees in one reading: a sensor jump, not a real turn

const RAD = Math.PI / 180;
const resist = (x, reach) => {
  const u = (x / reach) ** 2;
  return x * (1 + u + u * u);
};
const ease = (v, max) => {
  const knee = max / 2, a = Math.abs(v);
  if (a <= knee) return v;
  return Math.sign(v) * (knee + (max - knee) * Math.tanh((a - knee) / (max - knee) / 2.5));
};

// Device x/y onto the screen as it is currently rotated. Returns [right, up].
export function toScreen(x, y, angle) {
  switch (((angle % 360) + 360) % 360) {
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
    default: return [x, y];
  }
}

// Device-to-world rotation for deviceorientation angles (Z-X'-Y'').
export function orientationMatrix(alpha, beta, gamma) {
  const [ca, sa] = [Math.cos(alpha * RAD), Math.sin(alpha * RAD)];
  const [cb, sb] = [Math.cos(beta * RAD), Math.sin(beta * RAD)];
  const [cg, sg] = [Math.cos(gamma * RAD), Math.sin(gamma * RAD)];
  return [
    ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg,
    sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg,
    -cb * sg, sb, cb * cg,
  ];
}

// How far the phone turned between two readings, about its own x, y and z axes, in degrees,
// or null for a turn too large to be real motion. Working from whole rotations avoids the
// Euler angles' wild swings when the phone is upright.
export function turnBetween(a, b) {
  // d = aᵀ·b, the turn expressed in the phone's earlier frame.
  const d = (i, j) => a[i] * b[j] + a[3 + i] * b[3 + j] + a[6 + i] * b[6 + j];
  if ((d(0, 0) + d(1, 1) + d(2, 2) - 1) / 2 < Math.cos(GLITCH * RAD)) return null;
  return [
    (d(2, 1) - d(1, 2)) / 2 / RAD,
    (d(0, 2) - d(2, 0)) / 2 / RAD,
    (d(1, 0) - d(0, 1)) / 2 / RAD,
  ];
}

// Damping rises with the spring's local stiffness, so it stays overdamped even when stretched.
const thick = (x, reach) => {
  const u = (x / reach) ** 2;
  return Math.sqrt(1 + 3 * u + 5 * u * u);
};

function spring(s, target, c, h) {
  const gap = target - s.x;
  s.v += (resist(gap, c.reach) * c.stiffness - s.v * c.damping * thick(gap, c.reach)) * h;
  s.x += s.v * h;
}

export function createSway() {
  // The phone's turns, summed, and the card's, following on springs; the gap is the lag.
  let phone, card, shift, accel;
  const reset = () => {
    phone = { pitch: 0, roll: 0, twist: 0 };
    card = { pitch: { x: 0, v: 0 }, roll: { x: 0, v: 0 }, twist: { x: 0, v: 0 } };
    shift = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };
    accel = [0, 0];
  };
  reset();

  return {
    // Turns about the screen's right, up and out-of-screen axes, in degrees.
    turn(pitch, roll, twist) {
      phone.pitch += pitch;
      phone.roll += roll;
      phone.twist += twist;
    },
    accelerate(right, up) {
      accel = [right, up];
    },
    reset,
    step(dt) {
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= STEP) {
        const h = Math.min(STEP, left);
        spring(card.pitch, phone.pitch, TURN, h);
        spring(card.roll, phone.roll, TURN, h);
        spring(card.twist, phone.twist, TWIST, h);
        // A mass on a spring inside the phone: pushing the phone one way leaves the card behind.
        for (const [s, a] of [[shift.x, accel[0]], [shift.y, accel[1]]]) {
          s.v += (-resist(s.x, SHIFT.reach) * SHIFT.stiffness - s.v * SHIFT.damping * thick(s.x, SHIFT.reach) - a * SHIFT.push) * h;
          s.x += s.v * h;
        }
      }
      // Keep the sums small; only the gap matters.
      for (const k of ["pitch", "roll", "twist"]) {
        const base = phone[k];
        phone[k] = 0;
        card[k].x -= base;
      }
      return {
        // In the card's setTilt convention: positive rx tips the top away,
        // positive ry the right edge away, positive rz turns it clockwise.
        rx: ease(-card.pitch.x * TURN.gain, TURN.max),
        ry: ease(card.roll.x * TURN.gain, TURN.max),
        rz: ease(-card.twist.x * TWIST.gain, TWIST.max),
        dx: ease(shift.x.x, SHIFT.max),
        dy: ease(-shift.y.x, SHIFT.max),
      };
    },
    get moving() {
      let sum = Math.abs(accel[0]) + Math.abs(accel[1]);
      for (const s of [card.pitch, card.roll, card.twist, shift.x, shift.y]) sum += Math.abs(s.x) + Math.abs(s.v);
      return sum > 0.02;
    },
  };
}

export function initMotion({ onSway, enabled = () => true, target = globalThis }) {
  const Orientation = target.DeviceOrientationEvent;
  if (!Orientation) return null;

  const sway = createSway();
  const now = () => target.performance?.now?.() ?? performance.now();
  let frame = 0;
  let last = 0;
  let listening = false;
  let accelAt = 0;
  let previous = null;

  const angle = () => target.screen?.orientation?.angle ?? target.orientation ?? 0;

  function tick(time) {
    frame = 0;
    if (!enabled()) {
      sway.reset();
      previous = null;
      last = 0;
      onSway(0, 0, 0, 0, 0);
      return;
    }
    // Stale acceleration (events stopped) should not keep pushing the card.
    if (time - accelAt > 200) sway.accelerate(0, 0);
    const { rx, ry, rz, dx, dy } = sway.step(last ? (time - last) / 1000 : 0);
    last = time;
    onSway(rx, ry, rz, dx, dy);
    if (sway.moving) frame = target.requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!frame) frame = target.requestAnimationFrame(tick);
  }

  function orient(e) {
    if (e.beta == null || e.gamma == null) return;
    const m = orientationMatrix(e.alpha ?? 0, e.beta, e.gamma);
    const turned = previous && turnBetween(previous, m);
    if (turned) {
      const [x, y, z] = turned;
      const [right, up] = toScreen(x, y, angle());
      sway.turn(right, up, z);
      wake();
    }
    previous = m;
  }

  function move(e) {
    const a = e.acceleration;
    if (!a || a.x == null || a.y == null) return;
    sway.accelerate(...toScreen(a.x, a.y, angle()));
    accelAt = now();
    wake();
  }

  function listen() {
    if (listening) return;
    listening = true;
    target.addEventListener("deviceorientation", orient);
    target.addEventListener("devicemotion", move);
  }

  const controls = { reset() { sway.reset(); previous = null; } };
  const asks = [Orientation, target.DeviceMotionEvent]
    .filter(E => typeof E?.requestPermission === "function");
  if (asks.length) {
    // iOS only grants motion access from a tap, so ask on the first one.
    const ask = () => {
      target.removeEventListener("touchend", ask, true);
      Promise.all(asks.map(E => E.requestPermission().catch(() => "denied")))
        .then(states => { if (!states.every(s => s === "denied")) listen(); });
    };
    target.addEventListener("touchend", ask, true);
    return controls;
  }
  listen();
  return controls;
}
