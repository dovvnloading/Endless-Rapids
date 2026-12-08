import assert from 'node:assert/strict';
import test from 'node:test';
import { TRIALS, TIME_TRIAL, getTrial, evaluateTrial, medalFor, trialProgress, validTrialMetric } from '../src/game/trials.js';
import { Simulation, GAME } from '../src/game/simulation.js';
import { riverCenter, clamp } from '../src/game/river.js';
import { GhostRecorder } from '../src/game/ghost.js';
import { STORAGE_KEYS, PERSISTENCE_VERSION, loadTrialRecords, recordTrialResult, loadTrialGhost, recordTrialGhost, loadRecords, loadRouteRecords, loadGhostSummaries } from '../src/game/persistence.js';

const [descent, precision, speed] = TRIALS;
const state = (trial, patch = {}) => ({ mode: 'expedition', seed: trial.seed, distance: trial.distance, z: trial.distance, elapsed: 40, health: 100, bestCombo: 5, over: false, ...patch });
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
};

test('fixed trial catalog is version-stable, immutable and has inclusive medal thresholds', () => {
  assert.equal(getTrial('unknown'), null);
  assert.deepEqual(TRIALS.slice(0,3).map(t => [t.id,t.seed,t.distance]), [['first-descent',42,330],['thread-the-needle',21765,550],['race-the-current',491,660]]);
  assert.ok(Object.isFrozen(TRIALS) && TRIALS.every(t => Object.isFrozen(t) && Object.isFrozen(t.thresholds)));
  for (const [trial,values] of [[descent,[[1,1],[64,1],[65,2],[89,2],[90,3],[100,3]]],[precision,[[0,0],[1,0],[2,1],[3,1],[4,2],[5,3]]],[speed,[[60001,0],[60000,1],[46001,1],[46000,2],[40001,2],[40000,3]]]]) {
    for (const [metric,medal] of values) assert.equal(medalFor(trial,metric),medal);
  }
  assert.equal(medalFor(descent,101),0);
  assert.equal(medalFor(precision,6),0);
  assert.equal(medalFor(speed,1),0);
});

test('finishing is required; wrecks win over simultaneous finish, pauses and abandon never award medals', () => {
  assert.equal(evaluateTrial(descent,state(descent,{distance:329.99})),null);
  assert.equal(evaluateTrial(descent,state(descent,{distance:329.99}),true).status,'abandoned');
  const wreck=evaluateTrial(descent,state(descent,{over:true,health:0}));
  assert.deepEqual([wreck.status,wreck.medal,wreck.metric],['wrecked',0,null]);
  assert.equal(evaluateTrial(descent,state(descent,{mode:'zen'})),null);
  assert.equal(evaluateTrial(descent,state(descent,{seed:0})),null);
  assert.equal(evaluateTrial(descent,state(descent,{elapsed:NaN})),null);
  assert.equal(evaluateTrial(precision,state(precision,{bestCombo:4})).medal,2);
  assert.equal(evaluateTrial(speed,state(speed,{elapsed:40.001})).medal,2);
  assert.equal(evaluateTrial(speed,state(speed,{elapsed:40})).medal,3);
  assert.equal(trialProgress(descent,state(descent,{distance:165})).fraction,.5);
});

test('finite course stops at the first crossing substep, not the end of the render frame', () => {
  const sim = new Simulation({seed:descent.seed, ruleset:descent.ruleset}), endless=new Simulation({seed:descent.seed, ruleset:descent.ruleset});
  while(sim.state.distance < descent.distance && !sim.state.over) sim.step(.075,{},descent.distance);
  assert.equal(sim.state.over,false);
  assert.ok(sim.state.distance >= descent.distance && sim.state.distance-descent.distance <= sim.state.speed*GAME.maxStep+.01);
  assert.ok(sim.state.gates > 0,'finish-line gate is processed before results');
  const frozen={...sim.state};
  sim.step(.25,{boost:true},descent.distance);
  assert.deepEqual(sim.state,frozen);
  while(endless.state.distance < descent.distance) endless.step(.075,{});
  endless.step(.25,{});
  assert.ok(endless.state.distance>sim.state.distance);
});

// A deterministic line-following test driver proves that each gold target is
// attainable using real steering, collision, stamina, gate and scoring rules.
// It is a regression fixture, not a claim about human playtest difficulty.
function drive(trial, surge = false, recorder = null) {
  const simulation=new Simulation({seed:trial.seed, ruleset:trial.ruleset});
  let boost=false;
  while(!simulation.state.over && simulation.state.distance<trial.distance && simulation.state.elapsed<150) {
    const s=simulation.state;
    const gate=simulation.objects.find(o=>o.type==='gate'&&!o.passed&&o.z>=s.z);
    const ahead=simulation.objects.find(o=>['rock','log'].includes(o.type)&&o.z>s.z-1&&o.z<s.z+20);
    let desired=gate?gate.x-riverCenter(gate.z):0;
    if(ahead && ahead.z-s.z<18 && ahead.safeX!==undefined) {
      const dx=desired-(ahead.x-riverCenter(ahead.z));
      if(Math.abs(dx)<ahead.radius+(ahead.length||0)/2+1.5 || ahead.z-s.z<9) desired=ahead.safeX-riverCenter(ahead.z);
    }
    const error=desired-(s.x-riverCenter(s.z));
    if(surge){if(s.stamina<8)boost=false;if(s.stamina>30)boost=true;}
    simulation.step(1/60,{steer:clamp(error*.5-s.velocityX*.075,-1,1),boost},trial.distance);
    recorder?.observe(simulation.state);
  }
  return simulation.state;
}

