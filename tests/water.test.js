import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { riverCenter, riverWidth } from '../src/game/river.js';
import { WATER_LEVEL, rapidStrength, rapidEnergy, channelDepth, surfaceHeight, surfaceSlope, waterFieldGLSL } from '../src/render/water-field.js';
import { createFlowTexture, createBedTexture } from '../src/render/water-textures.js';
import { RiverWater, waterGeometry, WakeTrail } from '../src/render/water.js';
import { RiverParticles } from '../src/render/particles.js';
import { HORIZON_DISTANCE } from '../src/render/aerial-perspective.js';

test('bathymetry is deepest in the channel and fades to a gravel shelf',()=>{
  for(let z=-60;z<=3400;z+=37){
    const x=riverCenter(z),w=riverWidth(z);
    const middle=channelDepth(x,z);
    assert.ok(middle>2.5&&middle<4.5);
    for(const side of [-1,1]){
      const mid=channelDepth(x+side*w*.55,z),edge=channelDepth(x+side*(w+.20),z);
      assert.ok(middle>mid&&mid>edge&&edge>=.065);
      assert.equal(edge,.065);
      assert.equal(surfaceHeight(x+side*w*1.3,z,2.5),WATER_LEVEL);
    }
  }
});

test('irregular wave field remains bounded, dynamic and shared with the shader',()=>{
  let low=1,high=0,movement=0;
  for(let z=0;z<1700;z+=11){
    const x=riverCenter(z),r=rapidStrength(z);
    low=Math.min(low,r);high=Math.max(high,r);
    for(const dx of [-5,0,5]){
      const a=surfaceHeight(x+dx,z,0),b=surfaceHeight(x+dx,z,1.3);
      assert.ok(Number.isFinite(a)&&Math.abs(a)<.8);
      movement+=Math.abs(a-b);
      const slope=surfaceSlope(x+dx,z,2.1);
      assert.ok(slope.every(s=>Number.isFinite(s)&&Math.abs(s)<2.5));
    }
  }
  assert.ok(low<.15&&high>.9&&movement>15);
  assert.match(waterFieldGLSL,/float waveHeight/);
  assert.match(waterFieldGLSL,/float channelDepth/);
  assert.match(waterFieldGLSL,/vec2 waveSlope/);
});

test('adaptive ribbon has finite positions, valid indices, and scalable triangle budgets',()=>{
  let previous=Infinity;
  for(const q of ['high','balanced','low']){
    const g=waterGeometry(q),p=g.attributes.position;
    const triangles=g.index.count/3;
    assert.ok(triangles<previous&&triangles<100000&&triangles>5000,q+' '+triangles);
    previous=triangles;
    assert.ok(g.index.array.every(i=>i<p.count));
    assert.ok(p.array.every(Number.isFinite));
    g.computeBoundingBox();
    assert.equal(g.boundingBox.min.x,-1);assert.equal(g.boundingBox.max.x,1);
    assert.equal(g.boundingBox.min.z,-76);assert.equal(g.boundingBox.max.z,HORIZON_DISTANCE);
    assert.equal(g.boundingBox.min.y,0);
    g.dispose();
  }
});

test('generated flow and gravel textures retain varied channels and deterministic data',()=>{
  const a=createFlowTexture(),b=createFlowTexture(),bed=createBedTexture();
  assert.deepEqual(a.image.data,b.image.data);
  for(const texture of [a,bed]){
    assert.equal(texture.image.width,512);assert.equal(texture.image.height,512);
    assert.equal(texture.wrapS,THREE.RepeatWrapping);assert.equal(texture.wrapT,THREE.RepeatWrapping);
    assert.equal(texture.generateMipmaps,true);
    const min=[255,255,255,255],max=[0,0,0,0],sum=[0,0,0,0],count=512*512;
    for(let i=0;i<texture.image.data.length;i+=4)for(let c=0;c<4;c++){
      const v=texture.image.data[i+c];min[c]=Math.min(min[c],v);max[c]=Math.max(max[c],v);sum[c]+=v;
    }
    assert.ok(min.every((v,c)=>max[c]-v>40),texture.name);
    assert.ok(sum.every(v=>v/count>8&&v/count<245));
    texture.dispose();
  }
  b.dispose();
});

