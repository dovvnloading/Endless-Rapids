import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lightingProfile, normalizeLighting } from '../src/render/night-lighting.js';
import { createAerialUniforms, aerialGLSL } from '../src/render/aerial-perspective.js';
import { createWeatherUniforms, weatherGLSL } from '../src/render/sky-weather.js';
import { NightLife, fireflyAnchor, fireflyCount, FIREFLY_CAPACITY } from '../src/render/night-life.js';
import { riverCenter, riverWidth } from '../src/game/river.js';

test('night is an explicit, reversible lighting profile; daylight remains the default',()=>{
  assert.equal(normalizeLighting(undefined),'day');assert.equal(normalizeLighting('invalid'),'day');
  const day=lightingProfile('day'),night=lightingProfile('night');
  assert.equal(day.key,3.2);assert.equal(day.exposure,1.03);
  assert.ok(night.key>0&&night.key<day.key&&night.hemi>0&&night.fill>0);
  assert.ok(night.direction[1]>0);assert.notDeepEqual(night.direction,day.direction);
  assert.ok(night.threshold>0&&night.bloom>day.bloom);
});

test('sky, weather and custom radiance expose a bounded night blend',()=>{
  const u=createAerialUniforms(),weather=createWeatherUniforms();
  assert.equal(u.uAerialNight.value,0);assert.equal(weather.uWeatherNight.value,0);
  assert.match(aerialGLSL,/moonRadiance\(/);assert.match(aerialGLSL,/starRadiance\(/);
  assert.match(aerialGLSL,/moonlitSurface\(/);assert.match(weatherGLSL,/uWeatherNight/);
});

test('firefly anchors are deterministic, bank-bound and stable at negative or large distances',()=>{
  for(const cell of [-100,-1,0,1,99999])for(const side of [-1,1])for(let i=0;i<5;i++){
    const a=fireflyAnchor(cell,side,i);
    assert.deepEqual(a,fireflyAnchor(cell,side,i));
    assert.ok(Number.isFinite(a.y)&&a.z>=cell*24&&a.z<(cell+1)*24);
    assert.ok((a.x-riverCenter(a.z))*side>riverWidth(a.z));
  }
  assert.equal(fireflyCount('high'),5);assert.equal(fireflyCount('balanced'),3);assert.equal(fireflyCount('low'),0);
});

test('night motes are bounded, reuse buffers, obey quality, weather and reduced motion',()=>{
  const scene=new THREE.Scene(),life=new NightLife(scene);
  const options={night:true,quality:'high',weather:{rain:0,storm:0,fog:0},pixelRatio:1,motion:false,beauty:true};
  try{
    life.update(100,1,options);
    assert.equal(life.points.visible,true);assert.equal(life.geometry.drawRange.count,FIREFLY_CAPACITY);
    const positions=life.position.array.slice(),buffer=life.position;
    life.update(100,100,options);assert.deepEqual(life.position.array,positions);
    life.update(130,101,{...options,quality:'balanced',motion:true});
    assert.equal(life.position,buffer);assert.equal(life.geometry.drawRange.count,48);
    for(const patch of [{quality:'low'},{night:false},{beauty:false},{weather:{rain:1,storm:1,fog:0}}]){
      life.update(130,103,{...options,...patch});assert.equal(life.points.visible,false);
    }
    life.update(130,103,options);assert.equal(life.points.visible,true);
  }finally{life.dispose();}
  assert.equal(scene.children.length,0);
});