test('all three gold medals are reachable in the actual simulation with standard physics', () => {
  for(const trial of TRIALS.slice(0,3)) {
    const finish=drive(trial,trial===speed);
    const result=evaluateTrial(trial,finish);
    assert.ok(result,trial.name+' must reach a terminal state');
    assert.equal(result.status,'finished',trial.name);
    assert.equal(result.medal,3,trial.name+' '+JSON.stringify(result));
    assert.ok(finish.health>0);
  }
});

test('trial persistence keeps independent bests, counts terminal failures, ignores aborts and leaves endless records alone', () => {
  const store=storage();
  assert.deepEqual(loadTrialRecords(store),{});
  assert.equal(recordTrialResult(descent.id,state(descent,{distance:12}),store),null);
  assert.equal(recordTrialResult('unknown',state(descent),store),null);
  const bronze=recordTrialResult(descent.id,state(descent,{health:40}),store);
  assert.equal(bronze.current.medal,1);
  const gold=recordTrialResult(descent.id,state(descent,{health:95}),store);
  assert.equal(gold.previous.medal,1);
  assert.equal(gold.current.medal,3);
  recordTrialResult(descent.id,state(descent,{health:0,over:true,distance:10}),store);
  recordTrialResult(descent.id,state(descent,{health:65}),store);
  recordTrialResult(speed.id,state(speed,{elapsed:45}),store);
  recordTrialResult(speed.id,state(speed,{elapsed:55}),store);
  const records=loadTrialRecords(store);
  assert.deepEqual(records[descent.id],{attempts:4,finishes:3,bestMetric:95,medal:3});
  assert.deepEqual(records[speed.id],{attempts:2,finishes:2,bestMetric:45000,medal:2});
  assert.deepEqual(loadRecords(store),{bestDistance:0,bestScore:0,runs:0,bestGates:0});
  assert.deepEqual(loadRouteRecords(store),[]);
  assert.deepEqual(loadGhostSummaries(store),[]);
  records[descent.id].bestMetric=1;
  assert.equal(loadTrialRecords(store)[descent.id].bestMetric,95);
});

test('damaged trial data is bounded and medals are derived rather than trusted; quota fallback retains progress', () => {
  const store=storage();
  store.setItem(STORAGE_KEYS.trials,JSON.stringify({version:PERSISTENCE_VERSION,value:{entries:{
    [descent.id]:{attempts:2,finishes:999,bestMetric:65,medal:3},
    [speed.id]:{attempts:1,finishes:1,bestMetric:1,medal:3},
    unknown:{attempts:99,finishes:99,bestMetric:100,medal:3}
  }}}));
  assert.deepEqual(loadTrialRecords(store),{
    [descent.id]:{attempts:2,finishes:2,bestMetric:65,medal:2},
    [speed.id]:{attempts:1,finishes:1,bestMetric:null,medal:0}
  });
  store.setItem=()=>{throw Error('Quota');};
  recordTrialResult(descent.id,state(descent,{health:99}),store);
  assert.equal(loadTrialRecords(store)[descent.id].medal,3);
  assert.equal(loadTrialRecords(store)[descent.id].attempts,3);
});

test('time trial ghost uses fastest completed path, never ordinary expedition ghost history', () => {
  const store=storage();
  function run(surge) {
    const rec=new GhostRecorder(TIME_TRIAL.seed,new Simulation({seed:TIME_TRIAL.seed, ruleset:TIME_TRIAL.ruleset}).state);
    const finish=drive(TIME_TRIAL,surge,rec);
    return {finish,trace:rec.finish(finish)};
  }
  const slow=run(false), fast=run(true);
  assert.ok(slow.trace && fast.trace);
  assert.ok(fast.trace.finishTime<slow.trace.finishTime);
  assert.equal(recordTrialGhost(slow.trace,slow.finish,store),true);
  assert.equal(recordTrialGhost(slow.trace,slow.finish,store),false);
  assert.equal(recordTrialGhost(fast.trace,fast.finish,store),true);
  assert.equal(recordTrialGhost(slow.trace,slow.finish,store),false);
  assert.equal(recordTrialGhost(fast.trace,{...fast.finish,over:true,health:0},store),false);
  assert.equal(recordTrialGhost(fast.trace,{...fast.finish,distance:650},store),false);
  assert.equal(loadTrialGhost(store).finishTime,fast.trace.finishTime);
  assert.deepEqual(loadGhostSummaries(store),[]);
  const copy=loadTrialGhost(store);
  copy.samples[0][2]=0;
  assert.notEqual(loadTrialGhost(store).samples[0][2],0);
  store.setItem(STORAGE_KEYS.trialGhost,JSON.stringify({version:PERSISTENCE_VERSION,value:{trace:{...fast.trace,seed:0}}}));
  assert.equal(loadTrialGhost(store),null);
});

// A slow renderer must not change fixed-course outcomes when physics uses its
// full bounded catch-up budget. All three passive smoke runs remain genuine.
test('unsteered trials retain results at the maximum supported frame delta', () => {
  for (const trial of TRIALS.slice(0,3)) {
    const run = dt => {
      const sim = new Simulation({seed:trial.seed, ruleset:trial.ruleset});
      while (!sim.state.over && sim.state.distance < trial.distance && sim.state.elapsed < 150) {
        sim.step(dt,{},trial.distance);
      }
      return evaluateTrial(trial,sim.state);
    };
    const baseline=run(1/60),slow=run(GAME.maxFrame);
    assert.ok(baseline && slow,trial.id);
    assert.equal(slow.status,'finished',trial.id);
    assert.equal(slow.medal,baseline.medal,trial.id);
    assert.equal(slow.metric,baseline.metric,trial.id);
    assert.equal(slow.elapsedMs,baseline.elapsedMs,trial.id);
  }
});
