import { clamp, lerp, riverCenter, riverWidth } from './river.js';

// A recording stores the actual trajectory, not input or a second simulation.
// Persistence partitions ER1 and ER2 recordings; their physics never compete.
// Integer fields: milliseconds, centimetres, thousandths of steering, boost bit.
export const GHOST_INTERVAL_MS = 200;
export const GHOST_LIMIT_MS = 300_000;
export const GHOST_MIN_DISTANCE = 20;
export const MAX_GHOST_SAMPLES = GHOST_LIMIT_MS / GHOST_INTERVAL_MS + 1;
export const MAX_GHOSTS = 4;
export const MAX_GHOST_STORAGE_CHARS = 320_000;
const seedValid = seed => Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
const intBetween = (value, low, high) => Number.isSafeInteger(value) && value >= low && value <= high;

function snapshot(state) {
  if (!state || ![state.elapsed, state.z, state.x, state.steer, state.speed].every(Number.isFinite) ||
      state.elapsed < 0 || state.z < 0 || state.speed < 0) return null;
  return { t: state.elapsed * 1000, z: state.z, x: state.x, steer: state.steer, speed: state.speed, boost: Boolean(state.boosting) };
}

function encode(pose, t = Math.round(pose.t)) {
  return [t, Math.round(pose.z * 100), Math.round(pose.x * 100),
    Math.round(clamp(pose.steer, -1, 1) * 1000), Math.round(clamp(pose.speed, 0, 45) * 100), Number(pose.boost)];
}

function blend(a, b, t) {
  const ratio = clamp((t - a.t) / (b.t - a.t), 0, 1);
  return { t, z: lerp(a.z, b.z, ratio), x: lerp(a.x, b.x, ratio), steer: lerp(a.steer, b.steer, ratio),
    speed: lerp(a.speed, b.speed, ratio), boost: ratio < .5 ? a.boost : b.boost };
}

export class GhostRecorder {
  constructor(seed, state) {
    this.seed = seed;
    this.previous = snapshot(state);
    this.samples = this.previous && this.previous.t === 0 && this.previous.z === 0 ? [encode(this.previous)] : [];
    this.nextTime = GHOST_INTERVAL_MS;
  }

  observe(state) {
    if (!this.samples.length || this.nextTime > GHOST_LIMIT_MS || state?.mode !== 'expedition' || state.seed !== this.seed) return;
    const next = snapshot(state);
    if (!next || next.t <= this.previous.t || next.z < this.previous.z) return;
    while (this.nextTime <= Math.min(next.t + 1e-7, GHOST_LIMIT_MS)) {
      this.samples.push(encode(blend(this.previous, next, this.nextTime), this.nextTime));
      this.nextTime += GHOST_INTERVAL_MS;
    }
    this.previous = next;
  }

  finish(state) {
    if (!this.samples.length || state?.mode !== 'expedition' || state.seed !== this.seed ||
        !Number.isFinite(state.distance) || state.distance < GHOST_MIN_DISTANCE) return null;
    const final = snapshot(state);
    if (!final || final.t < this.previous.t) return null;
    this.observe(state);
    const samples = this.samples.map(sample => sample.slice());
    const end = encode(final);
    if (end[0] <= GHOST_LIMIT_MS) {
      if (end[0] === samples.at(-1)[0]) samples[samples.length - 1] = end;
      else samples.push(end);
    }
    return normalizeGhostTrace({ seed: this.seed, finishTime: end[0], finishDistance: end[1], samples });
  }
}

/** Reject the whole trace on malformed input; never render arbitrary coordinates. */
export function normalizeGhostTrace(value) {
  if (!value || !seedValid(value.seed) ||
      !intBetween(value.finishTime, 1, 1_000_000_000_000) ||
      !intBetween(value.finishDistance, GHOST_MIN_DISTANCE * 100, 100_000_000_000) ||
      !Array.isArray(value.samples) || value.samples.length < 2 || value.samples.length > MAX_GHOST_SAMPLES) return null;
  const samples = [];
  for (const sample of value.samples) {
    if (!Array.isArray(sample) || sample.length !== 6) return null;
    const [t, z, x, steer, speed, boost] = sample;
    if (!intBetween(t, 0, GHOST_LIMIT_MS) || !intBetween(z, 0, 1_350_000) ||
        !intBetween(x, -4000, 4000) || !intBetween(steer, -1000, 1000) ||
        !intBetween(speed, 0, 4500) || !intBetween(boost, 0, 1) ||
        Math.abs(x / 100 - riverCenter(z / 100)) > riverWidth(z / 100) + .1) return null;
    const prev = samples.at(-1);
    if (!prev) {
      if (t !== 0 || z !== 0 || Math.abs(x / 100 - riverCenter(0)) > .02) return null;
    } else {
      const dt = t - prev[0];
      if (dt <= 0 || dt > GHOST_INTERVAL_MS || z < prev[1] || z - prev[1] > dt * 4.5 + 3) return null;
      if (t % GHOST_INTERVAL_MS !== 0 && samples.length !== value.samples.length - 1) return null;
    }
    samples.push(sample.slice());
  }
  const last = samples.at(-1);
  if (last[0] !== Math.min(value.finishTime, GHOST_LIMIT_MS) || last[1] > value.finishDistance ||
      (value.finishTime <= GHOST_LIMIT_MS && last[1] !== value.finishDistance) ||
      value.finishDistance > value.finishTime * 4.5 + 3) return null;
  return { seed: value.seed, finishTime: value.finishTime, finishDistance: value.finishDistance, samples };
}

export function ghostSummary(trace) {
  if (!trace) return null;
  const last = trace.samples.at(-1);
  return { seed: trace.seed, distance: trace.finishDistance / 100, recordedDistance: last[1] / 100,
    recordedSeconds: last[0] / 1000, truncated: trace.finishTime > last[0] };
}

/** Binary search and interpolate in simulation time, never wall time. */
export function sampleGhost(trace, elapsed) {
  if (!trace || !Number.isFinite(elapsed) || elapsed < 0) return null;
  const samples = trace.samples, t = elapsed * 1000;
  if (t > samples.at(-1)[0] + .500001) return null;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo], b = samples[hi], ratio = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  const z = lerp(a[1], b[1], ratio) / 100;
  const center = riverCenter(z), width = riverWidth(z);
  return { x: clamp(lerp(a[2], b[2], ratio) / 100, center - width, center + width), z,
    steer: lerp(a[3], b[3], ratio) / 1000, speed: lerp(a[4], b[4], ratio) / 100,
    boosting: Boolean(ratio < .5 ? a[5] : b[5]) };
}

export function ghostRace(trace, state) {
  if (!trace || state?.mode !== 'expedition' || state.seed !== trace.seed) return null;
  const pose = sampleGhost(trace, state.elapsed);
  const summary = ghostSummary(trace);
  return { pose, delta: pose ? state.z - pose.z : null, ended: !pose, truncated: summary.truncated,
    recordedDistance: summary.recordedDistance };
}
