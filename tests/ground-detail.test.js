import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GroundDetails, GROUND_SCATTER, attachGroundDetail, createGroundDetailTexture, groundDensity, groundScatterLayout, sampleBankSurface } from '../src/render/ground-detail.js';
import { attachAerialPerspective, createAerialUniforms } from '../src/render/aerial-perspective.js';
import { RiverWorld, CHUNK, shoreline } from '../src/render/world.js';

test('ground detail texture is deterministic linear data with mipmaps and four useful channels',()=>{
  const a=createGroundDetailTexture(128),b=createGroundDetailTexture(128);
  try{
    assert.deepEqual(a.image.data,b.image.data);
    assert.equal(a.image.data.length,128*128*4);
    assert.equal(a.wrapS,THREE.RepeatWrapping);
    assert.equal(a.wrapT,THREE.RepeatWrapping);
    assert.equal(a.minFilter,THREE.LinearMipmapLinearFilter);
    assert.equal(a.generateMipmaps,true);
    assert.equal(a.colorSpace,THREE.NoColorSpace);
    for(let c=0;c<4;c++){
      const values=new Set();
      for(let i=c;i<a.image.data.length;i+=4)values.add(a.image.data[i]);
      assert.ok(values.size>35,'channel '+c+' needs nontrivial variation');
    }
  }finally{a.dispose();b.dispose();}
  assert.throws(()=>createGroundDetailTexture(123),RangeError);
});

test('ground shader extends real standard material chunks and composes with aerial perspective',()=>{
  const texture=createGroundDetailTexture(32),uniforms=createAerialUniforms();
  const material=attachAerialPerspective(attachGroundDetail(new THREE.MeshStandardMaterial({vertexColors:true}),texture),uniforms);
  try{
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uGroundDetail.value,texture);
    assert.equal(shader.uniforms.uAerialDensity,uniforms.uAerialDensity);
    assert.equal(material.bumpMap,texture);
    assert.match(shader.vertexShader,/vGroundUV=uv/);
    assert.match(shader.vertexShader,/vBankOffset=bankOffset/);
    assert.match(shader.fragmentShader,/diffuseColor\.rgb\*=gdTint/);
    assert.match(shader.fragmentShader,/roughnessFactor=mix/);
    assert.match(shader.fragmentShader,/applyAerial\(gl_FragColor/);
    assert.match(material.customProgramCacheKey(),/ground-detail-v1\|aerial-v1$/);
  }finally{texture.dispose();material.dispose();}
});

test('surface sampling uses the rendered triangle, including the diagonal and opposite bank',()=>{
  for(const side of [-1,1]){
    const g=new THREE.BufferGeometry();
    // Sloping ribbon with a non-planar quad and shoreline shift of 1m.
    g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,2*side,2,0,side,4,2,3*side,10,2],3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute([0,1,0,0,1,0,0,1,0,0,1,0],3));
    try{
      const first=sampleBankSurface(g,2,side,.75*side,.5);
      assert.ok(Math.abs(first.y-1.5)<1e-8);
      assert.equal(first.normal.y,1);
      const second=sampleBankSurface(g,2,side,2.25*side,1.5);
      assert.ok(Math.abs(second.y-6.5)<1e-8);
      assert.equal(sampleBankSurface(g,2,side,-2*side,1),null);
    }finally{g.dispose();}
  }
});

test('scatter layout is deterministic, bank-safe, diverse and density tiers are nested',()=>{
  const kinds=new Set();
  for(const index of [-4,0,41,83,999])for(const side of [-1,1]){
    const layout=groundScatterLayout(index,side,0);
    assert.deepEqual(layout,groundScatterLayout(index,side,0));
    assert.ok(layout.length>90&&layout.length<=188);
    assert.notDeepEqual(layout,groundScatterLayout(index+1,side,0));
    for(const item of layout){
      const spec=GROUND_SCATTER[item.kind];kinds.add(item.kind);
      assert.ok(item.zz>=0&&item.zz<CHUNK&&item.offset>=spec.min&&item.offset<=spec.max);
      assert.ok(item.rank>=0&&item.rank<1&&item.size>=spec.scale[0]&&item.size<=spec.scale[1]);
    }
    const warm=groundScatterLayout(index,side,2);
    assert.deepEqual(warm.map(({hex,...item})=>item),layout.map(({hex,...item})=>item));
    assert.notEqual(warm[0].hex,layout[0].hex);
  }
  assert.equal(kinds.size,Object.keys(GROUND_SCATTER).length);
  for(const fine of [true,false])for(let delta=-1;delta<9;delta++){
    assert.ok(groundDensity('low',delta,fine)<=groundDensity('balanced',delta,fine));
    assert.ok(groundDensity('balanced',delta,fine)<=groundDensity('high',delta,fine));
    assert.ok(groundDensity('high',delta+1,fine)<=groundDensity('high',delta,fine));
  }
  assert.equal(groundDensity('high',5,true),0);
});

