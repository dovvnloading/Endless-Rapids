import { ENCOUNTER_CATALOG } from './encounters.js';
import { normalizeGhostTrace, ghostSummary, MAX_GHOSTS, MAX_GHOST_STORAGE_CHARS } from './ghost.js';
import { TRIALS, TIME_TRIAL, getTrial, evaluateTrial, validTrialMetric, medalFor, betterMetric } from './trials.js';

export const PERSISTENCE_VERSION = 1;
export const STORAGE_KEYS = Object.freeze({
  settings: 'endless-rapids.settings.v1',
  records: 'endless-rapids.records.er2.v1',
  journal: 'endless-rapids.journal.v1',
  routeRecords: 'endless-rapids.route-records.er2.v1',
  ghosts: 'endless-rapids.ghosts.er2.v1',
  trials: 'endless-rapids.trials.er1.v1',
  trialGhost: 'endless-rapids.trial-ghost.er1.v1',
});

// The original courses retain their own records; never race an ER1 ghost
// against ER2 hydraulics or overwrite a player's classic bests.
export const CLASSIC_STORAGE_KEYS = Object.freeze({
  records: 'endless-rapids.records.v1',
  routeRecords: 'endless-rapids.route-records.er1.v1',
  ghosts: 'endless-rapids.ghosts.er1.v1',
});
const courseKey = (name, ruleset) => ruleset === 'classic' ? CLASSIC_STORAGE_KEYS[name] : STORAGE_KEYS[name];

export const DEFAULT_SETTINGS = Object.freeze({
  quality: 'high',
  lighting: 'day',
  headlamp: true,
  volume: 0.65,
  muted: false,
  shake: true,
  ghost: true,
});

const DEFAULT_RECORDS = Object.freeze({ bestDistance: 0, bestScore: 0, runs: 0, bestGates: 0 });
const DEFAULT_JOURNAL = Object.freeze({ entries: Object.freeze({}) });
export const MAX_ROUTE_RECORDS = 32;
const DEFAULT_ROUTE_RECORDS = Object.freeze({ entries: Object.freeze([]) });
const validRouteSeed = seed => Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
const encounterKinds = new Set(ENCOUNTER_CATALOG.map(entry => entry.id));
const unavailable = Symbol('storage unavailable');
const unwrittenKeys = Symbol('unwritten keys');
const storageMemory = new WeakMap();
const sessionMemory = {};

function browserStorage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; }
  catch { return null; }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const finiteNumber = (value, fallback, min, max, integer = false) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const bounded = Math.max(min, Math.min(max, value));
  return integer ? Math.floor(bounded) : bounded;
};

function memoryFor(storage) {
  if ((typeof storage !== 'object' || storage === null) && typeof storage !== 'function') return sessionMemory;
  if (!storageMemory.has(storage)) storageMemory.set(storage, {});
  return storageMemory.get(storage);
}

function normalizeSettings(value) {
  const settings = isObject(value) ? value : {};
  return {
    quality: ['high', 'balanced', 'low'].includes(settings.quality) ? settings.quality : DEFAULT_SETTINGS.quality,
    lighting: settings.lighting === 'night' ? 'night' : DEFAULT_SETTINGS.lighting,
    headlamp: typeof settings.headlamp === 'boolean' ? settings.headlamp : DEFAULT_SETTINGS.headlamp,
    volume: finiteNumber(settings.volume, DEFAULT_SETTINGS.volume, 0, 1),
    muted: typeof settings.muted === 'boolean' ? settings.muted : DEFAULT_SETTINGS.muted,
    shake: typeof settings.shake === 'boolean' ? settings.shake : DEFAULT_SETTINGS.shake,
    ghost: typeof settings.ghost === 'boolean' ? settings.ghost : DEFAULT_SETTINGS.ghost,
  };
}

function normalizeRecords(value) {
  const records = isObject(value) ? value : {};
  return {
    bestDistance: finiteNumber(records.bestDistance, 0, 0, 1e9),
    bestScore: finiteNumber(records.bestScore, 0, 0, 1e12, true),
    runs: finiteNumber(records.runs, 0, 0, 1e9, true),
    bestGates: finiteNumber(records.bestGates, 0, 0, 1e7, true),
  };
}

