import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { riverCenter, riverWidth } from '../src/game/river.js';
import { FoamRibbons } from '../src/render/foam-ribbons.js';
import { createFlowTexture } from '../src/render/water-textures.js';
import { createHydraulicTexture } from '../src/render/hydraulics-texture.js';
import { kayakSurfacePose, surfaceHeight } from '../src/render/water-field.js';

function setup(){
  const scene=new THREE.Scene(),flow=createFlowTexture(),hydraulic=createHydraulicTexture();
  const ribbons=new FoamRibbons(scene,flow,hydraulic);
  return {scene,flow,hydraulic,ribbons};
}
test('foam swash and paired obstacle eddies share a single bounded draw',()=>{
  const {scene,flow,hydraulic,ribbons}=setup(),z=1063;
  const obstacles=[
    {id:12,type:'rock',x:riverCenter(z+12)-4,z:z+12,radius:1.45},
    {id:13,type:'log',x:riverCenter(z+26)+3,z:z+26,radius:.36,length:4.8}
  ];
  const count=ribbons.update(z,4.2,obstacles,'high');
  assert.ok(count>ribbons.eddyCount&&count<=112);
  assert.ok(ribbons.bankCount>=5,'bank ribbons should exist');
  assert.equal(ribbons.eddyCount,4,'two downstream eddies for each obstruction');
  assert.equal(count,ribbons.bankCount+ribbons.eddyCount);
  assert.equal(ribbons.mesh.count,count);
  assert.equal(ribbons.scene,scene);
  assert.equal(scene.children.length,1,'all foam ribbons render in one draw');
  assert.equal(ribbons.geometry.attributes.ribbonData.count,112);
  const triangles=ribbons.geometry.index.count/3;
  assert.ok(triangles>100&&triangles<500);
  const first=Array.from(ribbons.mesh.instanceMatrix.array.slice(0,count*16));
  ribbons.update(z,5.6,obstacles,'high');
  assert.equal(ribbons.mesh.count,count);
  assert.deepEqual(Array.from(ribbons.mesh.instanceMatrix.array.slice(0,count*16)),first,
    'world-anchored foam placement must not jitter with time');
  assert.ok(ribbons.mesh.instanceMatrix.array.every(Number.isFinite));
  assert.ok(ribbons.geometry.attributes.ribbonData.array.every(Number.isFinite));
  ribbons.update(z,5.6,obstacles,'balanced');
  assert.ok(ribbons.mesh.count<=66&&ribbons.eddyCount===4);
  ribbons.update(z,5.6,obstacles,'low');
  assert.ok(ribbons.mesh.count<=27&&ribbons.eddyCount===4);
  ribbons.update(z+5000,1,[],'low');
  assert.equal(ribbons.eddyCount,0,'old obstacle wakes must be culled');
  let disposed=0;
  for(const r of [ribbons.geometry,ribbons.material])r.addEventListener('dispose',()=>disposed++);
  ribbons.dispose();flow.dispose();hydraulic.dispose();
  assert.equal(disposed,2);
  assert.equal(scene.children.length,0);
});

test('riverbank foam follows channel banks rather than spawning in the river center',()=>{
  const {flow,hydraulic,ribbons}=setup(),z=1063;
  ribbons.update(z,1,[],'high');
  assert.ok(ribbons.bankCount>0);
  const m=new THREE.Matrix4(),p=new THREE.Vector3();
  for(let i=0;i<ribbons.mesh.count;i++){
    ribbons.mesh.getMatrixAt(i,m);
    p.setFromMatrixPosition(m);
    const w=riverWidth(p.z);
    assert.ok(Math.abs(p.x-riverCenter(p.z))>=w-1.3);
    assert.ok(Math.abs(p.x-riverCenter(p.z))<=w+.1);
    assert.ok(p.z>=z-30&&p.z<=z+150);
  }
  ribbons.dispose();flow.dispose();hydraulic.dispose();
});

test('four-point hull buoyancy follows the same water field and stays bounded',()=>{
  for(let z=0;z<1000;z+=13){
    const x=riverCenter(z),t=z*.017,steer=Math.sin(z*.1);
    const pose=kayakSurfacePose(x,z,t,steer);
    const manual=.06+(
      surfaceHeight(x,z+1.2,t)+surfaceHeight(x,z-1.2,t)
      +surfaceHeight(x-.52,z,t)+surfaceHeight(x+.52,z,t)
    )*.25;
    assert.ok(Math.abs(pose.height-manual)<1e-9);
    assert.ok(pose.roll>=-.17&&pose.roll<=.17);
    assert.ok(pose.pitch>=-.19&&pose.pitch<=.19);
    assert.deepEqual(pose,kayakSurfacePose(x,z,t,steer));
    assert.ok(Object.values(pose).every(Number.isFinite));
  }
});

test('swash ribbons remain deterministic across streamed river sections',()=>{
  const {flow,hydraulic,ribbons}=setup();
  const matrixA=new THREE.Matrix4(),matrixB=new THREE.Matrix4();
  for(let chunk=-4;chunk<=45;chunk++){
    const z=chunk*36+.31,zz=z+15;
    const rock={id:chunk+100,type:'rock',x:riverCenter(zz)+2.1,z:zz,radius:1.1};
    const first=ribbons.update(z,1.2,[rock],'high');
    assert.ok(first>0&&first<=112);
    const poses=Array.from(ribbons.mesh.instanceMatrix.array.slice(0,first*16));
    const banks=ribbons.bankCount,eddies=ribbons.eddyCount;
    const second=ribbons.update(z,13.7,[rock],'high');
    assert.equal(first,second);
    assert.equal(ribbons.bankCount,banks);
    assert.equal(ribbons.eddyCount,eddies);
    assert.deepEqual(Array.from(ribbons.mesh.instanceMatrix.array.slice(0,second*16)),poses,
      'streamed foam should not jump when only the clock advances');
    for(let i=0;i<ribbons.mesh.count;i++){
      ribbons.mesh.getMatrixAt(i,matrixA);
      const p=new THREE.Vector3().setFromMatrixPosition(matrixA);
      assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.z));
      assert.ok(p.z>=z-30&&p.z<=z+150);
    }
  }
  ribbons.dispose();flow.dispose();hydraulic.dispose();
});
