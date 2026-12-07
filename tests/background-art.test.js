import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MOUNTAIN_REGION, MASSIF_INNER, MASSIF_OUTER, mountainPeaks, mountainRelief, mountainElevation, mountainRegionGeometry, createMassifTexture, attachMassifDetail } from '../src/render/mountain-landforms.js';
import { createWeatherTexture, createWeatherUniforms, cloudCoordinates, weatherQuality, weatherGLSL } from '../src/render/sky-weather.js';
import { attachAerialPerspective, createAerialUniforms } from '../src/render/aerial-perspective.js';
import { RiverWorld } from '../src/render/world.js';
import { ALPINE_GROVE_CAP, buildAlpineGroveGeometry, sampleMassif, alpineGroveLayout, alpineGroveCount } from '../src/render/mountain-forest.js';
import { RiverWater } from '../src/render/water.js';
import { Atmosphere } from '../src/render/atmosphere.js';

function checkTexture(factory,size){
  const a=factory(size),b=factory(size);
  try{
    assert.deepEqual(a.image.data,b.image.data);
    assert.equal(a.image.data.length,size*size*4);
    assert.equal(a.colorSpace,THREE.NoColorSpace);
    assert.equal(a.wrapS,THREE.RepeatWrapping);assert.equal(a.wrapT,THREE.RepeatWrapping);
    assert.equal(a.generateMipmaps,true);assert.equal(a.minFilter,THREE.LinearMipmapLinearFilter);
    for(let c=0;c<4;c++){
      const values=new Set();
      for(let i=c;i<a.image.data.length;i+=4)values.add(a.image.data[i]);
      assert.ok(values.size>40,'channel '+c+' variation');
    }
  }finally{a.dispose();b.dispose();}
}
test('mountain and weather textures are deterministic, mipmapped periodic linear data',()=>{
  checkTexture(createMassifTexture,128);checkTexture(createWeatherTexture,128);
  assert.throws(()=>createMassifTexture(100),RangeError);
  assert.throws(()=>createWeatherTexture(100),RangeError);
});
test('weather field contains clear, thin and dense cloud bodies rather than uniform overcast',()=>{
  const texture=createWeatherTexture(256);
  try{
    let clear=0,thin=0,dense=0,high=0;
    const {data}=texture.image,n=data.length/4;
    for(let i=0;i<data.length;i+=4){
      const body=(data[i]*.89+data[i+3]*.11)/255;
      if(body<.365)clear++;else if(body>.625)dense++;else thin++;
      if(data[i+2]/255>.63)high++;
    }
    assert.ok(clear>n*.04&&clear<n*.75,'clear coverage '+clear/n);
    assert.ok(thin>n*.20,'soft transitions');
    assert.ok(dense>n*.03&&dense<n*.65,'dense cloud coverage '+dense/n);
    assert.ok(high>n*.03&&high<n*.60,'cirrus coverage '+high/n);
  }finally{texture.dispose();}
});
test('cloud projections are finite, world anchored, layer-specific and advect independently',()=>{
  const dir=[.2,.4,.8],eye=[20,5,100],t=9;
  const low=cloudCoordinates(dir,eye,t),high=cloudCoordinates(dir,eye,t,'cirrus');
  assert.deepEqual(low,cloudCoordinates(dir,eye,t));
  assert.notDeepEqual(low,high);
  const next=cloudCoordinates(dir,eye,t+100),nextHigh=cloudCoordinates(dir,eye,t+100,'cirrus');
  assert.ok(Math.abs(next[0]-low[0]+.036)<1e-8);
  assert.ok(Math.abs(nextHigh[0]-high[0]+.013)<1e-8);
  const moved=cloudCoordinates(dir,[eye[0]+820,eye[1],eye[2]],t);
  assert.ok(Math.abs(moved[0]-low[0]-.1)<1e-8);
  for(const y of [-1,0,.001,.02,1])for(const layer of ['cumulus','cirrus'])assert.ok(cloudCoordinates([1,y,0],eye,t,layer).every(Number.isFinite));
  assert.equal(weatherQuality('low'),0);assert.equal(weatherQuality('balanced'),1);assert.equal(weatherQuality('high'),2);
  assert.match(weatherGLSL,/weatherCoordinates\(dir,origin,true\)/);
  assert.match(weatherGLSL,/towardSun\*2\.1/);
});
test('alpine peaks have four seeded strata of landforms per side and bounded continuous relief',()=>{
  const signatures=new Set(),shapes=new Set();
  for(const index of [-10,-1,0,1,8,400]){
    const peaks=mountainPeaks(index);
    assert.deepEqual(peaks,mountainPeaks(index));assert.equal(peaks.length,8);
    for(const kind of ['front','main','shoulder','remote'])assert.equal(peaks.filter(p=>p.kind===kind).length,2);
    for(const p of peaks){
      shapes.add(p.shape);
      const summit=mountainRelief(p.cx+p.peakOffset,p.cz,p);
      assert.ok(summit>p.height*.88&&summit<p.height*1.15);
      assert.equal(mountainRelief(p.cx+p.radius*2,p.cz,p),0);
      assert.ok(mountainRelief(p.cx+p.radius*.42,p.cz+p.radius*.13,p)>=0);
      signatures.add([p.cx,p.cz,p.shape,p.height].join(','));
    }
    assert.equal(mountainElevation(0,index*MOUNTAIN_REGION,peaks),-1.6);
    assert.equal(mountainElevation(MASSIF_INNER,index*MOUNTAIN_REGION,peaks),-1.6);
    assert.equal(mountainElevation(MASSIF_OUTER,index*MOUNTAIN_REGION,peaks),-1.6);
  }
  assert.equal(shapes.size,3);assert.equal(signatures.size,48);
});
test('massif geometry has real snow, timberline and scree masks; bounded topology and seam attributes',()=>{
  let snow=0,forest=0,scree=0,highest=-Infinity;
  for(const side of [-1,1]){
    const a=mountainRegionGeometry(3,side),b=mountainRegionGeometry(4,side);
    try{
      const {position,normal,color,massifSurface}=a.attributes;
      assert.equal(position.count,4551);assert.equal(a.index.count/3,8800);
      for(const g of [a,b])for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite));
      assert.equal(position.count,massifSurface.count);
      for(let i=0;i<position.count;i++){
        highest=Math.max(highest,position.getY(i));
        const s=massifSurface.getX(i),f=massifSurface.getY(i),r=massifSurface.getZ(i);
        assert.ok(s>=0&&s<=1&&f>=0&&f<=1&&r>=0&&r<=1&&s+f<1.00001);
        if(s>.45)snow++;if(f>.40&&position.getY(i)>18)forest++;if(r>.35)scree++;
        assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5);
      }
      const cols=111;
      for(const key of ['position','normal','color','massifSurface']){
        const x=a.attributes[key],y=b.attributes[key];
        assert.deepEqual(x.array.slice((x.count-cols)*x.itemSize),y.array.slice(0,cols*y.itemSize),key+' seam');
      }
    }finally{a.dispose();b.dispose();}
  }
  assert.ok(snow>100&&forest>100&&scree>100,'nontrivial material coverage');
  assert.ok(highest>240&&highest<550,'mountain crest height '+highest);
});
test('massif PBR hook composes with aerial state and uses shared quality and texture',()=>{
  const tex=createMassifTexture(32),quality={value:2},uniforms=createAerialUniforms();
  const weather=createWeatherUniforms(tex);
  const material=attachAerialPerspective(attachMassifDetail(new THREE.MeshStandardMaterial({vertexColors:true}),tex,quality,weather,uniforms.uAerialSun),uniforms);
  try{
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uMassifMap.value,tex);assert.equal(shader.uniforms.uMassifQuality,quality);
    assert.equal(shader.uniforms.uAerialDensity,uniforms.uAerialDensity);
    assert.match(shader.vertexShader,/vMassifSurface=massifSurface/);
    assert.match(shader.fragmentShader,/mfSnow/);assert.match(shader.fragmentShader,/mfCrack/);
    assert.match(shader.fragmentShader,/applyAerial\(gl_FragColor/);
    assert.equal(shader.uniforms.uWeatherMap,weather.uWeatherMap);assert.equal(shader.uniforms.uWeatherTime,weather.uWeatherTime);
    assert.equal(shader.uniforms.uMassifSun,uniforms.uAerialSun);assert.match(shader.fragmentShader,/mfShade/);
    assert.match(material.customProgramCacheKey(),/massif-material-v2\|aerial-v1$/);
  }finally{tex.dispose();material.dispose();}
});
test('weather texture and clock are shared by sky and analytic river reflection, and owned once',()=>{
  const scene=new THREE.Scene(),uniforms=createAerialUniforms(),sun=uniforms.uAerialSun.value;
  const atmosphere=new Atmosphere(scene,sun,uniforms),water=new RiverWater(scene,sun,'low',uniforms,atmosphere.weatherUniforms);
  let disposed=0;atmosphere.cloudTexture.addEventListener('dispose',()=>disposed++);
  try{
    for(const key of Object.keys(atmosphere.weatherUniforms)){
      assert.equal(atmosphere.sky.material.uniforms[key],atmosphere.weatherUniforms[key]);
      assert.equal(water.mesh.material.uniforms[key],atmosphere.weatherUniforms[key]);
    }
    atmosphere.update(80,17,new THREE.PerspectiveCamera());
    assert.equal(water.mesh.material.uniforms.uWeatherTime.value,17);
    atmosphere.setQuality('low');assert.equal(water.mesh.material.uniforms.uWeatherQuality.value,0);
    atmosphere.setQuality('high');assert.equal(water.mesh.material.uniforms.uWeatherQuality.value,2);
    assert.match(atmosphere.sky.material.fragmentShader,/weatherSky\(dir,cameraPosition/);
    assert.match(water.mesh.material.fragmentShader,/weatherReflection\(r,worldPosition.xyz/);
    assert.equal(disposed,0);
  }finally{water.dispose();assert.equal(disposed,0);atmosphere.dispose();}
  assert.equal(disposed,1);assert.equal(scene.children.length,0);
  assert.equal(createWeatherUniforms().uWeatherEnabled.value,0);
});
test('streaming preserves mountain material resources and geometry through quality changes',()=>{
  const scene=new THREE.Scene(),world=new RiverWorld(scene,{quality:'low'}),anchor=world.mountainRegions.get(1);
  let disposed=0;world.massifTexture.addEventListener('dispose',()=>disposed++);
  try{
    assert.equal(world.massifQuality.value,0);
    const p=anchor.children[0].geometry.attributes.position.array.slice(0,12);
    world.setQuality('high');assert.equal(world.massifQuality.value,2);assert.equal(world.mountainRegions.get(1),anchor);
    world.update(345,8);assert.equal(world.mountainRegions.get(1),anchor);
    assert.deepEqual(anchor.children[0].geometry.attributes.position.array.slice(0,12),p);
    assert.equal(world.mountainRegions.size,10);
    assert.ok([...world.mountainRegions.values()].every(group=>group.children.every(m=>m.material===(m.userData.alpineGrove?world.alpineGroveMaterial:world.mountainMaterial))));
    assert.ok(world.mountainMaterial.userData.aerialPerspective);
    assert.equal(disposed,0);
  }finally{world.dispose();}
  assert.equal(disposed,1);assert.equal(scene.children.length,0);
});

test('mountain timberline groves are deterministic, rooted and bounded across quality tiers',()=>{
  const geo=buildAlpineGroveGeometry();
  assert.ok(geo.index.count/3<=96);assert.ok(geo.attributes.position.array.every(Number.isFinite));
  let count=0;
  try{
    for(const index of [0,1,3])for(const side of [-1,1]){
      const mountain=mountainRegionGeometry(index,side);
      try{
        const list=alpineGroveLayout(index,side,mountain);
        assert.deepEqual(list,alpineGroveLayout(index,side,mountain));assert.ok(list.length<=ALPINE_GROVE_CAP);
        count+=list.length;
        for(const a of list){
          const sample=sampleMassif(mountain,a.x,a.z);
          assert.ok(Math.abs(sample.y-a.y-.11)<1e-6);
          assert.ok(sample.forest>=.24&&sample.snow<=.28);
          assert.ok(a.z>=index*MOUNTAIN_REGION&&a.z<(index+1)*MOUNTAIN_REGION);
        }
        assert.equal(alpineGroveLayout(index,side,mountain,()=>1e6).length,0);
      }finally{mountain.dispose();}
    }
    assert.ok(count>0);
    assert.ok(alpineGroveCount(72,'low',0)<alpineGroveCount(72,'balanced',0));
    assert.ok(alpineGroveCount(72,'balanced',0)<alpineGroveCount(72,'high',0));
    assert.ok(alpineGroveCount(72,'high',6)<alpineGroveCount(72,'high',0));
  }finally{geo.dispose();}
});