test('water owns reflection resources, tracks obstacles and changes detail safely',()=>{
  const scene=new THREE.Scene(),water=new RiverWater(scene,new THREE.Vector3(0,.7,.7),'high');
  const u=water.mesh.material.uniforms;
  const first=water.mesh.geometry;
  let oldDisposed=false;first.addEventListener('dispose',()=>oldDisposed=true);
  const objects=Array.from({length:35},(_,i)=>({type:'rock',x:i*.15,z:32+i,radius:1.2}));
  water.update(2.5,{x:4,z:34,speed:12,steer:.4},objects,new THREE.PerspectiveCamera());
  assert.equal(water.mesh.position.z,32);
  assert.equal(u.time.value,2.5);assert.equal(u.obstacleCount.value,24);
  assert.equal(u.boatPosition.value.z,34);
  water.setQuality('low');
  assert.ok(oldDisposed);assert.equal(u.liveReflection.value,0);
  assert.equal(water.mesh.material.defines.LOW_WATER,1);
  water.update(3,{x:7,z:60,speed:8},[]);
  assert.equal(u.obstacleCount.value,0);assert.ok(u.obstacles.value.every(o=>o.lengthSq()===0));
  water.setQuality('balanced');assert.equal(water.mesh.material.defines.LOW_WATER,undefined);
  let disposed=0;
  for(const r of [water.mesh.geometry,water.mesh.material,water.flow,water.bed,water.reflection.target])r.addEventListener('dispose',()=>disposed++);
  water.dispose();assert.equal(disposed,5);assert.equal(scene.children.length,0);
});

test('water droplets are retired on contact with the moving surface',()=>{
  const scene=new THREE.Scene(),particles=new RiverParticles(scene);
  const x=riverCenter(20),z=20,t=1;
  particles.emit(x,surfaceHeight(x,z,t)-.03,z,0,-1,0,1,.04,.8);
  particles.update(.025,t,{x,z,speed:0},false,[]);
  assert.equal(particles.life[0],0);assert.equal(particles.alphas[0],0);
  particles.dispose();assert.equal(scene.children.length,0);
});

test('hydraulic energy varies across the channel and goes quiet at the bank',()=>{
  let variation=0;
  for(let z=0;z<1600;z+=7){
    const x=riverCenter(z),w=riverWidth(z),r=rapidStrength(z);
    const energy=[-.6,-.3,0,.3,.6].map(u=>rapidEnergy(x+u*w,z));
    assert.ok(energy.every(v=>v>=0&&v<=r+1e-12));
    variation+=Math.max(...energy)-Math.min(...energy);
    assert.equal(rapidEnergy(x+w*1.2,z),0);
  }
  assert.ok(variation>20);
});

test('wake tracks turns, advects downstream, remains bounded and resets after teleport',()=>{
  const trail=new WakeTrail(),out=Array.from({length:19},()=>new THREE.Vector4());
  let count=0;
  for(let i=0;i<40;i++){
    const t=i*.12,z=25+t*12,x=riverCenter(z)+2.3*Math.sin(t*1.5);
    count=trail.update(t,{x,z,speed:12},out);
    assert.ok(count<=19&&trail.samples.length<=19);
  }
  assert.ok(count>=12);
  assert.ok(out.slice(1,count).every(p=>p.y<out[0].y&&p.z>0&&p.z<=2.25));
  const oldest=out[count-1],raw=trail.samples.find(p=>Math.abs(p.time-(4.68-oldest.z))<1e-6);
  assert.ok(raw&&Math.abs(oldest.y-raw.z-oldest.z*4.5)<1e-6);
  assert.ok(Math.abs(oldest.x-out[0].x)>1);
  const next=trail.update(4.8,{x:0,z:1,speed:12},out);
  assert.equal(next,1);
  assert.ok(out.slice(1).every(p=>p.lengthSq()===0));
});
