import test from 'node:test';
import assert from 'node:assert/strict';
import {buildNightChorus,nightAmbienceGain} from '../src/game/night-audio.js';

test('night chorus is deterministic stereo audio with a silent loop seam',()=>{
  const [l,r]=buildNightChorus(16000,4),[l2,r2]=buildNightChorus(16000,4);
  assert.equal(l.length,64000);assert.deepEqual(l,l2);assert.deepEqual(r,r2);
  assert.notDeepEqual(l,r);assert.ok(l.some(v=>Math.abs(v)>.05));
  assert.ok(l.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
  for(const c of [l,r]){assert.equal(c[0],0);assert.equal(c[c.length-1],0);}
  assert.throws(()=>buildNightChorus(0));
});
test('night chorus recedes with speed, weather, pause and whitewater',()=>{
  assert.equal(nightAmbienceGain(),0);
  const clear=nightAmbienceGain({lighting:'night'});
  assert.ok(clear>0&&clear<.1);
  for(const patch of [{paused:true},{speed:30},{weather:{rain:1}},{weather:{storm:1}},{weather:{wind:-1}},{rapid:{intensity:1}}]){
    const value=nightAmbienceGain({lighting:'night',...patch});assert.ok(value>=0&&value<clear);
  }
});