function normalizeJournal(value) {
  const source = isObject(value?.entries) ? value.entries : {};
  const entries = {};
  let totalSightings = 0;
  // Catalog iteration bounds storage size and excludes arbitrary saved text.
  for (const kind of encounterKinds) {
    if (!Object.hasOwn(source, kind) || !isObject(source[kind])) continue;
    const entry = source[kind];
    const count = finiteNumber(entry.count, 0, 0, 1e6, true);
    if (count < 1) continue;
    const firstDistance = finiteNumber(entry.firstDistance, 0, 0, 1e9);
    entries[kind] = {
      count,
      firstDistance,
      lastDistance: finiteNumber(entry.lastDistance, firstDistance, 0, 1e9),
    };
    totalSightings += count;
  }
  return { entries, discovered: Object.keys(entries).length, totalSightings };
}

function read(storage, key) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return unavailable;
    const raw = storage.getItem(key);
    if (raw === null || raw === undefined || raw === '') return null;
    const maxLength = key === STORAGE_KEYS.ghosts || key === CLASSIC_STORAGE_KEYS.ghosts || key === STORAGE_KEYS.trialGhost ? MAX_GHOST_STORAGE_CHARS : 8192;
    if (typeof raw !== 'string' || raw.length > maxLength) return null;
    const data = JSON.parse(raw);
    if (!isObject(data) || data.version !== PERSISTENCE_VERSION || !isObject(data.value)) return null;
    return data.value;
  } catch { return unavailable; }
}

function write(storage, key, value) {
  // Preserve a session copy even if storage is disabled or a quota is exhausted.
  const memory = memoryFor(storage);
  memory[key] = { ...value };
  memory[unwrittenKeys] ??= new Set();
  memory[unwrittenKeys].add(key);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(key, JSON.stringify({ version: PERSISTENCE_VERSION, value }));
      memory[unwrittenKeys].delete(key);
    }
  } catch { /* Playing never depends on permission to store data. */ }
}

function load(storage, key, normalize, defaults) {
  const memory = memoryFor(storage);
  if (memory[unwrittenKeys]?.has(key)) return normalize(memory[key] ?? defaults);
  const value = read(storage, key);
  if (value === unavailable) return normalize(memory[key] ?? defaults);
  const normalized = normalize(value ?? defaults);
  memory[key] = normalized;
  return { ...normalized };
}

export function loadSettings(storage = browserStorage()) {
  return load(storage, STORAGE_KEYS.settings, normalizeSettings, DEFAULT_SETTINGS);
}

/** Save a complete setting object or a small patch; always return clean values. */
export function saveSettings(settings, storage = browserStorage()) {
  const current = loadSettings(storage);
  const normalized = normalizeSettings({ ...current, ...(isObject(settings) ? settings : {}) });
  write(storage, STORAGE_KEYS.settings, normalized);
  return { ...normalized };
}

export function loadRecords(storage = browserStorage(), ruleset = 'whitewater') {
  return load(storage, courseKey('records', ruleset), normalizeRecords, DEFAULT_RECORDS);
}

/** Free paddle counts as an outing; only expedition runs set competitive records. */
export function recordRun(state, storage = browserStorage()) {
  const records = loadRecords(storage, state?.ruleset);
  if (!isObject(state) || !['expedition', 'zen'].includes(state.mode)) return records;
  records.runs = Math.min(1e9, records.runs + 1);
  if (state.mode === 'expedition') {
    records.bestDistance = Math.max(records.bestDistance, finiteNumber(state.distance, 0, 0, 1e9));
    records.bestScore = Math.max(records.bestScore, finiteNumber(state.score, 0, 0, 1e12, true));
    records.bestGates = Math.max(records.bestGates, finiteNumber(state.gates, 0, 0, 1e7, true));
  }
  write(storage, courseKey('records', state.ruleset), records);
  return { ...records };
}