test('scatter assets have finite lit geometry and stay inside the triangle budget',()=>{
  const assets=new GroundDetails();
  try{
    for(const g of [assets.pebble,...Object.values(assets.geometries)]){
      const {position,normal,color}=g.attributes;
      assert.equal(position.count,normal.count,g.name);
      assert.equal(position.count,color.count,g.name);
      assert.ok(position.count/3>10&&position.count/3<=200,g.name);
      assert.ok(g.boundingSphere.radius<1.5,g.name);
      for(const a of [position,normal,color])assert.ok(a.array.every(Number.isFinite),g.name);
    }
  }finally{assets.dispose();}
});

test('world material and scatter stream, adhere to terrain, preserve boundary rows and dispose',()=>{
  const world=new RiverWorld(new THREE.Scene(),{quality:'low'});
  const scatter=group=>group.children.filter(m=>m.userData.groundScatter);
  try{
    assert.equal(world.groundMaterial.bumpMap,null);
    const low=world.chunks.get(0),old=scatter(low);
    assert.ok(old.length>=4);
    const oldCount=old.reduce((sum,m)=>sum+m.count,0);
    world.setQuality('high');
    assert.equal(world.groundMaterial.bumpMap,world.groundDetails.texture);
    const current=world.chunks.get(0),meshes=scatter(current);
    assert.ok(meshes.reduce((sum,m)=>sum+m.count,0)>oldCount);
    assert.ok(meshes.length<=6);
    let total=0;
    for(const mesh of meshes){
      assert.ok(mesh.isInstancedMesh&&mesh.receiveShadow&&!mesh.castShadow);
      assert.ok(mesh.material.userData.aerialPerspective);
      total+=mesh.count*mesh.geometry.attributes.position.count/3;
      for(let i=0;i<mesh.count;i++){
        const {array}=mesh.instanceMatrix,x=array[i*16+12],y=array[i*16+13],z=array[i*16+14],side=x>shoreline(z,1)?1:-1;
        const bank=current.children[side===1?1:0].geometry,positions=bank.attributes.position;
        let cols=1;while(positions.getZ(cols)===0)cols++;
        const sampled=sampleBankSurface(bank,cols,side,x,z);
        assert.ok(sampled&&Math.abs(y-sampled.y)<.023,mesh.name+' floats or sinks');
      }
    }
    assert.ok(total<50000,'scatter triangles per near chunk: '+total);
    const far=world.chunks.get(5),nearFine=scatter(far).find(m=>m.userData.groundScatter==='gravel');
    assert.equal(nearFine.count,0);
    const matrices=Array.from(nearFine.instanceMatrix.array);
    world.update(5*CHUNK);
    assert.ok(nearFine.count>0);
    assert.deepEqual(Array.from(nearFine.instanceMatrix.array),matrices);
    for(const side of [-1,1]){
      const a=world.makeGround(side,41*CHUNK,null),b=world.makeGround(side,42*CHUNK,null,true);
      try{
        const aa=a.geometry.attributes,bb=b.geometry.attributes;
        let cols=1;while(bb.position.getZ(cols)===0)cols++;
        for(const key of ['color','uv','bankOffset','normal']){
          const u=aa[key],v=bb[key];
          assert.deepEqual(u.array.slice((u.count-cols)*u.itemSize),v.array.slice(0,cols*v.itemSize),key+' seam');
        }
      }finally{a.geometry.dispose();b.geometry.dispose();}
    }
    let disposed=0;
    const resources=[world.groundDetails.texture,world.groundDetails.pebble,...Object.values(world.groundDetails.geometries),...world.groundDetails.materials];
    for(const resource of resources)resource.addEventListener('dispose',()=>disposed++);
    world.dispose();
    assert.equal(disposed,resources.length);
    assert.equal(world.scene.children.length,0);
  }catch(e){if(world.scene.children.length)world.dispose();throw e;}
});
