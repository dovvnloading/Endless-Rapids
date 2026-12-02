import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TREE_SPECIES, TREE_VARIANTS, buildTreeGeometry, createTreeAtlas, forestLayout, attachTreeWind } from '../src/render/trees.js';
import { RiverWorld } from '../src/render/world.js';
import { buildFernGeometry, buildSedgeGeometry } from '../src/render/undergrowth.js';

test('twelve unique normalized tree assets with bounded, decreasing LOD budgets',()=>{
  assert.equal(TREE_SPECIES.length,6);
  assert.equal(TREE_VARIANTS,12);
  const signatures=new Set();
  for(let variant=0;variant<TREE_VARIANTS;variant++){
    let previous=Infinity;
    for(const [detail,budget] of [['near',6000],['mid',2800],['far',1000]]){
      const g=buildTreeGeometry(variant,detail);
      const {position,normal,color,uv}=g.attributes,triangles=g.index.count/3;
      assert.ok(triangles>100&&triangles<=budget,g.name+' '+triangles);
      assert.ok(triangles<previous,g.name+' LOD must reduce geometry');
      previous=triangles;
      assert.equal(position.count,normal.count);
      assert.equal(position.count,color.count);
      assert.equal(position.count,uv.count);
      for(const a of [position,normal,color,uv])assert.ok(a.array.every(Number.isFinite),g.name+' non-finite attribute');
      assert.ok(g.index.array.every(i=>i<position.count));
      assert.ok(uv.array.every(v=>v>0&&v<1));
      assert.ok(g.boundingBox.min.y<0&&g.boundingBox.max.y>.96&&g.boundingBox.max.y<1.10);
      assert.ok(g.boundingSphere.radius<.8);
      if(detail==='near'){
        signatures.add(Array.from(position.array.slice(0,120)).join(','));
        const duplicate=buildTreeGeometry(variant,detail);
        assert.deepEqual(duplicate.attributes.position.array,position.array);
        assert.deepEqual(duplicate.index.array,g.index.array);
        duplicate.dispose();
      }
      g.dispose();
    }
  }
  assert.equal(signatures.size,TREE_VARIANTS,'variants must have genuinely different mesh data');
});

test('three bark tiles are opaque and all needle and leaf tiles have cutout detail',()=>{
  const atlas=createTreeAtlas(),{data,width,height}=atlas.image;
  assert.equal(width,2048);assert.equal(height,1024);
  assert.equal(atlas.colorSpace,THREE.SRGBColorSpace);
  assert.equal(atlas.generateMipmaps,true);
  for(let tile=0;tile<8;tile++){
    let opaque=0,transparent=0;
    for(let y=0;y<512;y++)for(let x=0;x<512;x++){
      const a=data[((Math.floor(tile/4)*512+y)*width+(tile%4)*512+x)*4+3];
      if(a>=69)opaque++;else transparent++;
    }
    if([0,4,7].includes(tile))assert.equal(opaque,512*512);
    else {
      assert.ok(opaque>512*512*.06,'needle tile '+tile+' too sparse');
      assert.ok(transparent>512*512*.25,'needle tile '+tile+' must have negative space');
    }
  }
  atlas.dispose();
});

test('forest stands are deterministic, mixed and retain the same individual trees across quality levels',()=>{
  const seen=new Set();
  for(let biome=0;biome<3;biome++)for(let index=-1;index<20;index++)for(const side of [-1,1]){
    const layout=forestLayout(index,side,biome);
    assert.deepEqual(layout,forestLayout(index,side,biome));
    assert.ok(layout.length>8&&layout.length<=19);
    assert.ok(layout.some(t=>t.keepLow)&&layout.some(t=>!t.keepLow));
    for(const [i,t] of layout.entries()){
      seen.add(t.variant);
      assert.ok(t.zz>=0&&t.zz<36&&t.offset>=5.8&&t.height>4.5&&t.height<=21);
      for(const other of layout.slice(0,i))assert.ok(Math.hypot(t.zz-other.zz,t.offset-other.offset)>=3.4);
    }
  }
  assert.equal(seen.size,TREE_VARIANTS);
});

