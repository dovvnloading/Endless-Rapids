// Standard-mapped Gamepad API input. No DOM, renderer, or simulation dependency.
const DEADZONE = 0.18;

function axis(value) {
  if (!Number.isFinite(value)) return 0;
  const magnitude = Math.min(1, Math.abs(value));
  return magnitude <= DEADZONE ? 0 : Math.sign(value) * ((magnitude - DEADZONE) / (1 - DEADZONE)) ** 1.35;
}

function readPad(pad) {
  const down = i => Boolean(pad.buttons?.[i]?.pressed || pad.buttons?.[i]?.value >= .5);
  const left = down(14), right = down(15);
  const stick = axis(pad.axes?.[0]);
  const lookX = axis(pad.axes?.[2]), lookY = axis(pad.axes?.[3]);
  return {
    steer: left || right ? Number(left) - Number(right) : stick ? -stick : 0,
    boost: down(7) || down(0), brake: down(6) || down(2),
    lookX, lookY,
    buttons: [down(0), down(1), down(3), down(9), down(12), down(13), left, right, down(4)],
    neutral: !stick && !lookX && !lookY && ![0, 1, 2, 3, 4, 6, 7, 9, 12, 13, 14, 15].some(down),
  };
}

function idle(active = false, lost = false) {
  return { steer: 0, boost: false, brake: false, lookX: 0, lookY: 0, actions: [], active, lost };
}

class ControllerInput {
  constructor() {
    this.owner = null;
    this.samples = new Map();
  }

  // Keep ownership across screens and focus changes, but require a release
  // before any held input can affect the next screen or resume an outing.
  reset() {
    this.samples.clear();
  }

  poll(pads) {
    const available = new Map();
    for (const pad of Array.from(pads || [])) {
      if (!pad || pad.connected === false || pad.mapping !== 'standard' || !Number.isInteger(pad.index)) continue;
      available.set(pad.index, { id: pad.id, value: readPad(pad) });
    }
    if (this.owner && (!available.has(this.owner.index) || available.get(this.owner.index).id !== this.owner.id)) {
      this.owner = null;
      this.reset();
      return idle(false, true);
    }
    for (const index of this.samples.keys()) {
      if (!available.has(index)) this.samples.delete(index);
    }

    let result = idle(Boolean(this.owner));
    for (const [index, { id, value }] of available) {
      let prior = this.samples.get(index);
      if (!prior || prior.id !== id) prior = { id, armed: false, buttons: [] };
      const armed = prior.armed || value.neutral;
      this.samples.set(index, { id, armed, buttons: value.buttons });
      if (!armed) continue;
      if (!this.owner && !value.neutral) this.owner = { index, id };
      if (this.owner?.index !== index) continue;
      const actions = ['confirm', 'back', 'journal', 'pause', 'up', 'down', 'left', 'right', 'photo']
        .filter((_, i) => value.buttons[i] && !prior.buttons[i]);
      result = { steer: value.steer, boost: value.boost, brake: value.brake, lookX: value.lookX, lookY: value.lookY, actions, active: true, lost: false };
    }
    return result;
  }
}

function pollGamepads(navigatorLike) {
  try { return navigatorLike?.getGamepads?.() || []; }
  catch { return []; }
}

function mergePaddlingInput(keys, touch, pad) {
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const directSteer = Number(left) - Number(right) - touch.steer;
  // Explicit keyboard/pointer steering wins; opposing digital keys cancel
  // rather than unexpectedly surrendering control to a stick.
  const steer = left || right || touch.steer !== 0 ? directSteer : pad.steer;
  return {
    steer: Math.max(-1, Math.min(1, steer)),
    boost: Boolean(keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.boost || pad.boost),
    brake: Boolean(keys.has('KeyS') || keys.has('ArrowDown') || touch.brake || pad.brake),
  };
}

export { ControllerInput, pollGamepads, mergePaddlingInput };
