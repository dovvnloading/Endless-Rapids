import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PhotoMode, PHOTO_TIME_SCALE, PHOTO_LIMITS } from '../src/game/photo-mode.js';
import { Simulation } from '../src/game/simulation.js';
import { createPhotoLens, updatePhotoLens } from '../src/render/photo-lens.js';

test('photography advances the actual river at a positive, greatly reduced rate',()=>{
  const photo=new PhotoMode(),normal=new Simulation({seed:23,mode:'zen'}),slow=new Simulation({seed:23,mode:'zen'});
  assert.equal(photo.enter('playing',null),true);
  for(let i=0;i<120;i++){normal.step(1/60);slow.step(photo.simulationDelta(1/60));}
  assert.ok(slow.state.distance>0);
  assert.ok(Math.abs(slow.state.elapsed-normal.state.elapsed*PHOTO_TIME_SCALE)<1e-8);
  assert.ok(slow.state.distance/normal.state.distance<.12);
  photo.exit();assert.equal(photo.simulationDelta(.1),.1);
});
test('photography is disabled in trials and outside active gameplay',()=>{
  const photo=new PhotoMode();
  for(const screen of ['menu','paused','results'])assert.equal(photo.enter(screen,null),false);
  assert.equal(photo.enter('playing',{id:'race-the-current'}),false);
  assert.equal(photo.timeScale,1);
  assert.equal(photo.enter('playing',null),true);
  assert.equal(photo.enter('playing',null),false);
});
test('camera, zoom, elevation and exposure are finite and bounded',()=>{
  const photo=new PhotoMode();photo.enter('playing',null);
  photo.aim(100,-100);assert.equal(photo.yaw,PHOTO_LIMITS.yaw[1]);assert.equal(photo.pitch,PHOTO_LIMITS.pitch[0]);
  photo.aim(NaN,Infinity);assert.equal(photo.yaw,PHOTO_LIMITS.yaw[1]);assert.equal(photo.pitch,PHOTO_LIMITS.pitch[0]);
  for(const key of ['fov','height','exposure','glow']){
    photo.set(key,1000);assert.equal(photo[key],PHOTO_LIMITS[key][1]);
    photo.set(key,-1000);assert.equal(photo[key],PHOTO_LIMITS[key][0]);
    photo.set(key,NaN);assert.equal(photo[key],PHOTO_LIMITS[key][0]);
  }
  photo.resetAim();assert.equal(photo.yaw,0);assert.equal(photo.fov,48);assert.equal(photo.height,5.2);
  photo.exit();assert.equal(photo.simulationDelta(NaN),0);
});
test('lens projection follows the visible sun, never flares behind the camera',()=>{
  const camera=new THREE.PerspectiveCamera(60,1.5,.35,2400),pass=createPhotoLens(),photo=new PhotoMode();
  try{
    assert.equal(pass.enabled,false);
    camera.lookAt(0,0,1);
    updatePhotoLens(pass,camera,new THREE.Vector3(0,0,1),photo,960,640);
    assert.ok(pass.uniforms.sunUV.value.distanceTo(new THREE.Vector2(.5,.5))<1e-8);
    assert.equal(pass.uniforms.sunVisible.value,1);
    updatePhotoLens(pass,camera,new THREE.Vector3(0,0,-1),photo,960,640);
    assert.equal(pass.uniforms.sunVisible.value,0);
    updatePhotoLens(pass,camera,new THREE.Vector3(1,0,.01).normalize(),photo,960,640);
    assert.equal(pass.uniforms.sunVisible.value,0);
  }finally{pass.dispose();}
});
