import { clamp, lerp, random, riverCenter, riverWidth } from './river.js';

export const RAPID_PATTERNS = Object.freeze([
  Object.freeze({ pattern: 'wave-train', name: 'Glacier Staircase', cue: 'Read the tongue · brace through crests' }),
  Object.freeze({ pattern: 's-bend', name: 'Serpent Run', cue: 'Follow the winding tongue · countersteer early' }),
  Object.freeze({ pattern: 'boulder-garden', name: 'The Rock Garden', cue: 'Pick your gaps · keep the bow steady' }),
  Object.freeze({ pattern: 'chute', name: 'Needle Chute', cue: 'Enter on line · resist the cross-current' }),
  Object.freeze({ pattern: 'eddies', name: 'Devil’s Cauldron', cue: 'Avoid spinning holes · brace to break the pull' }),
  Object.freeze({ pattern: 'gauntlet', name: 'Deadwood Gauntlet', cue: 'Watch moving timber · hold a clean line' }),
]);

export function rapidGradeAt(distance) {
  if (distance < 440) return 2;
  if (distance < 1100) return 3;
  if (distance < 2200) return 4;
  return 5;
}

/** One reachable authored tongue connects the two sector gates. */
export function rapidLineAt(rapid, z) {
  const t = clamp((z - rapid.sectorStart) / 110, 0, 1);
  const bend = rapid.pattern === 's-bend' ? Math.sin(t * Math.PI * 2) :
    rapid.pattern === 'chute' ? Math.sin(t * Math.PI) : Math.sin(t * Math.PI * 2 + rapid.phase);
  const lane = lerp(rapid.entryLane, rapid.exitLane, t) * riverWidth(z);
  return riverCenter(z) + lane + bend * Math.sin(t * Math.PI) * rapid.amplitude;
}

export function rapidIntensityAt(rapid, z) {
  const t = clamp((z - rapid.start) / Math.max(1, rapid.end - rapid.start), 0, 1);
  const envelope = Math.min(1, t * 6, (1 - t) * 6);
  return rapid.intensity * Math.max(0, envelope);
}

export function makeRapid(seed, index, entryLane, exitLane) {
  // A gentle start and an explicit recovery reach give players space to learn
  // and recharge. Four of every five later sectors contain whitewater.
  if (index === 0 || index % 5 === 4) return null;
  const rng = random((seed >>> 0) ^ Math.imul(index + 19, 0x45d9f3b));
  const pattern = RAPID_PATTERNS[(Math.floor(rng() * RAPID_PATTERNS.length) + index) % RAPID_PATTERNS.length];
  const sectorStart = index * 110, grade = rapidGradeAt(sectorStart);
  return {
    ...pattern, id: `rapid-${index}`, grade, sectorStart,
    start: sectorStart + 20, end: sectorStart + 94,
    entryLane, exitLane, phase: rng() * Math.PI * 2,
    amplitude: pattern.pattern === 's-bend' ? 1.1 + grade * 0.18 : 0.7 + grade * 0.12,
    lineWidth: 4.7, intensity: 0.25 + grade * 0.13,
    warned: false, entered: false, cleared: false,
  };
}

export function hazardExtent(object) {
  return ['log', 'strainer', 'sweeper', 'wave'].includes(object.type) ?
    (object.length || object.width || 0) * 0.5 + object.radius + (object.amplitude || 0) : object.radius;
}
