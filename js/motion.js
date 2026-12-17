// Make the card drag behind the phone: it hangs on a soft spring, so when the
// phone turns or moves, the card lags, overshoots a little and settles back.

const TURN = { stiffness: 60, damping: 5, max: 14 };              // card lean, degrees
const SHIFT = { stiffness: 80, damping: 7, max: 28, gain: 450 };  // card offset, px; gain turns m/s² into push
const STEP = 1 / 120;

const clamp = (v, max) => Math.max(-max, Math.min(max, v));

// Device x/y onto the screen as it is currently rotated. Returns [right, up].
export function toScreen(x, y, angle) {
  switch (((angle % 360) + 360) % 360) {
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
    default: return [x, y];
  }
}

const unwrap = d => (d > 180 ? d - 360 : d < -180 ? d + 360 : d);

export function createSway() {
  let phone = null;                                  // where the phone points, unwrapped
  let card = { pitch: 0, roll: 0, vp: 0, vr: 0 };    // where the card points, following on a spring
  let shift = { x: 0, y: 0, vx: 0, vy: 0 };          // card offset inside the phone
  let accel = [0, 0];

  return {
    orient(pitch, roll) {
      if (!phone) {
        phone = { pitch, roll };
        card = { pitch, roll, vp: 0, vr: 0 };
        return;
      }
      const dp = unwrap(pitch - phone.pitch), dr = unwrap(roll - phone.roll);
      // A jump this large is the sensor flipping axes near vertical, not a real turn.
      if (Math.abs(dp) > 60 || Math.abs(dr) > 60) {
        card.pitch += dp;
        card.roll += dr;
      }
      phone.pitch += dp;
      phone.roll += dr;
    },
    accelerate(right, up) {
      accel = [right, up];
    },
    reset() {
      phone = null;
      card = { pitch: 0, roll: 0, vp: 0, vr: 0 };
      shift = { x: 0, y: 0, vx: 0, vy: 0 };
      accel = [0, 0];
    },
    step(dt) {
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= STEP) {
        const h = Math.min(STEP, left);
        if (phone) {
          card.vp += ((phone.pitch - card.pitch) * TURN.stiffness - card.vp * TURN.damping) * h;
          card.vr += ((phone.roll - card.roll) * TURN.stiffness - card.vr * TURN.damping) * h;
          card.pitch += card.vp * h;
          card.roll += card.vr * h;
        }
        // A mass on a spring inside the phone: pushing the phone one way leaves the card behind.
        shift.vx += (-shift.x * SHIFT.stiffness - shift.vx * SHIFT.damping - accel[0] * SHIFT.gain) * h;
        shift.vy += (-shift.y * SHIFT.stiffness - shift.vy * SHIFT.damping - accel[1] * SHIFT.gain) * h;
        shift.x += shift.vx * h;
        shift.y += shift.vy * h;
      }
      const lagPitch = phone ? card.pitch - phone.pitch : 0;
      const lagRoll = phone ? card.roll - phone.roll : 0;
      return {
        // Lean relative to the screen, in the card's setTilt convention
        // (positive rx tips the top away, positive ry the right edge away).
        rx: clamp(-lagPitch, TURN.max),
        ry: clamp(lagRoll, TURN.max),
        // Offset in CSS pixels (y down).
        dx: clamp(shift.x, SHIFT.max),
        dy: clamp(-shift.y, SHIFT.max),
      };
    },
    get moving() {
      const lag = phone ? Math.abs(card.pitch - phone.pitch) + Math.abs(card.roll - phone.roll) : 0;
      return lag + Math.abs(card.vp) + Math.abs(card.vr) + Math.abs(shift.x) + Math.abs(shift.y)
        + Math.abs(shift.vx) + Math.abs(shift.vy) + Math.abs(accel[0]) + Math.abs(accel[1]) > 0.02;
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

  const angle = () => target.screen?.orientation?.angle ?? target.orientation ?? 0;

  function tick(time) {
    frame = 0;
    if (!enabled()) {
      sway.reset();
      last = 0;
      onSway(0, 0, 0, 0);
      return;
    }
    // Stale acceleration (events stopped) should not keep pushing the card.
    if (time - accelAt > 200) sway.accelerate(0, 0);
    const { rx, ry, dx, dy } = sway.step(last ? (time - last) / 1000 : 0);
    last = time;
    onSway(rx, ry, dx, dy);
    if (sway.moving) frame = target.requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!frame) frame = target.requestAnimationFrame(tick);
  }

  function orient(e) {
    if (e.beta == null || e.gamma == null) return;
    // beta turns about the device's x axis, gamma about its y axis.
    const [pitch, roll] = [e.beta, e.gamma];
    const [aboutRight, aboutUp] = toScreen(pitch, roll, angle());
    sway.orient(aboutRight, aboutUp);
    wake();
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

  const controls = { reset() { sway.reset(); } };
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
