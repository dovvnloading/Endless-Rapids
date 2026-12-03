import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RiverLife, RIVER_LIFE_KINDS } from '../src/render/river-life.js';
import { shoreline, landHeight } from '../src/render/world.js';
const OFFSETS={angler:3.1,camp:5.2,deer:3.5,otters:1.8,heron:2.8,ranger:3.5,cabin:5.5,cairn:4,tracks:3.8,bigfoot:4.5};
function site(kind,z=100,side=1,id=kind,reaction=.3){const offset=OFFSETS[kind];return {id,kind,x:shoreline(z,side)+side*offset,z,side,offset,seed:21765,phase:.41,biomeIndex:0,reaction};}
function finiteScene(group){group.updateMatrixWorld(true);group.traverse(node=>{assert.ok(node.matrixWorld.elements.every(Number.isFinite),node.name+' transform');if(node.isMesh){const g=node.geometry;for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite),node.name+' vertices');assert.ok(!g.index||g.index.array.every(i=>i<g.attributes.position.count),node.name+' index bounds');}});}

test('all ten stories have distinct finite geometry and modest submission budgets',()=>{
  const scene=new THREE.Scene(),life=new RiverLife(scene),signatures=new Set();assert.equal(RIVER_LIFE_KINDS.length,10);
  for(const [i,kind] of RIVER_LIFE_KINDS.entries()){
    const encounter=site(kind,100+i*180);life.update([encounter],14,{z:encounter.z-50,x:0});
    const stats=life.getStats(),item=life.items.get(kind);finiteScene(item.group);assert.equal(stats.sites,1);assert.equal(stats.visibleSites,1);
    assert.ok(stats.meshes>=2&&stats.meshes<=14,kind+' mesh budget');assert.ok(stats.triangles>200&&stats.triangles<=6000,kind+' triangle budget');
    const size=new THREE.Box3().setFromObject(item.group).getSize(new THREE.Vector3());assert.ok(size.x<15&&size.y<10&&size.z<15,kind+' scale in metres');signatures.add(item.group.children.map(n=>n.name).join('/'));
  }
  assert.equal(signatures.size,10);life.dispose();assert.equal(scene.children.length,0);
});

test('animations remain finite on both banks, at distant coordinates, and throughout reactions',()=>{
  const life=new RiverLife(new THREE.Scene());
  for(const kind of RIVER_LIFE_KINDS)for(const side of [-1,1])for(const z of [97,4523,1_000_000]){
    const encounter=site(kind,z,side);for(const reaction of [0,.27,.55,.72,1])for(const time of [0,137.9]){encounter.reaction=reaction;life.update([encounter],time,{z:z-50,x:0});finiteScene(life.items.get(kind).group);}
  }
  life.dispose();
});

test('static clusters sit on sampled terrain rather than floating above a flat origin',()=>{
  const life=new RiverLife(new THREE.Scene());
  for(const kind of ['camp','cabin','tracks','cairn','ranger'])for(const side of [-1,1]){
    const encounter=site(kind,1347,side);life.update([encounter],0,{z:1300});const item=life.items.get(kind);
    for(const node of item.grounded){const g=node.userData.ground,worldZ=encounter.z+side*g.x,worldX=encounter.x-side*g.z,expected=landHeight((worldX-shoreline(worldZ,side))*side,worldZ,side)+g.lift;assert.ok(Math.abs(item.baseY+node.position.y-expected)<1e-8,node.name+' contact');}
  }
  life.dispose();
});

test('Bigfoot is visible at discovery and then retreats inland with a distinct tall silhouette',()=>{
  const life=new RiverLife(new THREE.Scene()),bigfoot=site('bigfoot');life.update([bigfoot],8,{z:40});
  const item=life.items.get('bigfoot'),actor=item.parts['bigfoot-actor'],initialZ=actor.position.z,size=new THREE.Box3().setFromObject(actor).getSize(new THREE.Vector3());
  assert.ok(size.y>2.8&&size.y<3.1);assert.ok(item.group.visible&&actor.visible);bigfoot.reaction=1;life.update([bigfoot],9,{z:90});assert.ok(actor.position.z<initialZ-5);
  life.update([site('angler')],9,{z:50});const human=life.items.get('angler').parts['angler-person'];assert.ok(size.y>human.getObjectByName('angler-head').position.y+1.1);life.dispose();
});

test('all presets retain subjects at discovery range, while low omits smoke and shadows',()=>{
  const life=new RiverLife(new THREE.Scene()),encounter=site('camp');life.update([encounter],3,{z:50});const high=life.getStats();life.setQuality('low');life.update([encounter],3,{z:50});const low=life.getStats();assert.equal(low.sites,high.sites);assert.ok(low.meshes<high.meshes&&low.triangles<high.triangles);
  for(const quality of ['high','balanced','low']){
    life.setQuality(quality);
    for(const kind of RIVER_LIFE_KINDS){life.update([site(kind)],3,{z:40});assert.equal(life.getStats().visibleSites,1,kind+' remains visible at60m');if(quality==='low')life.root.traverse(n=>{if(n.isMesh)assert.equal(n.castShadow,false);});}
    const range=quality==='high'?275:quality==='balanced'?240:205;life.update([site('cabin',100+range)],3,{z:100});assert.equal(life.getStats().visibleSites,0,'scenes never outpace terrain');
  }
  life.setQuality('balanced');life.update([site('bigfoot')],3,{z:50});assert.ok(life.items.get('bigfoot').meshes.some(m=>m.castShadow));life.dispose();
});

test('streaming reuses shared assets, bounds live scenes, and releases per-site fishing lines',()=>{
  const life=new RiverLife(new THREE.Scene());for(const kind of RIVER_LIFE_KINDS)life.update([site(kind)],1,{z:50});const resources=life.assets.resources.size;let disposedLines=0;
  for(let i=0;i<100;i++){
    const encounter=site('angler',100+i*180,1,'angler-'+i);life.update([encounter],2,{z:encounter.z-50});const item=life.items.get(encounter.id),group=item.group;item.owned[0].addEventListener('dispose',()=>disposedLines++);life.update([encounter],3,{z:encounter.z-50});assert.equal(life.items.get(encounter.id).group,group);assert.equal(life.items.size,1);assert.equal(life.assets.resources.size,resources);
  }
  assert.equal(disposedLines,99);life.reset();assert.equal(disposedLines,100);assert.equal(life.items.size,0);assert.equal(life.root.children.length,0);life.update(Array.from({length:50},(_,i)=>site('cairn',100,1,'stress-'+i)),3,{z:50});assert.ok(life.items.size<=12);life.dispose();
});

test('shared resources dispose once, reset retains assets, and invalid data cannot poison rendering',()=>{
  const scene=new THREE.Scene(),life=new RiverLife(scene);life.update([site('angler'),site('camp',280)],1,{z:50});const resources=[...life.assets.resources];let disposed=0;for(const r of resources)r.addEventListener('dispose',()=>disposed++);
  life.reset();assert.equal(disposed,0);life.update([site('angler')],2,{z:50});life.update([site('angler'),{...site('camp'),x:NaN},{...site('deer'),side:0},{...site('heron'),kind:'unknown'}],NaN,{z:NaN});assert.equal(life.items.size,1);finiteScene(life.root);life.dispose();life.dispose();assert.equal(disposed,resources.length);assert.equal(scene.children.length,0);
});
