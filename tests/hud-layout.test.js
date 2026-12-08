import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptsNotice, hudPlacement, impactNotice, paddlingReadings } from '../src/ui/hud-layout.js';
test('portrait trial and river instruments follow measured header and trial bounds', () => {
  const value = hudPlacement({ height:640, headerBottom:116, expeditionBottom:105, trialHeight:51, lowerTop:455, portrait:true, trial:true });
  assert.deepEqual(value, { trialTop:124, riverTop:183, feedbackBottom:193 });
  const ghost = hudPlacement({ height:640, headerBottom:148, expeditionBottom:148, trialHeight:51, lowerTop:455, portrait:true, trial:true });
  assert.equal(ghost.riverTop - value.riverTop, 32);
});
test('desktop and landscape anchor the river panel to the expedition column', () => {
  assert.deepEqual(hudPlacement({ height:390, headerBottom:170, expeditionBottom:91, trialHeight:58, lowerTop:335, portrait:false, trial:true }),
    { trialTop:99, riverTop:101, feedbackBottom:63 });
});
test('damage notices cannot be immediately overwritten by score or scenery notifications', () => {
  assert.equal(acceptsNotice('hit','gate'), false);
  assert.equal(acceptsNotice('hit','biome'), false);
  assert.equal(acceptsNotice('gate','hit'), true);
  assert.equal(acceptsNotice('gate','brace'), true);
  assert.equal(acceptsNotice('hit','hit'), true);
  assert.equal(acceptsNotice(null,'info'), true);
  assert.equal(acceptsNotice('hit','info',false), true);
});
test('paddling status shows actual stamina and actionable state instead of filler', () => {
  assert.deepEqual(paddlingReadings({ stamina:100 }), { stamina:100, caption:'100% · Ready', flow:'Current' });
  assert.equal(paddlingReadings({ stamina:75, boosting:true }).caption,'75% · Surging');
  assert.equal(paddlingReadings({ stamina:0 }).caption,'0% · Release surge');
  assert.equal(paddlingReadings({ stamina:47, bracing:true }).caption,'47% · Bracing');
  assert.equal(paddlingReadings({ stamina:NaN }).stamina,100);
  assert.equal(impactNotice('rock'),'Rock impact');
  assert.equal(impactNotice('hydraulic'),'Lost stability');
  assert.equal(impactNotice('unknown'),'Hull damaged');
});
