import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { aerialTransmittance, createAerialUniforms, attachAerialPerspective, attachAerialToObject, HORIZON_DISTANCE } from '../src/render/aerial-perspective.js';
import { RiverWorld, CHUNK, MOUNTAIN_REGION, mountainRegionGeometry } from '../src/render/world.js';
import { WATER_LEVEL } from '../src/render/water-field.js';
import { RiverWater, ReflectionBudget } from '../src/render/water.js';
import { RiverParticles } from '../src/render/particles.js';

test('aerial perspective preserves near scenery, reduces ground contrast and retains high peaks',()=>{
  const eye=[0,5.2,0];
  assert.equal(aerialTransmittance(eye,[0,0,10]),1);
  const t=[50,100,250,500,1000,1500].map(z=>aerialTransmittance(eye,[0,0,z]));
  assert.ok(t.every((v,i)=>v>=0&&v<=1&&(!i||v<t[i-1])));
  assert.ok(aerialTransmittance(eye,[0,150,500])>aerialTransmittance(eye,[0,0,500]));
  assert.equal(aerialTransmittance([0,0,0],[0,0,HORIZON_DISTANCE]),0);
  assert.ok(aerialTransmittance(eye,[0,170,HORIZON_DISTANCE])>.2);
});

test('reflection atmosphere starts at water intersection and stays finite',()=>{
  const reflectedEye=[0,-5,0],target=[0,30,210];
  const hit=[0,WATER_LEVEL,210*(WATER_LEVEL+5)/35];
  assert.ok(Math.abs(aerialTransmittance(reflectedEye,target)-aerialTransmittance(hit,target))<1e-9);
  assert.ok(Number.isFinite(aerialTransmittance([0,10,0],[0,10,500])));
});