function normalizeRouteRecords(value) {
  const entries = [];
  const seen = new Set();
  // Newest completed outings come first. Bound even malformed storage input.
  const source = Array.isArray(value?.entries) ? value.entries.slice(0, MAX_ROUTE_RECORDS * 2) : [];
  for (const item of source) {
    if (!isObject(item) || !validRouteSeed(item.seed) || seen.has(item.seed)) continue;
    const attempts = finiteNumber(item.attempts, 0, 0, 1e9, true);
    const bestDistance = finiteNumber(item.bestDistance, 0, 0, 1e9);
    if (!attempts || bestDistance <= 1) continue;
    entries.push({
      seed: item.seed, attempts, bestDistance,
      bestScore: finiteNumber(item.bestScore, 0, 0, 1e12, true),
      bestGates: finiteNumber(item.bestGates, 0, 0, 1e7, true),
    });
    seen.add(item.seed);
    if (entries.length === MAX_ROUTE_RECORDS) break;
  }
  return { entries };
}

/** Local, recency-bounded expedition history; no network or personal identity. */
export function loadRouteRecords(storage = browserStorage(), ruleset = 'whitewater') {
  return normalizeRouteRecords(load(storage, courseKey('routeRecords', ruleset), normalizeRouteRecords, DEFAULT_ROUTE_RECORDS)).entries;
}

/** Called once from the existing outing-finalization path, not on pause/resume. */
export function recordRouteRun(state, storage = browserStorage()) {
  if (!isObject(state) || state.mode !== 'expedition' || !validRouteSeed(state.seed)
      || !Number.isFinite(state.distance) || state.distance <= 1) return null;
  const entries = loadRouteRecords(storage, state.ruleset);
  const previous = entries.find(entry => entry.seed === state.seed) ?? null;
  const current = {
    seed: state.seed,
    attempts: Math.min(1e9, (previous?.attempts ?? 0) + 1),
    bestDistance: Math.max(previous?.bestDistance ?? 0, finiteNumber(state.distance, 0, 0, 1e9)),
    bestScore: Math.max(previous?.bestScore ?? 0, finiteNumber(state.score, 0, 0, 1e12, true)),
    bestGates: Math.max(previous?.bestGates ?? 0, finiteNumber(state.gates, 0, 0, 1e7, true)),
  };
  const next = [current, ...entries.filter(entry => entry.seed !== state.seed)].slice(0, MAX_ROUTE_RECORDS);
  write(storage, courseKey('routeRecords', state.ruleset), { entries: next });
  return { previous: previous && { ...previous }, current: { ...current } };
}

function normalizeGhosts(value) {
  const entries = [], seen = new Set();
  for (const item of Array.isArray(value?.entries) ? value.entries.slice(0, MAX_GHOSTS * 2) : []) {
    const trace = normalizeGhostTrace(item);
    if (!trace || seen.has(trace.seed)) continue;
    entries.push(trace);
    seen.add(trace.seed);
    if (entries.length === MAX_GHOSTS) break;
  }
  return { entries };
}

function loadGhosts(storage, ruleset = 'whitewater') {
  // Detach nested samples from the storage fallback cache.
  return normalizeGhosts(load(storage, courseKey('ghosts', ruleset), normalizeGhosts, { entries: [] })).entries;
}

export function loadGhost(seed, storage = browserStorage(), ruleset = 'whitewater') {
  if (!validRouteSeed(seed)) return null;
  return loadGhosts(storage, ruleset).find(trace => trace.seed === seed) ?? null;
}

export function loadGhostSummaries(storage = browserStorage(), ruleset = 'whitewater') {
  return loadGhosts(storage, ruleset).map(ghostSummary);
}

/** Retain the longest recorded expedition per seed; ties never replace a ghost. */
export function recordGhost(value, storage = browserStorage(), ruleset = 'whitewater') {
  const trace = normalizeGhostTrace(value);
  if (!trace) return false;
  const entries = loadGhosts(storage, ruleset);
  const previous = entries.find(item => item.seed === trace.seed);
  if (previous && previous.finishDistance >= trace.finishDistance) return false;
  const next = [trace, ...entries.filter(item => item.seed !== trace.seed)].slice(0, MAX_GHOSTS);
  write(storage, courseKey('ghosts', ruleset), { entries: next });
  return true;
}

