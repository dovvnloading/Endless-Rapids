import { dailyRoute, formatRouteCode, parseRouteCode, PREVIEW_DISTANCE, previewRoute, readRouteLink, routeLink, routeRuleset } from '../game/routes.js';

export function routeDialogMarkup(closeIcon) {
  return [
    '<dialog class="game-dialog route-dialog" id="routes-dialog" aria-labelledby="routes-title" aria-describedby="routes-intro">',
    '<button type="button" class="icon-button dialog-close" data-action="close" aria-label="Close route planner" autofocus>' + closeIcon + '</button>',
    '<div class="route-dialog-body">',
    '<span class="eyebrow">THE RIVER IS YOURS TO CHART</span>',
    '<h2 id="routes-title">Chart your course.</h2>',
    '<p class="dialog-intro" id="routes-intro"></p>',
    '<form id="route-form" class="route-form" novalidate>',
    '<div class="route-selection">',
    '<div class="route-daily"><div><span class="route-label">DAILY ROUTE · UTC</span><strong data-route="day"></strong><small>One course, wherever you paddle.</small></div><button type="button" class="secondary-button" data-route="daily">Use daily route</button></div>',
    '<div class="route-recent" hidden><label class="route-label" for="route-recent">RECENT EXPEDITIONS</label><select id="route-recent" class="route-input"><option value="">Revisit a course</option></select></div>',
    '<label class="route-label" for="route-code">ROUTE CODE</label>',
    '<input id="route-code" class="route-input route-code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="route-code-help route-error" placeholder="ER2-00000000">',
    '<p id="route-code-help" class="route-help">ER2 includes rapids and weather. ER1 replays the original classic river.</p>',
    '<p id="route-error" class="route-error" role="status" aria-live="polite"></p></div>',
    '<div class="route-briefing"><div class="route-preview"><div class="route-preview-header"><span class="route-label">FIRST 330 M</span><span>STRAIGHTENED SCHEMATIC</span></div>',
    '<svg viewBox="0 0 360 104" aria-hidden="true" class="route-chart"><rect x="12" y="12" width="336" height="80" rx="5" class="route-water"/><path d="M12 12H348M12 92H348" class="route-bank"/><path d="M12 52H348" class="route-current"/><g data-route="marks"></g></svg>',
    '<div class="route-preview-footer"><span>START</span><span data-route="summary" role="status" aria-live="polite"></span><span>330 M</span></div>',
    '<div class="route-legend"><span><i class="route-key gate"></i>Gate</span><span><i class="route-key hazard"></i>Hazard</span><span><i class="route-key energy"></i>Energy</span></div></div>',
    '<section class="route-record-card" aria-label="Your course record"><div class="route-record-heading"><span class="route-label">YOUR COURSE BESTS</span><span data-route="attempts"></span></div><div class="route-record-stats" hidden><div><small>DISTANCE</small><strong data-route="best-distance"></strong></div><div><small>SCORE</small><strong data-route="best-score"></strong></div><div><small>GATES</small><strong data-route="best-gates"></strong></div></div><p class="route-help" data-route="record-empty">No scored expedition on this course yet.</p></section><div class="route-ghost" data-route="ghost-card"><span class="ghost-hud-label"><i aria-hidden="true"></i> PERSONAL GHOST</span><p data-route="ghost-summary"></p></div></div>',
    '<div class="route-sharing"><label class="route-label" for="route-link">SHARE THIS COURSE</label>',
    '<div class="route-share"><input id="route-link" class="route-input" type="text" readonly aria-describedby="route-copy-status"><button type="button" class="secondary-button" data-route="copy">Copy link</button></div>',
    '<p id="route-copy-status" class="route-help" role="status" aria-live="polite"></p></div>',
    '</form></div>',
    '<div class="route-launch"><button type="submit" form="route-form" class="primary-button" data-route="expedition" value="expedition">START EXPEDITION</button><button type="submit" form="route-form" class="secondary-button" data-route="zen" value="zen">Free paddle</button></div>',
    '</dialog>',
  ].join('');
}

