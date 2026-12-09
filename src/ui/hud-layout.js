// Presentation only: anchor instruments to measured HUD bounds, not guessed
// device heights. No physics, scoring or simulation timing changes.
export function hudPlacement({ height, headerBottom, expeditionBottom, trialHeight = 0, lowerTop, portrait, trial }) {
  const anchor = portrait ? headerBottom : expeditionBottom;
  const trialTop = Math.ceil(anchor + 8);
  return { trialTop,
    riverTop: Math.ceil(portrait && trial ? trialTop + trialHeight + 8 : anchor + 10),
    feedbackBottom: Math.ceil(Math.max(0, height - lowerTop) + 8) };
}

export class HudLayout {
  constructor(root) {
    this.root = root;
    this.nodes = Object.fromEntries(['hud-expedition', 'hud-score', 'hud-right', 'trial-hud', 'hud-bottom']
      .map(key => [key, root.querySelector('.' + key)]));
    this.queued = false;
    this.schedule = this.schedule.bind(this);
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(this.schedule);
      [root, ...Object.values(this.nodes)].filter(Boolean).forEach(node => this.observer.observe(node));
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', this.schedule);
  }
  schedule() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.root.dataset.screen !== 'playing') return;
      const bounds = this.root.getBoundingClientRect();
      const rect = key => {
        const node = this.nodes[key];
        return node?.getClientRects().length ? node.getBoundingClientRect() : null;
      };
      const expedition = rect('hud-expedition'), score = rect('hud-score'), right = rect('hud-right');
      const trial = rect('trial-hud'), lower = rect('hud-bottom');
      if (!expedition || !lower) return;
      const bottom = item => item ? item.bottom - bounds.top : 0;
      const placement = hudPlacement({
        height: bounds.height, headerBottom: Math.max(bottom(expedition), bottom(score), bottom(right)),
        expeditionBottom: bottom(expedition), trialHeight: trial?.height || 0,
        lowerTop: lower.top - bounds.top, portrait: matchMedia('(max-width: 700px) and (orientation: portrait)').matches,
        trial: Boolean(trial),
      });
      for (const [name, value] of [['--trial-top', placement.trialTop], ['--river-top', placement.riverTop], ['--feedback-bottom', placement.feedbackBottom]]) {
        const cssValue = value + 'px';
        if (this.root.style.getPropertyValue(name) !== cssValue) this.root.style.setProperty(name, cssValue);
      }
    });
  }
}
const PRIORITY = Object.freeze({ hit:4, challenge:3, brace:3, rapid:2, gate:1, pickup:1, 'near-miss':1, biome:0, info:0 });
export function acceptsNotice(current, incoming, playing = true) {
  return !playing || !current || (PRIORITY[incoming] ?? 0) >= (PRIORITY[current] ?? 0);
}
export function paddlingReadings(state = {}) {
  const stamina = Math.round(Math.max(0, Math.min(100, Number.isFinite(state.stamina) ? state.stamina : 100)));
  const status = state.bracing ? 'Bracing' : state.boosting ? 'Surging' : stamina === 0 ? 'Release surge' :
    stamina >= 100 ? 'Ready' : 'Recovering';
  return { stamina, caption: stamina + '% · ' + status, flow: state.bracing ? 'Braking' : state.boosting ? 'Surging' : 'Current' };
}
const IMPACTS = Object.freeze({ bank:'Bank impact', rock:'Rock impact', log:'Driftwood impact',
  strainer:'Strainer impact', sweeper:'Timber impact', whirlpool:'Whirlpool hit', wave:'Wave impact', hydraulic:'Lost stability' });
export function impactNotice(source) { return IMPACTS[source] || 'Hull damaged'; }
