export const riverCenter = (z) => Math.sin(z * 0.012) * 8 + Math.sin(z * 0.0035 + 1.2) * 11;
export const riverWidth = (z) => 13.5 + Math.sin(z * 0.007 + 0.9) * 1.8;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export function random(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const BIOMES = [
  { name: 'ALPINE REACH', subtitle: 'Where the wild begins', start: 0, color: '#bceca7' },
  { name: 'GRANITE GORGE', subtitle: 'Find your line', start: 1500, color: '#a8dbe4' },
  { name: 'AMBER WILDS', subtitle: 'Chase the last light', start: 3000, color: '#edc78b' },
];
export function biomeAt(distance) { return BIOMES[Math.floor(Math.max(0, distance) / 1500) % BIOMES.length]; }
