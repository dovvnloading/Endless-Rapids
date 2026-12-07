import assert from 'node:assert/strict';
import test from 'node:test';
import { ControllerInput, pollGamepads, mergePaddlingInput } from '../src/game/controller.js';

function idle(active = false, lost = false) {
  return { steer: 0, boost: false, brake: false, lookX: 0, lookY: 0, actions: [], active, lost };
}

function pad(index = 0, options = {}) {
  const { x = 0, lookX = 0, lookY = 0, buttons = [], mapping = 'standard', id = `pad-${index}`, connected = true } = options;
  return { index, id, mapping, connected, axes: [x, 0, lookX, lookY], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i), value: buttons.includes(i) ? 1 : 0 })) };
}

test("dead zone, response curve and screen-relative steering", () => {
    const c = new ControllerInput();
    c.poll([pad()]);
    assert.equal(c.poll([pad(0, { x: .17 })]).steer, 0);
    assert.equal(c.poll([pad(0, { x: .17 })]).active, false);
    const half = c.poll([pad(0, { x: -.5 })]).steer;
    assert.ok(half > 0 && half < .5);
    assert.equal(c.poll([pad(0, { x: 1 })]).steer, -1);
    assert.equal(c.poll([pad(0, { x: -1 })]).steer, 1);
    assert.equal(c.poll([pad(0, { x: 1, buttons: [14] })]).steer, 1);
    assert.equal(c.poll([pad(0, { buttons: [14, 15] })]).steer, 0);
  });

test("held controls on initial connection never claim or activate until released", () => {
    const c = new ControllerInput();
    assert.deepEqual(c.poll([pad(0, { buttons: [9, 7] })]), idle());
    assert.deepEqual(c.poll([pad(0, { buttons: [9, 7] })]), idle());
    c.poll([pad()]);
    assert.deepEqual(c.poll([pad(0, { buttons: [9, 7] })]).actions, ['pause']);
    assert.equal(c.poll([pad(0, { buttons: [9, 7] })]).boost, true);
    assert.deepEqual(c.poll([pad(0, { buttons: [9, 7] })]).actions, []);
  });

test("pause, journal, back and confirm are rising-edge actions", () => {
    const c = new ControllerInput();
    c.poll([pad()]);
    for (const [button, action] of [[9, 'pause'], [3, 'journal'], [1, 'back'], [0, 'confirm']]) {
      assert.deepEqual(c.poll([pad(0, { buttons: [button] })]).actions, [action]);
      assert.deepEqual(c.poll([pad(0, { buttons: [button] })]).actions, []);
      c.poll([pad()]);
    }
  });

test("screen and focus resets retain owner but suppress every held control", () => {
    const c = new ControllerInput();
    c.poll([pad()]);
    c.poll([pad(0, { x: -.8, buttons: [7, 9] })]);
    c.reset();
    assert.deepEqual(c.poll([pad(0, { x: -.8, buttons: [7, 9] })]), idle(true));
    assert.deepEqual(c.poll([pad(0, { buttons: [7] })]), idle(true));
    c.poll([pad()]);
    assert.deepEqual(c.poll([pad(0, { buttons: [9] })]).actions, ['pause']);
    assert.equal(c.poll([pad(0, { buttons: [6] })]).brake, true);
  });

test("multiple devices cannot steal ownership; disconnect signals exactly once", () => {
    const c = new ControllerInput();
    c.poll([pad(), pad(2)]);
    c.poll([pad(), pad(2, { buttons: [7] })]);
    assert.equal(c.poll([pad(0, { x: -1 }), pad(2)]).steer, 0);
    assert.deepEqual(c.poll([pad(0, { x: -1 })]), idle(false, true));
    assert.deepEqual(c.poll([pad(0, { x: -1 })]), idle());
    c.poll([pad()]);
    assert.equal(c.poll([pad(0, { x: -1 })]).steer, 1);
  });

test("a replacement device in the same slot is a disconnect, not a takeover", () => {
    const c = new ControllerInput();
    c.poll([pad()]);
    c.poll([pad(0, { buttons: [7] })]);
    assert.deepEqual(c.poll([pad(0, { id: 'replacement', buttons: [9] })]), idle(false, true));
    assert.deepEqual(c.poll([pad(0, { id: 'replacement', buttons: [9] })]), idle());
  });

test("unsupported devices, sparse arrays, malformed axes and blocked API are safe", () => {
    const c = new ControllerInput();
    assert.deepEqual(c.poll([null, pad(1, { mapping: '', x: -1 }), pad(2, { connected: false })]), idle());
    assert.deepEqual(c.poll([pad(0, { x: NaN })]), idle());
    assert.deepEqual(c.poll([pad(0, { x: Infinity })]), idle());
    assert.deepEqual(pollGamepads({}), []);
    assert.deepEqual(pollGamepads({ getGamepads() { throw Error('blocked'); } }), []);
    assert.equal(pollGamepads({ getGamepads() { return [pad()]; } }).length, 1);
  });

test("standard face buttons, trigger threshold and brake coexist with steering", () => {
    const c = new ControllerInput();
    c.poll([pad()]);
    const p = pad(0, { buttons: [2, 14] });
    p.buttons[7].value = .49;
    assert.equal(c.poll([p]).boost, false);
    p.buttons[7].value = .5;
    const result = c.poll([p]);
    assert.equal(result.boost, true);
    assert.equal(result.brake, true);
    assert.equal(result.steer, 1);
    assert.equal(c.poll([pad(0, { buttons: [0] })]).boost, true);
  });

test("keyboard and touch override steering without disabling controller actions", () => {
    const touch = { steer: 0, boost: false, brake: false };
    const controller = { steer: -.7, boost: true, brake: false };
    assert.deepEqual(mergePaddlingInput(new Set(), touch, controller), { steer: -.7, boost: true, brake: false });
    assert.deepEqual(mergePaddlingInput(new Set(['KeyA']), touch, controller), { steer: 1, boost: true, brake: false });
    assert.equal(mergePaddlingInput(new Set(['KeyA', 'KeyD']), touch, controller).steer, 0);
    assert.equal(mergePaddlingInput(new Set(), { ...touch, steer: .4, brake: true }, controller).steer, -.4);
    assert.equal(mergePaddlingInput(new Set(['KeyS']), touch, controller).brake, true);
  });

test('photo button is edge triggered and right stick has independent deadzone',()=>{
  const c=new ControllerInput();c.poll([pad()]);
  assert.deepEqual(c.poll([pad(0,{buttons:[4]})]).actions,['photo']);
  assert.deepEqual(c.poll([pad(0,{buttons:[4]})]).actions,[]);
  c.poll([pad()]);
  const a=c.poll([pad(0,{lookX:.7,lookY:-.5})]);
  assert.ok(a.lookX>0&&a.lookY<0);assert.equal(a.steer,0);
  c.reset();
  assert.deepEqual(c.poll([pad(0,{lookX:.7})]),idle(true));
});