test('streamed world uses only new shared tree assets, switches quality and disposes resources',()=>{
  const scene=new THREE.Scene(),world=new RiverWorld(scene,{quality:'low'});
  const batches=()=>[...world.chunks.values()].flatMap(g=>g.children.filter(m=>m.userData.treeBatch));
  const low=batches();
  assert.ok(low.length>0);
  assert.ok(low.every(m=>m.isInstancedMesh&&m.geometry.name.endsWith('far')&&!m.castShadow));
  const shared=new Set(Object.values(world.treeGeometries).flat());
  assert.ok(low.every(m=>shared.has(m.geometry)&&m.material===world.treeMaterial));
  world.setQuality('high');
  const high=batches();
  assert.ok(high.some(m=>m.geometry.name.endsWith('near')));
  assert.ok(high.some(m=>m.geometry.name.endsWith('mid')));
  assert.ok(high.some(m=>m.geometry.name.endsWith('far')));
  assert.ok(high.every(m=>shared.has(m.geometry)&&m.material===world.treeMaterial));
  assert.ok(high.some(m=>m.castShadow));
  const distant=[...world.chunks.get(5).children].filter(m=>m.userData.treeBatch&&m.userData.baseDetail!=='far');
  assert.ok(distant.length>0&&distant.every(m=>m.geometry.name.endsWith('far')));
  const original=distant.map(m=>Array.from(m.instanceMatrix.array));
  world.update(36*5,17);
  assert.equal(world.forestClock.value,17);
  assert.ok(distant.every(m=>!m.geometry.name.endsWith('far')));
  assert.deepEqual(distant.map(m=>Array.from(m.instanceMatrix.array)),original);
  assert.ok(distant.every(m=>m.customDepthMaterial===world.treeDepth));
  world.update(36*15);
  assert.ok(!world.chunks.has(0));
  assert.ok(batches().every(m=>shared.has(m.geometry)));
  let disposed=0;
  for(const resource of [...shared,world.treeAtlas,world.treeMaterial,world.treeDepth,world.fern,world.sedge])resource.addEventListener('dispose',()=>disposed++);
  world.dispose();
  assert.equal(disposed,shared.size+5);
  assert.equal(scene.children.length,0);
});

test('wind deformation is shared between visible and shadow passes',()=>{
  const clock={value:0},lit=attachTreeWind(new THREE.MeshStandardMaterial(),clock),depth=attachTreeWind(new THREE.MeshDepthMaterial(),clock);
  const shaders=[lit,depth].map(material=>{
    const shader={uniforms:{},vertexShader:'#include <begin_vertex>'};
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.forestTime,clock);
    assert.match(shader.vertexShader,/heightWeight\*=heightWeight/);
    assert.match(shader.vertexShader,/instanceMatrix/);
    return shader.vertexShader;
  });
  assert.equal(shaders[0],shaders[1]);
  lit.dispose();depth.dispose();
});

test('understory has actual leaflets and tapered blades',()=>{
  for(const g of [buildFernGeometry(81),buildSedgeGeometry(92)]){
    assert.ok(g.index.count>100);
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
    assert.ok(g.attributes.position.array.every(Number.isFinite));
    assert.ok(g.attributes.normal.array.every(Number.isFinite));
    assert.equal(g.attributes.color.count,g.attributes.position.count);
    g.dispose();
  }
});

test('amber biome favors golden deciduous morphs and alder favors the riparian margin',()=>{
  const counts=[0,0],total=[0,0],alders=[0,0],locations=[0,0];
  for(const biome of [0,2])for(let index=0;index<100;index++){
    for(const t of forestLayout(index,1,biome)){
      const k=biome===0?0:1;
      if([6,7,8,9].includes(t.variant)){total[k]++;if(t.variant%2===1)counts[k]++;}
      const band=t.outer?1:0;locations[band]++;if(t.variant>=10)alders[band]++;
    }
  }
  assert.ok(counts[1]/total[1]>counts[0]/total[0]+.45);
  assert.ok(alders[0]/locations[0]>alders[1]/locations[1]*2);
});
