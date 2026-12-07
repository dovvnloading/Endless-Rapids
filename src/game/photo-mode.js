// Photography is presentation-only; simulation, encounters and ghosts still
// advance together at a strictly positive fraction of normal game time.
export const PHOTO_TIME_SCALE = .08;
export const PHOTO_LIMITS = Object.freeze({
  yaw: [-1.4, 1.4], pitch: [-.8, .95], fov: [25, 78],
  height: [2.4, 12], exposure: [-1, 1], glow: [0, 1.5],
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const bounded = (key, value, fallback) => Number.isFinite(value) ? clamp(value, ...PHOTO_LIMITS[key]) : fallback;

export class PhotoMode {
  constructor() {
    this.active = false;
    this.exposure = .15;
    this.glow = 1;
    this.resetAim();
  }
  resetAim() {
    this.yaw = 0;
    this.pitch = -.13;
    this.fov = 48;
    this.height = 5.2;
  }
  enter(screen, trial) {
    if (this.active || screen !== 'playing' || trial) return false;
    this.resetAim();
    this.active = true;
    return true;
  }
  exit() { this.active = false; }
  get timeScale() { return this.active ? PHOTO_TIME_SCALE : 1; }
  simulationDelta(dt) { return Number.isFinite(dt) && dt > 0 ? dt * this.timeScale : 0; }
  aim(horizontal, vertical) {
    if (!this.active) return;
    this.yaw = bounded('yaw', this.yaw + horizontal, this.yaw);
    this.pitch = bounded('pitch', this.pitch + vertical, this.pitch);
  }
  set(key, value) {
    if (!this.active || !['fov', 'height', 'exposure', 'glow'].includes(key)) return;
    this[key] = bounded(key, value, this[key]);
  }
  snapshot() {
    return { active: this.active, timeScale: this.timeScale, yaw: this.yaw, pitch: this.pitch,
      fov: this.fov, height: this.height, exposure: this.exposure, glow: this.glow };
  }
}
