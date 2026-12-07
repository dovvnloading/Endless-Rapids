import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { forestFloorAnchors, floorHabitat, meadowSignal, meadowCandidates, ecologyDensity, meadowGeometryTier, buildMeadowGeometry, attachMeadowWind } from '../src/render/bank-ecology.js';
import { sampleBankSurface, GroundDetails } from '../src/render/ground-detail.js';
import { RiverWorld, CHUNK, shoreline, bankDetailLayout, insideEncounterClearing } from '../src/render/world.js';
import { createBedTexture } from '../src/render/water-textures.js';
import { createForestLitterTexture } from '../src/render/forest-litter.js';
import { attachAerialPerspective, createAerialUniforms } from '../src/render/aerial-perspective.js';

test('habitat follows real trees and remains continuous at chunk and biome boundaries',()=>{
  for(const index of [-1,0,41,83,124,500])for(const side of [-1,1]){
    const a=forestFloorAnchors(index,side,shoreline),b=forestFloorAnchors(index+1,side,shoreline);
    const z=(index+1)*CHUNK;
    for(let d=0;d<90;d+=.25){
      const x=shoreline(z,side)+side*d,aa=floorHabitat(a,x,z,d),bb=floorHabitat(b,x,z,d);
      assert.deepEqual(aa,bb,'habitat seam');
      assert.ok(aa.every(v=>v>=0&&v<=1&&Number.isFinite(v)));
    }
    const tree=a.find(t=>!t.outer&&t.index===index);
    assert.ok(tree);
    const at=floorHabitat(a,tree.x,tree.z,tree.offset);
    assert.ok(at[0]>=.8&&at[1]>=.7&&at[2]===1&&at[3]<.05);
    assert.deepEqual(meadowCandidates(index,side,shoreline,a),meadowCandidates(index,side,shoreline,a));
    const candidates=meadowCandidates(index,side,shoreline,a);
    assert.ok(candidates.length>65&&candidates.length<480);
    for(const c of candidates)assert.ok(c.zz>=0&&c.zz<CHUNK&&c.offset>2.4&&c.offset<20.4);
    assert.ok(Math.abs(meadowSignal(15,z-1e-5)-meadowSignal(15,z+1e-5))<1e-4);
  }
});
test('bank detail placement is canonical and low is a fixed subset',()=>{
  for(const index of [-1,0,6,100,18000]){
    const a=bankDetailLayout(index);
    assert.deepEqual(a,bankDetailLayout(index));
    assert.equal(a.length,2);
    for(const bank of a){
      assert.equal(bank.rocks.length,4);assert.equal(bank.wet.length,150);
      assert.equal(bank.rocks.filter(a=>a.keepLow).length,3);assert.equal(bank.wet.filter(a=>a.keepLow).length,65);
      for(const r of bank.rocks)assert.ok(r.radius>=.9&&r.radius<=2.4&&r.zz>=0&&r.zz<CHUNK&&r.side===bank.side);
    }
  }
});
test('meadow geometry has dark grounded bases, finite normals and small wind displacement',()=>{
  const g=buildMeadowGeometry(),duplicate=buildMeadowGeometry();
  try{
    assert.deepEqual(g.attributes.position.array,duplicate.attributes.position.array);
    assert.equal(g.attributes.position.count/3,129);
    const mid=buildMeadowGeometry(71893,'mid'),far=buildMeadowGeometry(71893,'far');
    try{
      assert.ok(mid.attributes.position.count<g.attributes.position.count&&far.attributes.position.count<mid.attributes.position.count);
      assert.equal(meadowGeometryTier('high',0),'near');assert.equal(meadowGeometryTier('high',2),'mid');
      assert.equal(meadowGeometryTier('high',3),'far');assert.equal(meadowGeometryTier('balanced',0),'mid');assert.equal(meadowGeometryTier('low',0),'far');
    }finally{mid.dispose();far.dispose();}
    assert.ok(g.attributes.position.array.every(Number.isFinite));
    assert.ok(g.attributes.normal.array.every(Number.isFinite));
    assert.ok(g.boundingSphere.radius<.8);
    for(const kind of ['grass','roots'])for(let delta=-1;delta<=6;delta++){
      assert.ok(ecologyDensity('low',delta,kind)<=ecologyDensity('balanced',delta,kind));
      assert.ok(ecologyDensity('balanced',delta,kind)<=ecologyDensity('high',delta,kind));
      assert.ok(ecologyDensity('high',delta+1,kind)<=ecologyDensity('high',delta,kind));
    }
    assert.equal(ecologyDensity('high',4,'grass'),0);assert.equal(ecologyDensity('high',3,'roots'),0);
    const clock={value:1},uniforms=createAerialUniforms(),mat=attachAerialPerspective(attachMeadowWind(new THREE.MeshStandardMaterial(),clock),uniforms);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    mat.onBeforeCompile(shader);
    assert.equal(shader.uniforms.meadowTime,clock);assert.equal(shader.uniforms.uAerialDensity,uniforms.uAerialDensity);
    assert.match(shader.vertexShader,/meadowOrigin=\(modelMatrix\*instanceMatrix/);
    assert.match(shader.vertexShader,/pow\(max\(0\.0,position\.y\),1\.65\)/);
    mat.dispose();
  }finally{g.dispose();duplicate.dispose();}
});
test('water sediment ownership is explicit, allowing one shared texture in the renderer',()=>{
  const texture=createBedTexture(),external=new GroundDetails(texture),internal=new GroundDetails();
  let disposed=0,internalDisposed=0;
  texture.addEventListener('dispose',()=>disposed++);internal.bedTexture.addEventListener('dispose',()=>internalDisposed++);
  assert.equal(external.bedTexture,texture);assert.equal(external.ownsBedTexture,false);assert.equal(internal.ownsBedTexture,true);
  external.dispose();internal.dispose();
  assert.equal(disposed,0);assert.equal(internalDisposed,1);texture.dispose();assert.equal(disposed,1);
});
test('surface sampler handles a tapered trapezoid with exact barycentrics on both banks',()=>{
  for(const side of [-1,1]){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,2*side,2,0,side,4,2,5*side,10,2],3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute([0,1,0,0,1,0,0,1,0,0,1,0],3));
    try{
      assert.ok(Math.abs(sampleBankSurface(g,2,side,1.1*side,.5).y-1.85)<1e-8);
      assert.ok(Math.abs(sampleBankSurface(g,2,side,3.25*side,1.5).y-6.5)<1e-8);
    }finally{g.dispose();}
  }
});
const batches=group=>group.children.filter(m=>m.userData.ecologyKind);
function snapshot(group){
  return Object.fromEntries(batches(group).map(m=>[m.userData.ecologyKind,Array.from({length:m.count},(_,i)=>{
    const a=Array.from(m.instanceMatrix.array.slice(i*16,i*16+16)),c=Array.from(m.instanceColor.array.slice(i*3,i*3+3));
    return {sig:[...a,...c].join(','),x:a[12],y:a[13],z:a[14]+group.position.z};
  })]));
}
test('streamed ecology is rooted, clearance-safe, rank-stable and bounded',()=>{
  const scene=new THREE.Scene(),world=new RiverWorld(scene,{quality:'high'});
  try{
    const group=world.chunks.get(0),prior=snapshot(group);
    assert.ok(prior.grass.length>90&&prior.grass.length<=960);
    assert.ok(prior.roots.length>0&&prior.roots.length<=288);
    for(const mesh of batches(group)){
      assert.ok(mesh.isInstancedMesh&&mesh.receiveShadow&&!mesh.castShadow);
      assert.ok(mesh.material.userData.aerialPerspective);
      assert.ok(mesh.userData.ecologyRanks.every((v,i,a)=>i===0||a[i-1]<=v));
    }
    for(const a of prior.grass){
      const side=a.x>shoreline(a.z,1)?1:-1,bank=group.children[side===1?1:0].geometry,p=bank.attributes.position;
      let cols=1;while(p.getZ(cols)===0)cols++;
      const s=sampleBankSurface(bank,cols,side,a.x,a.z);
      assert.ok(s&&Math.abs(a.y-(s.y-.013))<.001);
      for(const k of [-1,0,1])for(const {rocks} of world.bankLayout(k))for(const rock of rocks){
        if(rock.side===side)assert.ok(Math.hypot(a.x-rock.x,a.z-rock.z)>=rock.radius*.86+.17-.00001);
      }
    }
    const far=world.chunks.get(4),grass=batches(far).find(m=>m.userData.ecologyKind==='grass');
    assert.equal(grass.count,0);assert.equal(grass.geometry,world.groundEcology.grassGeometries.far);const matrices=grass.instanceMatrix.array.slice();
    world.update(CHUNK*4,2);
    assert.ok(grass.count>0);assert.equal(grass.geometry,world.groundEcology.grassGeometries.near);assert.deepEqual(grass.instanceMatrix.array,matrices);assert.ok(grass.boundingSphere.radius>0);
    world.update(0,3);
    assert.ok(world.bankLayouts.size<=world.chunks.size+2);
    const before=snapshot(world.chunks.get(0)),side=1,z=18,site={id:'ecology-clear',kind:'cabin',side,z,x:shoreline(z,side)+side*9};
    world.setEncounters([site]);world.update(0,4);
    const after=snapshot(world.chunks.get(0));
    for(const [kind,values] of Object.entries(after)){
      const originals=new Set(before[kind].map(a=>a.sig));
      assert.ok(values.every(a=>originals.has(a.sig)),kind+' changed surviving geometry');
      assert.deepEqual(values.filter(a=>a.x<shoreline(a.z,-1)),before[kind].filter(a=>a.x<shoreline(a.z,-1)));
      for(const a of values)if(a.x>shoreline(a.z,1))assert.equal(insideEncounterClearing([site],a.x,a.z,side),false);
    }
    world.setEncounters([]);world.update(0,5);assert.deepEqual(snapshot(world.chunks.get(0)),before);
    const highRockXZ=world.chunks.get(0).children.filter(m=>m.material===world.rockMaterial).flatMap(m=>Array.from({length:m.count},(_,i)=>[m.instanceMatrix.array[i*16+12],m.instanceMatrix.array[i*16+14]].join(',')));
    world.setQuality('low');
    const low=world.chunks.get(0),lowEco=snapshot(low);
    assert.ok(lowEco.grass.length>0&&lowEco.grass.length<before.grass.length);assert.equal(lowEco.roots,undefined);
    for(const m of low.children.filter(m=>m.material===world.rockMaterial))for(let i=0;i<m.count;i++)assert.ok(highRockXZ.includes([m.instanceMatrix.array[i*16+12],m.instanceMatrix.array[i*16+14]].join(',')));
    world.update(CHUNK*50);assert.ok(world.bankLayouts.size<=world.chunks.size+2);
  }finally{world.dispose();}
  assert.equal(scene.children.length,0);assert.equal(world.bankLayouts.size,0);
});

