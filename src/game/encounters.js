import { clamp, random, riverCenter, riverWidth } from './river.js';

/**
 * River life uses its own random stream. Adding a scene cannot change a gate,
 * collision, score, or the line a player learned on a previous attempt.
 */
export const ENCOUNTERS = Object.freeze({
  sectorLength: 180,
  chapterSectors: 10,
  visibleAhead: 360,
  keepBehind: 60,
  discoveryAhead: 60,
  discoveryBehind: 8,
  reactionAhead: 90,
  reactionBehind: 20,
  maxQueuedEvents: 32,
});

export const ENCOUNTER_CATALOG = Object.freeze([
  { id: 'angler', name: 'The patient angler', category: 'People', rarity: 'common',
    description: 'A fly fisher works the quiet seam beside the rapids. A lifted rod and a small wave mark your passing.',
    hint: 'Look for a fishing rod above the quiet edges of the river.' },
  { id: 'camp', name: 'A night by the river', category: 'Places', rarity: 'common',
    description: 'Canvas, a low fire, and a kettle: someone has made a temporary home beneath the trees.',
    hint: 'A thread of woodsmoke gives away a sheltered campsite.' },
  { id: 'deer', name: 'Deer at the water', category: 'Wildlife', rarity: 'common',
    description: 'A deer pauses at the bank, ears turning toward the paddle before it slips back into the brush.',
    hint: 'Watch the open ground where the forest meets the river.' },
  { id: 'otters', name: 'River otter company', category: 'Wildlife', rarity: 'common',
    description: 'Otters tumble along the waterline, briefly keeping company with the passing kayak.',
    hint: 'Look low along the bank for small, quick shapes.' },
  { id: 'heron', name: 'The quiet sentinel', category: 'Wildlife', rarity: 'uncommon',
    description: 'A heron waits on a gravel shelf, then unfolds its wings in a slow, deliberate departure.',
    hint: 'A still silhouette on a gravel shelf may be watching for fish.' },
  { id: 'ranger', name: 'The river keeper', category: 'People', rarity: 'uncommon',
    description: 'A ranger keeps an eye on the reach beside a weathered trail sign, greeting the next boat downstream.',
    hint: 'Trail signs sometimes have someone standing beside them.' },
  { id: 'cabin', name: 'The old riverside cabin', category: 'Places', rarity: 'uncommon',
    description: 'A timber cabin, stacked wood, and a welcoming window suggest a life measured by the river.',
    hint: 'Between the trunks, look for a roofline and a warm window.' },
  { id: 'cairn', name: 'A marker left behind', category: 'Places', rarity: 'common',
    description: 'A carefully balanced cairn and a faded trail marker record the passage of earlier travelers.',
    hint: 'Some stones on the bank were placed there with care.' },
  { id: 'tracks', name: 'Oversized tracks', category: 'Folklore', rarity: 'rare',
    description: 'Deep footprints cross a patch of river mud. Whatever left them continued downstream on this bank.',
    hint: 'After the familiar signs of river life, look closely at the mud.' },
  { id: 'bigfoot', name: 'The forest watcher', category: 'Folklore', rarity: 'legendary',
    description: 'A broad, shaggy figure watches from the trees. One long stride, a glance back, and the forest closes around it.',
    hint: 'An unusual trail may lead to a fleeting glimpse farther downstream.' },
].map(entry => Object.freeze(entry)));

const catalogById = new Map(ENCOUNTER_CATALOG.map(entry => [entry.id, entry]));
const ordinaryKinds = ['angler', 'camp', 'deer', 'otters', 'heron', 'ranger', 'cabin', 'cairn'];
// A weighted shuffle puts habitats in a different order in each reach while
// retaining all eight everyday scenes in a complete 1.8 km chapter.
const habitatWeights = [
  [5, 3, 4, 4, 3, 2, 1, 2],
  [3, 1, 2, 2, 5, 4, 2, 6],
  [4, 5, 6, 5, 2, 2, 4, 2],
];
const bankOffsets = Object.freeze({
  angler: 3.1, camp: 5.2, deer: 3.5, otters: 1.8, heron: 2.8,
  ranger: 3.5, cabin: 5.5, cairn: 4, tracks: 3.8, bigfoot: 4.5,
});
const normalizeSeed = seed => typeof seed === 'number' && Number.isFinite(seed) ? seed >>> 0 : 21765;
const mixSeed = (seed, index, salt) => (Math.imul(seed ^ salt, 1597334677) ^ Math.imul(index + 1, 3812015801)) >>> 0;
const validSector = index => Number.isSafeInteger(index) && index >= 0 && index <= Math.floor((Number.MAX_SAFE_INTEGER - 720) / ENCOUNTERS.sectorLength);
const biomeIndexAt = z => Math.floor(Math.max(0, z) / 1500) % 3;

function weightedKind(remaining, biomeIndex, rng) {
  let ticket = rng() * remaining.reduce((sum, kind) => sum + habitatWeights[biomeIndex][ordinaryKinds.indexOf(kind)], 0);
  for (let index = 0; index < remaining.length; index++) {
    ticket -= habitatWeights[biomeIndex][ordinaryKinds.indexOf(remaining[index])];
    if (ticket < 0) return remaining.splice(index, 1)[0];
  }
  return remaining.pop();
}

