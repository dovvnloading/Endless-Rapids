import { GAME, Simulation } from './simulation.js';
import { riverCenter, riverWidth } from './river.js';

// The prefix identifies the course-generation contract, not the app version.
// If generation changes incompatibly, preserve ER1 or introduce a new prefix.
export const ROUTE_VERSION = 'ER2';
export const routeRuleset = value => typeof value === 'string' && /^ER1-/i.test(value.trim()) ? 'classic' : 'whitewater';
const MAX_SEED = 0xffffffff;
export const PREVIEW_DISTANCE = GAME.sectorLength * 3;

export function formatRouteCode(seed, ruleset = 'whitewater') {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new RangeError('Route seed must be an unsigned 32-bit integer');
  }
  return (ruleset === 'classic' ? 'ER1' : ROUTE_VERSION) + '-' + seed.toString(16).toUpperCase().padStart(8, '0');
}

export function parseRouteCode(value) {
  if (typeof value !== 'string') return null;
  const match = /^ER[12]-([0-9A-F]{8})$/i.exec(value.trim());
  return match ? Number.parseInt(match[1], 16) : null;
}

/** A day is UTC everywhere, including when a player crosses a time zone. */
export function dailyRoute(date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  let seed = 2166136261;
  for (const char of ROUTE_VERSION + ':' + day) {
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  }
  return { day, seed: seed >>> 0 };
}

/** Strict, non-throwing import. Duplicates are ambiguous and never auto-launch. */
export function readRouteLink(href) {
  try {
    const values = new URL(href).searchParams.getAll('route');
    if (values.length === 0) return { status: 'missing' };
    const seed = values.length === 1 ? parseRouteCode(values[0]) : null;
    return seed === null ? { status: 'invalid' } : { status: 'valid', seed, ruleset: routeRuleset(values[0]) };
  } catch {
    return { status: 'invalid' };
  }
}

/** Keep the deployment path; omit unrelated query parameters and fragments. */
export function routeLink(href, seed, ruleset = 'whitewater') {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('route', formatRouteCode(seed, ruleset));
  return url.href;
}

/**
 * A read-only, straightened schematic of the first three actual sectors.
 * Coordinates are normalized to the local bank width, not a steering guide.
 * Instantiating an isolated simulation never touches the player's run.
 */
export function previewRoute(seed, ruleset = 'whitewater') {
  formatRouteCode(seed); // reject out-of-range seeds instead of silently wrapping
  const simulation = new Simulation({ seed, ruleset });
  return simulation.objects.filter(object => object.z <= PREVIEW_DISTANCE).map(object => {
    const halfWidth = riverWidth(object.z);
    return {
      type: object.type,
      distance: object.z,
      lane: (object.x - riverCenter(object.z)) / halfWidth,
      gateHalfWidth: object.type === 'gate' ? object.width / (2 * halfWidth) : 0,
    };
  });
}
