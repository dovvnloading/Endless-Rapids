import { clamp, lerp, random } from './river.js';

// Weather is a seeded part of the course. It advances with river distance,
// while individual gusts and lightning use simulation time (and freeze on pause).
export const WEATHER_FRONT_LENGTH = 360;
export const WEATHER_TRANSITION = 80;
export const WEATHER_PROFILES = Object.freeze({
  clear: Object.freeze({ id: 'clear', name: 'Alpine sunshine', rain: 0, fog: 0.02, wind: 0.08, storm: 0 }),
  rain: Object.freeze({ id: 'rain', name: 'Mountain rain', rain: 0.72, fog: 0.24, wind: 0.34, storm: 0.2 }),
  wind: Object.freeze({ id: 'wind', name: 'Canyon crosswind', rain: 0.12, fog: 0.1, wind: 0.92, storm: 0.28 }),
  fog: Object.freeze({ id: 'fog', name: 'River mist', rain: 0.08, fog: 0.78, wind: 0.12, storm: 0.16 }),
  storm: Object.freeze({ id: 'storm', name: 'Thunderstorm', rain: 1, fog: 0.42, wind: 0.76, storm: 1 }),
});

const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function front(seed, index) {
  if (index <= 0) return WEATHER_PROFILES.clear;
  // Every cycle contains every condition, with a calm recovery after a storm.
  // The seed changes the middle fronts without hiding the first rain forecast.
  const flip = (seed >>> 0) % 2;
  const sequence = flip ? ['rain', 'fog', 'wind', 'storm', 'clear'] : ['rain', 'wind', 'fog', 'storm', 'clear'];
  return WEATHER_PROFILES[sequence[(index - 1) % sequence.length]];
}

export function weatherAt(seed, distance, elapsed = 0) {
  const z = Math.max(0, Number.isFinite(distance) ? distance : 0);
  const time = Math.max(0, Number.isFinite(elapsed) ? elapsed : 0);
  const index = z < 180 ? 0 : 1 + Math.floor((z - 180) / WEATHER_FRONT_LENGTH);
  const start = index ? 180 + (index - 1) * WEATHER_FRONT_LENGTH : 0;
  const target = front(seed, index), previous = front(seed, index - 1);
  const blend = index ? smooth((z - start) / WEATHER_TRANSITION) : 1;
  const rng = random((seed >>> 0) ^ 0x9e3779b9), phase = rng() * Math.PI * 2;
  const sign = rng() > 0.5 ? 1 : -1;
  const rain = lerp(previous.rain, target.rain, blend);
  const fog = lerp(previous.fog, target.fog, blend);
  const storm = lerp(previous.storm, target.storm, blend);
  const gust = 0.66 + Math.sin(time * 0.68 + phase) * 0.18 + Math.sin(z * 0.038 + phase) * 0.16;
  const wind = lerp(previous.wind, target.wind, blend) * gust * sign;
  const lightningPhase = (time + phase * 2) % 10.7;
  const pulse = Math.max(0, 1 - Math.abs(lightningPhase - 0.11) / 0.11,
    0.55 * (1 - Math.abs(lightningPhase - 0.36) / 0.07));
  const nextStart = index ? start + WEATHER_FRONT_LENGTH : 180;
  return {
    id: target.id, name: target.name, rain, fog, wind, storm,
    lightning: storm > 0.7 ? pulse * storm : 0,
    visibility: clamp(1 - fog * 0.58 - rain * 0.14, 0.42, 1),
    nextName: front(seed, index + 1).name,
    transition: blend, distanceToChange: Math.max(0, nextStart - z),
  };
}

export function calmWeather() {
  return { ...WEATHER_PROFILES.clear, rain: 0, fog: 0, wind: 0, storm: 0,
    lightning: 0, visibility: 1, nextName: 'Alpine sunshine', transition: 1, distanceToChange: Infinity };
}