function chapterSites(seed, chapter) {
  const chapterRandom = random(mixSeed(seed, chapter, 0x64395b17));
  // Each chapter offers one fleeting sighting. Its position varies, but long
  // unlucky streaks cannot hide the addition from an exploring player.
  const watcherSlot = chapterRandom() < .5 ? 7 : 8;
  const watcherSide = chapterRandom() < .5 ? -1 : 1;
  const remaining = [...ordinaryKinds];
  const sites = [];
  for (let slot = 0; slot < ENCOUNTERS.chapterSectors; slot++) {
    const index = chapter * ENCOUNTERS.chapterSectors + slot;
    const siteSeed = mixSeed(seed, index, 0x9e3779b9);
    const rng = random(siteSeed);
    const z = index * ENCOUNTERS.sectorLength + (index === 0 ? 82 : 92) + (rng() - .5) * 24;
    const biomeIndex = biomeIndexAt(z);
    let kind;
    if (slot === watcherSlot) kind = 'bigfoot';
    else if (slot === watcherSlot - 1) kind = 'tracks';
    else if (index === 0) {
      kind = 'angler';
      remaining.splice(remaining.indexOf(kind), 1);
    } else kind = weightedKind(remaining, biomeIndex, rng);
    const side = kind === 'bigfoot' || kind === 'tracks' ? watcherSide : rng() < .5 ? -1 : 1;
    const offset = bankOffsets[kind] + (rng() - .5) * .6;
    const shore = riverCenter(z) + side * (riverWidth(z) + .2 + Math.sin(z * .19 + side) * .19);
    sites.push({
      id: `river-life-${seed.toString(16)}-${index}-${kind}`,
      kind, index, chapter, x: shore + side * offset, z, side, offset,
      seed: siteSeed, biomeIndex, phase: rng() * Math.PI * 2,
      observed: false, reaction: 0,
    });
  }
  return sites;
}

/** One independently reproducible scene, useful to the renderer's review page. */
export function generateEncounterSector(seed, index) {
  if (!validSector(index)) return null;
  const chapter = Math.floor(index / ENCOUNTERS.chapterSectors);
  return chapterSites(normalizeSeed(seed), chapter)[index % ENCOUNTERS.chapterSectors];
}

/**
 * Presentation-only streaming and observation. No simulation object is read
 * beyond its position/lifecycle flags, and the supplied state is never changed.
 */
export class RiverEncounters {
  constructor({ seed = 21765 } = {}) { this.reset(seed); }

  reset(seed = this.seed ?? 21765) {
    this.seed = normalizeSeed(seed);
    this.sites = [];
    this.events = [];
    this.count = 0;
    this.counts = Object.fromEntries(ENCOUNTER_CATALOG.map(entry => [entry.id, 0]));
    this._sectors = new Map();
    // A monotonic frontier prevents rediscovery after a debug rewind without
    // keeping a Set of every object ever visited on an endless outing.
    this._observationFrontier = -Infinity;
    this._stream(0);
    return this.sites;
  }

  _stream(z) {
    const first = Math.max(0, Math.floor((z - ENCOUNTERS.keepBehind) / ENCOUNTERS.sectorLength));
    const last = Math.floor((z + ENCOUNTERS.visibleAhead) / ENCOUNTERS.sectorLength);
    for (const index of this._sectors.keys()) if (index < first || index > last) this._sectors.delete(index);
    // At most four candidate sectors, including partial sectors at each end.
    for (let delta = 0; delta <= last - first; delta++) {
      const index = first + delta;
      if (!this._sectors.has(index)) this._sectors.set(index, generateEncounterSector(this.seed, index));
    }
    this.sites = [...this._sectors.values()].filter(site => site && site.z >= z - ENCOUNTERS.keepBehind && site.z <= z + ENCOUNTERS.visibleAhead).sort((a, b) => a.z - b.z);
  }

  update(state, dt, { discover = true } = {}) {
    if (!state || !Number.isFinite(state.z) || state.z < 0 || !Number.isFinite(state.x)
      || !Number.isFinite(dt) || dt < 0 || !validSector(Math.floor((state.z + ENCOUNTERS.visibleAhead) / ENCOUNTERS.sectorLength))) return this.sites;
    this._stream(state.z);
    const frozen = dt === 0 || state.paused === true || state.over === true || state.screen === 'paused' || state.screen === 'results';
    if (frozen) return this.sites;

    const observing = discover && state.screen !== 'menu' && state.z >= this._observationFrontier;
    for (const site of this.sites) {
      const ahead = site.z - state.z;
      site.reaction = Math.max(site.reaction, clamp((ENCOUNTERS.reactionAhead - ahead) / (ENCOUNTERS.reactionAhead + ENCOUNTERS.reactionBehind), 0, 1));
      if (!observing || site.observed || ahead > ENCOUNTERS.discoveryAhead || ahead < -ENCOUNTERS.discoveryBehind
        || site.z + ENCOUNTERS.discoveryBehind < this._observationFrontier) continue;
      site.observed = true;
      this.count = Math.min(1e9, this.count + 1);
      this.counts[site.kind] = Math.min(1e9, this.counts[site.kind] + 1);
      const entry = catalogById.get(site.kind);
      if (this.events.length === ENCOUNTERS.maxQueuedEvents) this.events.shift();
      this.events.push({
        type: 'sighting', kind: site.kind, id: site.id,
        name: entry.name, category: entry.category, rarity: entry.rarity,
        x: site.x, z: site.z, side: site.side, distance: state.z,
      });
    }
    if (observing) this._observationFrontier = Math.max(this._observationFrontier, state.z);
    return this.sites;
  }

  consumeEvents() {
    const result = this.events;
    this.events = [];
    return result;
  }
}
