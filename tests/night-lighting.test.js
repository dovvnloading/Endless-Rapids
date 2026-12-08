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

test('headlamp falloff and warm landmark light are bounded and stable',async()=>{
  const {LAMP,BANK,distanceAttenuation,spotAttenuation,bankLightStrength}=await import('../src/render/night-local-lights.js');
  assert.equal(spotAttenuation(1),1);assert.equal(spotAttenuation(0),0);
  assert.ok(spotAttenuation(Math.cos(LAMP.angle*.8))>0&&spotAttenuation(Math.cos(LAMP.angle*.8))<1);
  assert.ok(distanceAttenuation(8,LAMP.range)>distanceAttenuation(20,LAMP.range));
  assert.equal(distanceAttenuation(LAMP.range,LAMP.range),0);
  assert.equal(bankLightStrength('cabin',30,2),BANK.cabin);
  assert.equal(bankLightStrength('camp',0,2,false),BANK.camp);
  assert.ok(bankLightStrength('camp',60,2)>0&&bankLightStrength('camp',60,2)<BANK.camp);
  assert.equal(bankLightStrength('camp',72,2),0);
});
test('night local lights share fixed shader uniforms, turn off by day and dispose',async()=>{
  const {NightLocalLights,LAMP}=await import('../src/render/night-local-lights.js');
  const scene=new THREE.Scene(),boat=new THREE.Group();scene.add(boat);
  const u=createAerialUniforms(),lights=new NightLocalLights(scene,boat,u);
  const group=new THREE.Group(),anchor=new THREE.Group();group.add(anchor);scene.add(group);group.position.set(20,2,30);
  const riverLife={items:new Map([['cabin',{site:{kind:'cabin',side:1,z:30,seed:0},group,parts:{'cabin-lantern':anchor}}]])};
  const options={night:true,enabled:true,quality:'high',motion:false,beauty:true};
  try{
    lights.update({z:0},0,riverLife,options);
    assert.equal(lights.activeLamp,true);assert.equal(u.uNightLamp.value.w,LAMP.power);
    assert.equal(lights.activeBanks,1);assert.ok(u.uNightBanks.value[1].w>0);
    assert.equal(lights.spot.castShadow,false);
    boat.position.z=100;lights.update({z:100},10,riverLife,options);
    assert.ok(u.uNightLamp.value.z>100);
    lights.update({z:0},0,riverLife,{...options,quality:'low'});
    assert.equal(lights.activeLamp,true);assert.equal(lights.activeBanks,0);
    lights.update({z:0},0,riverLife,{...options,enabled:false});
    assert.equal(u.uNightLamp.value.w,0);assert.equal(lights.spot.visible,true);
    lights.update({z:0},0,riverLife,{...options,night:false});
    assert.equal(lights.spot.visible,false);assert.equal(lights.kit.visible,false);
    assert.ok(u.uNightBanks.value.every(v=>v.w===0));
  }finally{lights.dispose();}
  assert.equal(boat.children.length,0);assert.equal(scene.children.length,2);
});

test('headlamp scattering clips to visible surfaces, and only activates in weather',async()=>{
  const {lampRayInterval,lampFogDensity,LAMP}=await import('../src/render/night-local-lights.js');
  assert.equal(lampRayInterval([0,0,-60],[0,0,-50],[0,0,0]),null);
  assert.deepEqual(lampRayInterval([0,0,-60],[0,0,10],[0,0,0]),[60-LAMP.range,70]);
  assert.deepEqual(lampRayInterval([0,0,0],[0,0,10],[0,0,0]),[0,10]);
  assert.equal(lampRayInterval([0,0,0],[0,0,0],[0,0,0]),null);
  assert.equal(lampRayInterval([50,0,-50],[50,0,50],[0,0,0]),null);
  assert.equal(lampFogDensity(null),0);assert.equal(lampFogDensity({fog:0,rain:0,storm:0}),0);
  assert.equal(lampFogDensity({fog:.02,rain:0,storm:0}),0);
  assert.ok(lampFogDensity({fog:1})>lampFogDensity({rain:1}));
  assert.ok(lampFogDensity({fog:1,rain:1,storm:1})<=.023);
});