function normalizeTrialRecords(value) {
  const entries = {};
  for (const trial of TRIALS) {
    const item = value?.entries?.[trial.id];
    if (!isObject(item)) continue;
    const attempts = finiteNumber(item.attempts, 0, 0, 1e9, true);
    if (!attempts) continue;
    const finishes = finiteNumber(item.finishes, 0, 0, attempts, true);
    const bestMetric = finishes && validTrialMetric(trial, item.bestMetric) ? item.bestMetric : null;
    entries[trial.id] = { attempts, finishes, bestMetric, medal: medalFor(trial, bestMetric) };
  }
  return { entries };
}

export function loadTrialRecords(storage = browserStorage()) {
  return normalizeTrialRecords(load(storage, STORAGE_KEYS.trials, normalizeTrialRecords, { entries: {} })).entries;
}

/** A terminal trial is a separate competitive result. Abandoned runs do not count. */
export function recordTrialResult(id, state, storage = browserStorage()) {
  const trial = getTrial(id), result = evaluateTrial(trial, state);
  if (!result) return null;
  const entries = loadTrialRecords(storage);
  const previous = entries[id] ?? null;
  const finished = result.status === 'finished';
  const bestMetric = finished && betterMetric(trial, result.metric, previous?.bestMetric) ?
    result.metric : previous?.bestMetric ?? null;
  const current = {
    attempts: Math.min(1e9, (previous?.attempts ?? 0) + 1),
    finishes: Math.min(1e9, (previous?.finishes ?? 0) + Number(finished)),
    bestMetric, medal: medalFor(trial, bestMetric),
  };
  entries[id] = current;
  write(storage, STORAGE_KEYS.trials, { entries });
  return { result, previous: previous && { ...previous }, current: { ...current } };
}

function normalizeTrialGhost(value) {
  const trace = normalizeGhostTrace(value?.trace);
  // Finish is sampled on the first crossing substep (up to 0.4 m beyond).
  return { trace: trace && trace.seed === TIME_TRIAL.seed &&
    trace.finishDistance >= TIME_TRIAL.distance * 100 &&
    trace.finishDistance <= (TIME_TRIAL.distance + .4) * 100 &&
    trace.samples.at(-1)[0] === trace.finishTime &&
    validTrialMetric(TIME_TRIAL, trace.finishTime) ? trace : null };
}

export function loadTrialGhost(storage = browserStorage()) {
  return normalizeTrialGhost(load(storage, STORAGE_KEYS.trialGhost, normalizeTrialGhost, { trace: null })).trace;
}

/** Unlike expedition ghosts, the trial rival is chosen by lowest finish time. */
export function recordTrialGhost(value, state, storage = browserStorage()) {
  const result = evaluateTrial(TIME_TRIAL, state);
  const trace = normalizeTrialGhost({ trace: value }).trace;
  if (result?.status !== 'finished' || !trace || result.metric !== trace.finishTime ||
      Math.round(state.distance * 100) !== trace.finishDistance) return false;
  const previous = loadTrialGhost(storage);
  if (previous && previous.finishTime <= trace.finishTime) return false;
  write(storage, STORAGE_KEYS.trialGhost, { trace });
  return true;
}

/** Observations persist in either game mode without changing river records. */
export function loadJournal(storage = browserStorage()) {
  return normalizeJournal(load(storage, STORAGE_KEYS.journal, normalizeJournal, DEFAULT_JOURNAL));
}

/** The encounter director emits each site's sighting once per outing. */
export function recordSighting(event, storage = browserStorage()) {
  const journal = loadJournal(storage);
  if (!isObject(event) || event.type !== 'sighting' || !encounterKinds.has(event.kind)
      || typeof event.distance !== 'number' || !Number.isFinite(event.distance) || event.distance < 0) return journal;
  const distance = Math.min(event.distance, 1e9);
  const previous = journal.entries[event.kind];
  journal.entries[event.kind] = {
    count: Math.min(1e6, (previous?.count || 0) + 1),
    firstDistance: previous?.firstDistance ?? distance,
    lastDistance: distance,
  };
  const normalized = normalizeJournal(journal);
  write(storage, STORAGE_KEYS.journal, { entries: normalized.entries });
  // Returned entries never share nested objects with the fallback cache.
  return normalizeJournal(normalized);
}
