// Tilt the card from the phone's orientation, relative to however it is being held.
const RANGE = 8;      // the most the card leans, in degrees
const GAIN = 0.4;     // card degrees per degree of phone tilt
const DRIFT = 3;      // seconds for the resting angle to catch up with a held tilt

const clamp = v => Math.max(-RANGE, Math.min(RANGE, v));

export function initMotion({ onTilt, enabled = () => true, target = globalThis }) {
  const Orientation = target.DeviceOrientationEvent;
  if (!Orientation) return null;

  let base = null;
  let last = 0;
  let listening = false;

  function screenAngle() {
    return target.screen?.orientation?.angle ?? target.orientation ?? 0;
  }

  function handle(e) {
    if (e.beta == null || e.gamma == null) return;
    if (!enabled()) {
      base = null;
      return;
    }
    // Map device axes onto the screen as it is currently rotated.
    const turn = ((screenAngle() % 360) + 360) % 360;
    let pitch = e.beta, roll = e.gamma;
    if (turn === 90) [pitch, roll] = [-e.gamma, e.beta];
    else if (turn === 270) [pitch, roll] = [e.gamma, -e.beta];
    else if (turn === 180) [pitch, roll] = [-e.beta, -e.gamma];

    const now = e.timeStamp || performance.now();
    if (!base) base = { pitch, roll };
    else {
      const k = 1 - Math.exp(-Math.min((now - last) / 1000, 0.1) / DRIFT);
      base.pitch += (pitch - base.pitch) * k;
      base.roll += (roll - base.roll) * k;
    }
    last = now;
    onTilt(clamp((pitch - base.pitch) * GAIN), clamp((roll - base.roll) * GAIN));
  }

  function listen() {
    if (listening) return;
    listening = true;
    target.addEventListener("deviceorientation", handle);
  }

  if (typeof Orientation.requestPermission === "function") {
    // iOS only grants motion access from a tap, so ask on the first one.
    const ask = () => {
      target.removeEventListener("touchend", ask, true);
      Orientation.requestPermission()
        .then(state => { if (state === "granted") listen(); })
        .catch(() => {});
    };
    target.addEventListener("touchend", ask, true);
    return { reset() { base = null; } };
  }

  listen();
  return { reset() { base = null; } };
}
