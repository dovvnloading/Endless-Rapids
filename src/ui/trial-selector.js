import { TRIALS, MEDALS, metricLabel, thresholdLabel, TIME_TRIAL } from '../game/trials.js';

const medalMarkup = trial => [1,2,3].map(rank =>
  '<div class="trial-medal-goal"><span class="trial-medal-chip" data-medal="' + rank + '" aria-hidden="true"></span><span>' +
  MEDALS[rank] + '</span><strong>' + thresholdLabel(trial, rank) + '</strong></div>').join('');

export function trialDialogMarkup(closeIcon) {
  return '<dialog class="game-dialog trial-dialog" id="trials-dialog" aria-labelledby="trials-title" aria-describedby="trials-intro">' +
    '<button type="button" class="icon-button dialog-close" data-action="close" aria-label="Close River Trials" autofocus>' + closeIcon + '</button>' +
    '<span class="eyebrow">THE RIVER TRIALS · SIX DESCENTS</span><h2 id="trials-title">Find your edge.</h2>' +
    '<p class="dialog-intro" id="trials-intro">Three classic courses. Three wildwater challenges. Finish each descent to earn a medal.</p>' +
    '<div class="trial-overview"><span data-trials="summary"></span><div class="trial-overview-track" aria-hidden="true"><span data-trials="progress"></span></div></div>' +
    '<div class="trial-grid">' + TRIALS.map(trial =>
      '<article class="trial-card" data-trial-card="' + trial.id + '">' +
      '<div class="trial-card-top"><span class="trial-number">' + trial.number + '</span><div><span class="route-label">' + trial.category + '</span><h3>' + trial.name + '</h3></div></div>' +
      '<span class="trial-distance">' + trial.distance + ' <small>m · ' + (trial.ruleset === 'classic' ? 'CLASSIC' : 'WILDWATER') + '</small></span><p class="trial-description">' + trial.description + '</p>' +
      '<div class="trial-medal-goals">' + medalMarkup(trial) + '</div>' +
      '<div class="trial-record" data-trial-record="' + trial.id + '"><span class="route-label">PERSONAL BEST</span><strong data-trial-best>Not yet recorded</strong><small data-trial-attempts></small>' +
      (trial.id === TIME_TRIAL.id ? '<small class="trial-ghost-status" data-trial-ghost></small>' : '') + '</div>' +
      '<button type="button" class="primary-button" data-launch-trial="' + trial.id + '" aria-label="Start ' + trial.name + '">START TRIAL</button></article>').join('') +
    '</div><p class="trial-footnote">Original trials retain classic physics. Wildwater trials include live rapids and weather. Medals are separate from endless records. All results stay on this device.</p></dialog>';
}

export class TrialSelector {
  constructor(ui) {
    this.ui = ui;
    this.dialog = ui.element.querySelector('#trials-dialog');
    this.dialog.addEventListener('click', event => {
      const button = event.target.closest('[data-launch-trial]');
      if (button && this.ui.ready && ['menu','results'].includes(this.ui.screen)) this.ui.callbacks.onTrial?.(button.dataset.launchTrial);
    });
  }

  open() {
    if (!this.ui.ready || !['menu','results'].includes(this.ui.screen)) return;
    const records = this.ui.callbacks.getTrialRecords?.() ?? {};
    const ghost = this.ui.callbacks.getTrialGhostSummary?.();
    let total = 0;
    for (const trial of TRIALS) {
      const record = records[trial.id];
      const rank = record?.medal ?? 0;
      total += rank;
      const row = this.dialog.querySelector('[data-trial-record="' + trial.id + '"]');
      row.dataset.medal = rank;
      row.querySelector('[data-trial-best]').textContent = record?.bestMetric != null ?
        MEDALS[rank] + ' · ' + metricLabel(trial, record.bestMetric) : 'Not yet recorded';
      row.querySelector('[data-trial-attempts]').textContent = record ?
        record.finishes + ' finished / ' + record.attempts + ' attempts' : 'No completed attempts';
      if (trial.id === TIME_TRIAL.id) row.querySelector('[data-trial-ghost]').textContent =
        ghost ? (this.ui.settings.ghost ? 'Fastest-run ghost ready' : 'Ghost hidden in Settings') : 'Finish once to unlock a ghost';
    }
    this.dialog.querySelector('[data-trials="summary"]').textContent = total + ' / ' + TRIALS.length * 3 + ' medal points';
    this.dialog.querySelector('[data-trials="progress"]').style.width = (total / (TRIALS.length * 3) * 100) + '%';
    this.ui.openDialog('trials');
    this.dialog.scrollTop = 0;
  }
}