test('material hook retains existing vertex modification and uses shared uniforms',()=>{
  const uniforms=createAerialUniforms(),mat=new THREE.MeshStandardMaterial();
  mat.onBeforeCompile=shader=>{shader.vertexShader='// wind\n'+shader.vertexShader;};
  mat.customProgramCacheKey=()=> 'wind-test';
  attachAerialPerspective(mat,uniforms);
  const shader={uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <tonemapping_fragment>'};
  mat.onBeforeCompile(shader);
  assert.match(shader.vertexShader,/\/\/ wind/);
  assert.match(shader.vertexShader,/vAerialWorld=cameraPosition/);
  assert.match(shader.fragmentShader,/applyAerial\(gl_FragColor/);
  assert.equal(shader.uniforms.uAerialDensity,uniforms.uAerialDensity);
  assert.equal(mat.customProgramCacheKey(),'wind-test|aerial-v1');
  assert.equal(mat.fog,false);
  mat.dispose();
});

test('distant terrain meets detailed banks and mountain transforms remain world anchored',()=>{
  const scene=new THREE.Scene(),world=new RiverWorld(scene,{quality:'low'});
  try{
    const checkCoverage=()=>{
      const near=Math.max(...world.chunks.keys()),far=Math.min(...world.horizonChunks.keys());
      assert.equal(far,near+1);
      assert.ok((Math.max(...world.horizonChunks.keys())+1)*CHUNK-world.lastZ>=HORIZON_DISTANCE);
      const nearMesh=world.chunks.get(near).children[0],farMesh=world.horizonChunks.get(far).children[0];
      const a=nearMesh.geometry.attributes.position,b=farMesh.geometry.attributes.position;
      let row=0;while(row<b.count&&b.getZ(row)===0)row++;
      assert.ok(row>0);
      for(let i=0;i<row;i++){
        const k=a.count-row+i;
        assert.equal(a.getX(k),b.getX(i));
        assert.equal(a.getY(k),b.getY(i));
        assert.equal(a.getZ(k)+near*CHUNK,b.getZ(i)+far*CHUNK);
      }
    };
    checkCoverage();
    const group=world.mountainRegions.get(1),pos=group.children[0].geometry.attributes.position;
    const first=Array.from(pos.array.slice(0,12));
    world.update(100,1);checkCoverage();
    assert.equal(world.mountainRegions.get(1),group);
    assert.deepEqual(Array.from(pos.array.slice(0,12)),first);
    assert.equal(world.mountains.position.z,0);
    world.setQuality('balanced');checkCoverage();
    world.update(1700,2);checkCoverage();
    assert.ok(world.mountainRegions.size<=10);
  }finally{world.dispose();}
  assert.equal(scene.children.length,0);
});

test('steep descending rays remain finite without exponential overflow',()=>{
  const t=aerialTransmittance([0,20000,0],[0,0,200]);
  assert.ok(Number.isFinite(t)&&t>=0&&t<=1);
  assert.ok(Number.isFinite(aerialTransmittance([0,20000,0],[0,100,200])));
});

test('aerial state is shared by water, both foam layers and spray',()=>{
  const scene=new THREE.Scene(),uniforms=createAerialUniforms();
  const water=new RiverWater(scene,uniforms.uAerialSun.value,'low',uniforms),particles=new RiverParticles(scene,uniforms);
  try{
    for(const material of [water.mesh.material,water.crests.material,water.foamRibbons.material,particles.material]){
      assert.equal(material.uniforms.uAerialMode,uniforms.uAerialMode);
      assert.equal(material.uniforms.uAerialDensity,uniforms.uAerialDensity);
      assert.match(material.fragmentShader,/applyAerial\(/);
      assert.equal(material.fog,false);
    }
    uniforms.uAerialMode.value=2;
    assert.equal(water.foamRibbons.material.uniforms.uAerialMode.value,2);
  }finally{water.dispose();particles.dispose();}
  assert.equal(scene.children.length,0);
});

test('multi-material props attach once, preserving unsupported materials',()=>{
  const root=new THREE.Group(),geometry=new THREE.BoxGeometry(),a=new THREE.MeshStandardMaterial(),b=new THREE.MeshBasicMaterial(),depth=new THREE.MeshDepthMaterial();
  root.add(new THREE.Mesh(geometry,[a,b,depth]));const uniforms=createAerialUniforms();
  attachAerialToObject(root,uniforms);const hook=a.onBeforeCompile;attachAerialToObject(root,uniforms);
  assert.equal(a.onBeforeCompile,hook);assert.equal(b.userData.aerialPerspective,true);assert.notEqual(depth.userData.aerialPerspective,true);
  geometry.dispose();a.dispose();b.dispose();depth.dispose();
});

test('reflection cache refreshes when projection changes',()=>{
  const camera=new THREE.PerspectiveCamera(55,1,.35,2400),budget=new ReflectionBudget();
  assert.equal(budget.shouldUpdate('balanced',camera),true);budget.captured(camera);
  camera.aspect=1.5;camera.updateProjectionMatrix();assert.equal(budget.shouldUpdate('balanced',camera),true);budget.captured(camera);
  budget.invalidate();budget.shouldUpdate('balanced',camera);budget.captured(camera);
  camera.fov=60;camera.updateProjectionMatrix();assert.equal(budget.shouldUpdate('balanced',camera),true);
});

test('mountain regions form non-overlapping continuous height fields with matching seams',()=>{
  for(const index of [-1,3])for(const side of [-1,1]){
    const a=mountainRegionGeometry(index,side),b=mountainRegionGeometry(index+1,side);
    try{
      const p=a.attributes.position,q=b.attributes.position;
      let cols=1;
      while(cols<p.count&&p.getZ(cols)===p.getZ(0))cols++;
      const rows=p.count/cols;
      assert.ok(Number.isInteger(rows)&&rows>2&&cols>2);
      assert.equal(p.getZ(0),index*MOUNTAIN_REGION);
      assert.equal(p.getZ(p.count-1),(index+1)*MOUNTAIN_REGION);
      assert.equal(q.getZ(0),p.getZ(p.count-1));
      assert.equal(p.count,q.count);
      assert.equal(a.index.count,(cols-1)*(rows-1)*6);
      // One vertex elevation at each X/Z sample and no duplicated cells.
      let highest=-Infinity;
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*cols+i;
        assert.equal(p.getX(k),p.getX(i));
        assert.equal(p.getZ(k),p.getZ(j*cols));
        if(i)assert.ok(p.getX(k)>p.getX(k-1));
        if(j)assert.ok(p.getZ(k)>p.getZ(k-cols));
        assert.ok(side*p.getX(k)>0);
        highest=Math.max(highest,p.getY(k));
      }
      assert.ok(highest>30,'summits remain present');
      for(const attribute of ['position','normal','color','massifSurface']){
        const u=a.attributes[attribute],v=b.attributes[attribute];
        assert.ok(u.array.every(Number.isFinite)&&v.array.every(Number.isFinite));
        for(let i=0;i<cols;i++){
          const k=u.count-cols+i;
          assert.equal(u.getX(k),v.getX(i),attribute+' x seam');
          assert.equal(u.getY(k),v.getY(i),attribute+' y seam');
          assert.equal(u.getZ(k),v.getZ(i),attribute+' z seam');
          if(u.itemSize===4)assert.equal(u.getW(k),v.getW(i),attribute+' w seam');
        }
      }
    }finally{a.dispose();b.dispose();}
  }
});