test('forest litter is deterministic wrapped linear reflectance with genuine relief and warm organic colors',()=>{
  const a=createForestLitterTexture(256),b=createForestLitterTexture(256);
  try{
    const data=a.image.data;
    assert.deepEqual(data,b.image.data);
    assert.equal(data.length,256*256*4);
    assert.equal(a.colorSpace,THREE.NoColorSpace);assert.equal(a.wrapS,THREE.RepeatWrapping);assert.equal(a.wrapT,THREE.RepeatWrapping);
    assert.equal(a.generateMipmaps,true);
    let litter=0,soil=0,warm=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]>90)litter++;if(data[i+3]<68)soil++;
      if(data[i]>data[i+1]&&data[i+1]>data[i+2])warm++;
    }
    const pixels=data.length/4;
    assert.ok(litter>pixels*.13&&litter<pixels*.85,'leaf/needle coverage '+litter/pixels);
    assert.ok(soil>pixels*.12,'humus must remain visible');
    assert.ok(warm>pixels*.9);
    for(let c=0;c<4;c++)assert.ok(new Set(Array.from({length:pixels},(_,i)=>data[i*4+c])).size>15);
    const diff=(x,y)=>Math.abs(data[x*4]-data[y*4]);let seam=0,internal=0;
    for(let i=0;i<256;i++){
      seam+=diff(i*256,i*256+255)+diff(i,255*256+i);
      internal+=diff(i*256+127,i*256+128)+diff(127*256+i,128*256+i);
    }
    assert.ok(seam<internal*2.5+400,'periodic stamp boundary should not create a hard seam');
  }finally{a.dispose();b.dispose();}
  assert.throws(()=>createForestLitterTexture(300),RangeError);
});
