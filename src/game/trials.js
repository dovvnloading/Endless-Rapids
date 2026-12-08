// Fixed course definitions. Never reuse an ID for different course rules.
// The original three courses keep their ER1 physics and saved medal history.
export const TRIALS = Object.freeze([
  Object.freeze({ id: 'first-descent', ruleset: 'classic', number: '01', name: 'First Descent', category: 'ENDURANCE', seed: 42,
    distance: 330, metric: 'hull', description: 'Read the water and bring your kayak home in one piece.',
    thresholds: Object.freeze([1, 65, 90]), objective: 'Finish with your hull intact.' }),
  Object.freeze({ id: 'thread-the-needle', ruleset: 'classic', number: '02', name: 'Thread the Needle', category: 'PRECISION', seed: 21765,
    distance: 550, metric: 'combo', description: 'Find the clean line through five gates. A miss or impact breaks your streak.',
    thresholds: Object.freeze([2, 4, 5]), objective: 'Link consecutive gates without a hit or miss.' }),
  Object.freeze({ id: 'race-the-current', ruleset: 'classic', number: '03', name: 'Race the Current', category: 'TIME TRIAL', seed: 491,
    distance: 660, metric: 'time', description: 'Use surge, recover stamina, and chase your fastest recorded descent.',
    thresholds: Object.freeze([60000, 46000, 40000]), objective: 'Cross the finish as quickly as possible.' }),
  Object.freeze({ id: 'whitewater-school-er2', ruleset: 'whitewater', number: '04', name: 'Whitewater School', category: 'RAPID MASTERY', seed: 31803,
    distance: 880, metric: 'rapids', description: 'Learn the wave trains, find the smooth channel, and bring each rapid home clean.',
    thresholds: Object.freeze([1, 3, 5]), objective: 'Clear rapids without impacts or losing control.' }),
  Object.freeze({ id: 'stormline-er2', ruleset: 'whitewater', number: '05', name: 'Stormline', category: 'STORM ENDURANCE', seed: 60421,
    distance: 1650, metric: 'hull', description: 'Read the forecast, counter the crosswind, and hold your line through a thunderstorm.',
    thresholds: Object.freeze([1, 55, 85]), objective: 'Survive the storm with your hull intact.' }),
  Object.freeze({ id: 'the-gauntlet-er2', ruleset: 'whitewater', number: '06', name: 'The Gauntlet', category: 'CLASS V EXPEDITION', seed: 88007,
    distance: 2750, metric: 'rapids', description: 'A full descent into Class V water. Link technical chutes, recover between reaches, and master the brace.',
    thresholds: Object.freeze([5, 10, 16]), objective: 'Finish the descent and bank clean rapid clears.' }),
]);
export const MEDALS = Object.freeze(['No medal', 'Bronze', 'Silver', 'Gold']);
export const TIME_TRIAL = TRIALS[2];
export const getTrial = id => TRIALS.find(trial => trial.id === id) ?? null;

export function metricFor(trial, state) {
  if (trial.metric === 'hull') return Math.floor(state.health);
  if (trial.metric === 'combo') return state.bestCombo;
  if (trial.metric === 'rapids') return state.cleanRapids ?? 0;
  return Math.round(state.elapsed * 1000);
}

export function validTrialMetric(trial, value) {
  if (!Number.isSafeInteger(value)) return false;
  if (trial.metric === 'hull') return value >= 1 && value <= 100;
  if (trial.metric === 'combo') return value >= 0 && value <= Math.floor(trial.distance / 110);
  if (trial.metric === 'rapids') return value >= 0 && value <= Math.floor(trial.distance / 110);
  return value > 0 && value <= 1_000_000 && value >= Math.floor(trial.distance / 45 * 1000);
}

export function medalFor(trial, metric) {
  if (!validTrialMetric(trial, metric)) return 0;
  let medal = 0;
  trial.thresholds.forEach((limit, index) => {
    if (trial.metric === 'time' ? metric <= limit : metric >= limit) medal = index + 1;
  });
  return medal;
}

export function betterMetric(trial, next, previous) {
  return previous === null || previous === undefined || (trial.metric === 'time' ? next < previous : next > previous);
}

export function metricLabel(trial, metric) {
  if (metric === null || metric === undefined) return '—';
  if (trial.metric === 'hull') return metric + '% hull';
  if (trial.metric === 'combo') return metric + ' gate streak';
  if (trial.metric === 'rapids') return metric + ' clean rapids';
  return (metric / 1000).toFixed(2) + ' s';
}

export function thresholdLabel(trial, medal) {
  if (trial.metric === 'hull' && medal === 1) return 'Reach finish';
  const value = trial.thresholds[medal - 1];
  if (trial.metric === 'time') return '≤ ' + value / 1000 + ' s';
  return '≥ ' + metricLabel(trial, value);
}

/** Result evaluation is pure, and a wreck at the finish never earns a medal. */
export function evaluateTrial(trial, state, abandoned = false) {
  if (!trial || state?.mode !== 'expedition' || state.seed !== trial.seed ||
      (state.ruleset && state.ruleset !== trial.ruleset) ||
      !Number.isFinite(state.distance) || !Number.isFinite(state.health) || !Number.isFinite(state.elapsed) ||
      state.distance < 0 || state.elapsed < 0) return null;
  const wrecked = state.over || state.health <= 0;
  const finished = !wrecked && state.distance >= trial.distance;
  if (!finished && !wrecked && !abandoned) return null;
  const metric = finished ? metricFor(trial, state) : null;
  if (finished && !validTrialMetric(trial, metric)) return null;
  return { id: trial.id, status: wrecked ? 'wrecked' : finished ? 'finished' : 'abandoned',
    medal: finished ? medalFor(trial, metric) : 0, metric,
    distance: Math.min(state.distance, trial.distance), elapsedMs: Math.round(state.elapsed * 1000) };
}

export function trialProgress(trial, state) {
  const metric = metricFor(trial, state);
  return { distance: Math.min(trial.distance, Math.floor(state.distance)), target: trial.distance,
    fraction: Math.max(0, Math.min(1, state.distance / trial.distance)),
    metric: metricLabel(trial, metric),
    goal: 'Gold · ' + thresholdLabel(trial, 3) };
}