function marker(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

export class RoutePlanner {
  constructor(ui) {
    this.ui = ui;
    this.dialog = ui.element.querySelector('#routes-dialog');
    const query = selector => this.dialog.querySelector(selector);
    const part = name => query('[data-route="' + name + '"]');
    this.code = query('#route-code');
    this.link = query('#route-link');
    this.error = query('#route-error');
    this.status = query('#route-copy-status');
    this.marks = part('marks');
    this.summary = part('summary');
    this.daily = part('daily');
    this.day = part('day');
    this.copy = part('copy');
    this.launch = query('.route-launch');
    this.recent = query('#route-recent');
    this.recentRow = query('.route-recent');
    this.recordStats = query('.route-record-stats');
    this.recordEmpty = part('record-empty');
    this.attempts = part('attempts');
    this.bestDistance = part('best-distance');
    this.bestScore = part('best-score');
    this.bestGates = part('best-gates');
    this.history = [];
    this.ghosts = [];
    this.ghostCard = part('ghost-card');
    this.ghostSummary = part('ghost-summary');
    this.startButtons = [part('expedition'), part('zen')];
    this.incoming = readRouteLink(location.href);
    this.menuDraft = this.incoming.status === 'valid' ? formatRouteCode(this.incoming.seed, this.incoming.ruleset) :
      this.incoming.status === 'invalid' ? '' : null;
    this.generation = 0;
    this.previewSeed = null;

    this.code.addEventListener('input', () => {
      if (!this.sharing) this.menuDraft = this.code.value;
      this.refresh();
    });
    this.daily.addEventListener('click', () => {
      const route = dailyRoute();
      this.day.textContent = route.day;
      this.code.value = this.menuDraft = formatRouteCode(route.seed);
      this.refresh();
    });
    this.recent.addEventListener('change', () => {
      const seed = parseRouteCode(this.recent.value);
      if (seed === null || this.sharing) return;
      this.code.value = this.menuDraft = formatRouteCode(seed, routeRuleset(this.recent.value));
      this.refresh();
    });
    this.copy.addEventListener('click', () => void this.copyLink());
    query('form').addEventListener('submit', event => {
      event.preventDefault();
      if (this.sharing || this.ui.screen !== 'menu' || !this.ui.ready) return;
      const seed = parseRouteCode(this.code.value);
      if (seed === null) { this.refresh(); this.code.focus(); return; }
      const ruleset = routeRuleset(this.code.value);
      this.menuDraft = formatRouteCode(seed, ruleset);
      this.ui.callbacks.onStart?.(event.submitter?.value === 'zen' ? 'zen' : 'expedition', seed, ruleset);
    });
  }

  openIncoming() {
    if (this.incoming.status === 'missing' || this.ui.screen !== 'menu') return;
    this.open();
    this.ui.previousFocus = this.ui.element.querySelector('.menu-screen [data-action="routes"]');
    if (this.incoming.status === 'invalid') {
      this.error.textContent = 'This link has an invalid or unsupported route code. Try the daily route or enter a valid ER2 or classic ER1 code.';
    }
    this.incoming = { status: 'missing' };
  }

  open() {
    if (!this.ui.ready || !['menu', 'paused', 'results'].includes(this.ui.screen)) return;
    this.sharing = this.ui.screen !== 'menu';
    const seed = this.sharing ? this.ui.callbacks.getRouteSeed?.() : null;
    if (this.sharing && !Number.isInteger(seed)) return;
    const today = dailyRoute();
    this.generation++;
    this.day.textContent = today.day;
    this.dialog.querySelector('.route-daily').hidden = this.sharing;
    this.dialog.classList.toggle('is-sharing', this.sharing);
    this.launch.hidden = this.sharing;
    this.code.readOnly = this.sharing;
    this.refreshHistory();
    this.dialog.querySelector('#routes-title').textContent = this.sharing ? 'Pass on the river.' : 'Chart your course.';
    this.dialog.querySelector('#routes-intro').textContent = this.sharing ?
      'Share the exact course from this outing. Your score and personal data are not included.' :
      'Choose today’s route or enter a shared code. The same code recreates the same course.';
    this.code.value = this.sharing ? formatRouteCode(seed, this.ui.callbacks.getRouteRuleset?.()) : this.menuDraft ?? formatRouteCode(today.seed);
    this.refresh();
    this.ui.openDialog('routes');
    this.dialog.querySelector('.route-dialog-body').scrollTop = 0;
  }

  refresh() {
    const seed = parseRouteCode(this.code.value);
    const valid = seed !== null;
    this.ruleset = routeRuleset(this.code.value);
    this.code.setAttribute('aria-invalid', String(!valid));
    this.error.textContent = valid ? '' : 'Enter ER2 (or classic ER1) followed by eight hexadecimal digits (0–9, A–F).';
    this.link.value = valid ? routeLink(location.href, seed, this.ruleset) : '';
    this.copy.disabled = !valid;
    this.startButtons.forEach(button => button.disabled = !valid);
    this.status.textContent = '';
    this.drawPreview(seed, this.ruleset);
    this.renderRecord(seed);
    this.renderGhost(seed);
  }

  refreshHistory() {
    this.history = ['whitewater', 'classic'].flatMap(ruleset =>
      (this.ui.callbacks.getRouteRecords?.(ruleset) ?? []).map(entry => ({ ...entry, ruleset })));
    this.ghosts = ['whitewater', 'classic'].flatMap(ruleset =>
      (this.ui.callbacks.getGhostSummaries?.(ruleset) ?? []).map(entry => ({ ...entry, ruleset })));
    this.recent.replaceChildren(new Option('Revisit a course', ''));
    for (const entry of this.history) {
      const code = formatRouteCode(entry.seed, entry.ruleset);
      this.recent.add(new Option(code + ' · ' + this.distanceLabel(entry.bestDistance), code));
    }
    this.recentRow.hidden = this.sharing || !this.history.length;
  }

  distanceLabel(distance) {
    return distance >= 1000 ? (distance / 1000).toFixed(2) + ' km' : Math.floor(distance) + ' m';
  }

  renderRecord(seed) {
    const entry = this.history.find(item => item.seed === seed && item.ruleset === this.ruleset);
    this.recent.value = entry ? formatRouteCode(seed, this.ruleset) : '';
    this.recordStats.hidden = !entry;
    this.recordEmpty.hidden = Boolean(entry);
    this.attempts.textContent = entry ? entry.attempts.toLocaleString('en-US') + (entry.attempts === 1 ? ' outing' : ' outings') : '';
    this.recordEmpty.textContent = seed === null ? 'Enter a valid route to see its course records.' : 'No scored expedition on this course yet.';
    if (!entry) return;
    this.bestDistance.textContent = this.distanceLabel(entry.bestDistance);
    this.bestScore.textContent = entry.bestScore.toLocaleString('en-US');
    this.bestGates.textContent = entry.bestGates.toLocaleString('en-US');
  }

  renderGhost(seed) {
    this.ghostCard.hidden = seed === null || this.sharing;
    if (this.ghostCard.hidden) return;
    const ghost = this.ghosts.find(item => item.seed === seed && item.ruleset === this.ruleset);
    if (!ghost) {
      this.ghostSummary.textContent = 'Paddle an expedition of at least 20 m to establish your ghost.';
      return;
    }
    const availability = this.ui.settings.ghost ? 'Ready to race' : 'Hidden in Settings';
    this.ghostSummary.textContent = availability + ' · ' + this.distanceLabel(ghost.recordedDistance) +
      ' recorded' + (ghost.truncated ? ' (first 5 min)' : '') + '.';
  }

  drawPreview(seed, ruleset = 'whitewater') {
    const key = ruleset + ':' + seed;
    if (key === this.previewSeed && this.summary.textContent) return;
    this.previewSeed = key;
    this.marks.replaceChildren();
    if (seed === null) {
      this.summary.textContent = 'Enter a valid code to preview';
      return;
    }
    const objects = previewRoute(seed, ruleset);
    let gates = 0, hazards = 0, energy = 0;
    const y = lane => 52 - lane * 40;
    for (const object of objects) {
      const x = 12 + 336 * object.distance / PREVIEW_DISTANCE;
      const cy = y(object.lane);
      if (object.type === 'gate') {
        gates++;
        const top = y(object.lane + object.gateHalfWidth);
        const bottom = y(object.lane - object.gateHalfWidth);
        this.marks.append(marker('line', { x1: x, x2: x, y1: top, y2: bottom, class: 'route-gate-line' }),
          marker('circle', { cx: x, cy: top, r: 3, class: 'route-gate-dot' }),
          marker('circle', { cx: x, cy: bottom, r: 3, class: 'route-gate-dot' }));
      } else if (object.type === 'energy') {
        energy++;
        this.marks.append(marker('rect', { x: x - 3, y: cy - 3, width: 6, height: 6, transform: 'rotate(45 ' + x + ' ' + cy + ')', class: 'route-energy-mark' }));
      } else {
        hazards++;
        this.marks.append(marker('circle', { cx: x, cy, r: 3.7, class: 'route-hazard-mark' }));
      }
    }
    this.summary.textContent = gates + ' gates · ' + hazards + ' hazards · ' + energy + ' energy';
  }

  async copyLink() {
    const value = this.link.value;
    if (!value) return;
    const generation = this.generation;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch { /* The link remains selectable without clipboard permission. */ }
    if (!this.dialog.open || generation !== this.generation || value !== this.link.value) return;
    if (copied) {
      this.status.textContent = 'Course link copied.';
    } else {
      this.link.focus();
      this.link.select();
      this.status.textContent = 'Link selected. Use your device’s Copy command to share it.';
    }
  }
}
