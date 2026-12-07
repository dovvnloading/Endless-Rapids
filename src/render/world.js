import * as THREE from 'three';
import { riverCenter, riverWidth, random } from '../game/river.js';
import { buildTreeGeometry, createTreeAtlas, forestLayout, TREE_VARIANTS, attachTreeWind } from './trees.js';
import { buildFernGeometry, buildSedgeGeometry } from './undergrowth.js';
import { attachAerialPerspective, createAerialUniforms, HORIZON_DISTANCE } from './aerial-perspective.js';

export const CHUNK = 36;
const MOUNTAIN_REGION=320;
// Identical cross sections at all LOD boundaries, including low quality.
const BANK_OFFSETS=[0,.35,.7,1.1,1.6,2.2,3,4,5.2,6.6,8.2,10,12.2,15,18.5,23,28.5,35,43,52,63,76,92,111,132,165,205,255,320,400,500,620];
const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), position = new THREE.Vector3(), scale = new THREE.Vector3(), color = new THREE.Color();
const palettes = [
  { stone: '#737e7b', moss: '#506d43', foliage: '#244939', tips: '#6b8b4f', earth: '#3d5141' },
  { stone: '#718082', moss: '#496858', foliage: '#23493e', tips: '#638576', earth: '#354c40' },
  { stone: '#8b8576', moss: '#7b7b43', foliage: '#4c5b34', tips: '#a69b52', earth: '#4d5138' },
];
const mix = (a,b,t) => a+(b-a)*t;
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
function hash(x,z) {const h=Math.sin(x*127.1+z*311.7)*43758.5453;return h-Math.floor(h);}
function valueNoise(x,z) {
  const ix=Math.floor(x),iz=Math.floor(z);let fx=x-ix,fz=z-iz;fx*=fx*(3-2*fx);fz*=fz*(3-2*fz);
  return mix(mix(hash(ix,iz),hash(ix+1,iz),fx),mix(hash(ix,iz+1),hash(ix+1,iz+1),fx),fz);
}
function fbm(x,z){return valueNoise(x,z)*.57+valueNoise(x*2.03,z*2.03)*.28+valueNoise(x*4.07,z*4.07)*.15;}
function noise(x,z){return fbm(x*.38,z*.38)*2-1;}
export function landHeight(offset,z,side){
  const d=Math.max(0,offset-.7),ridge=.68+.32*Math.sin(z*.024+side*2.4);
  const slope=Math.min(d,18)*.20+Math.max(0,d-18)*.095;
  return -.18+slope+Math.pow(Math.max(0,d-8),.79)*ridge*.23+noise(offset*side*.85+side*20,z*.7)*Math.min(1.6,d*.22)+Math.sin(z*.046+offset*.15+side)*Math.min(.55,d*.06);
}
export function shoreline(z,side){return riverCenter(z)+side*(riverWidth(z)+.2+Math.sin(z*.19+side)*.19);}

const CLEARING_RADIUS = Object.freeze({ cabin: 9, camp: 6, deer: 5, angler: 4, ranger: 4, otters: 3, heron: 3, cairn: 3, tracks: 4, bigfoot: 5 });

/** Clear a small sightline around authored bank scenes without changing terrain. */
export function insideEncounterClearing(sites,x,z,side,padding=0){
  return sites.some(site=>{
    if(site.side!==side)return false;
    const radius=(CLEARING_RADIUS[site.kind]||4)+padding;
    return Math.hypot((x-site.x)/radius,(z-site.z)/(radius*1.2))<1;
  });
}
function append(list,x,y,z,sx,sy,sz,hex,rotation=0,variation=1,lean=0){list.push({x,y,z,sx,sy,sz,hex,rotation,variation,lean});}
function makeInstances(geometry,material,list,name,shadows=true){
  if(!list.length)return null;const mesh=new THREE.InstancedMesh(geometry,material,list.length);mesh.name=name;
  for(let i=0;i<list.length;i++){const a=list[i];position.set(a.x,a.y,a.z);scale.set(a.sx,a.sy,a.sz);quat.setFromEuler(new THREE.Euler(a.lean,a.rotation,0));matrix.compose(position,quat,scale);mesh.setMatrixAt(i,matrix);color.set(a.hex).multiplyScalar(a.variation);mesh.setColorAt(i,color);}
  mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.castShadow=shadows;mesh.userData.shadowCandidate=shadows;mesh.receiveShadow=true;mesh.computeBoundingSphere();return mesh;
}

function makeMountain(cx,cz,radius,height,seed,distance,material){
  const rng=random(seed),n=distance?36:48,positions=[],uvs=[],indices=[],phase=rng()*10,peakOffset=(rng()-.5)*radius*.32;
  for(let iz=0;iz<=n;iz++)for(let ix=0;ix<=n;ix++){
    const x=(ix/n*2-1)*radius,z=(iz/n*2-1)*radius,dx=(x-peakOffset)/radius,dz=z/radius,r=Math.hypot(dx,dz),angle=Math.atan2(dz,dx);
    const spine=1+Math.sin(angle*5+phase)*.14+Math.sin(angle*11-r*4+phase)*.065;
    let y=Math.pow(Math.max(0,1-r*spine),1.5)*height;
    const erosion=Math.abs(Math.sin(angle*13+Math.sin(r*9+phase)*.75+phase));y-=erosion*Math.min(1,r*4)*Math.max(0,1-r)*height*.075;
    y+=(fbm(x*.048+phase,z*.048)-.5)*Math.min(14,y*.22);y+=(valueNoise(x*.21,z*.21+phase)-.5)*Math.min(2.1,y*.035);
    positions.push(cx+x,y-1.6,cz+z);uvs.push(x*.11,z*.11);if(iz<n&&ix<n){const a=iz*(n+1)+ix;indices.push(a,a+n+1,a+1,a+1,a+n+1,a+n+2);}
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geo.setIndex(indices);geo.computeVertexNormals();
  const colors=[],stone=new THREE.Color(distance?'#87989b':'#647b78'),snow=new THREE.Color(distance?'#d9e0dc':'#d5dcd2'),forest=new THREE.Color(distance?'#738e8b':'#4a6657'),c=new THREE.Color();
  for(let i=0;i<positions.length/3;i++){
    const x=positions[i*3]-cx,y=positions[i*3+1]+1.6,z=positions[i*3+2]-cz,ny=geo.attributes.normal.getY(i),altitude=y/height;
    c.copy(forest).lerp(stone,clamp((altitude-.22)*3.4,0,1));const snowline=.53+(fbm(x*.035+seed,z*.035)-.5)*.24,snowCover=clamp((altitude-snowline)*6,0,1)*clamp((ny-.26)*2.5,0,1);
    c.lerp(snow,snowCover);c.multiplyScalar(.85+fbm(x*.13,z*.13)*.27);colors.push(c.r,c.g,c.b);
  }
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));const mesh=new THREE.Mesh(geo,material);mesh.name='Eroded alpine massif';return mesh;
}

/** Smooth glacial landform, fine mineral voxels and instanced alpine forest assets. */
export class RiverWorld {
  constructor(scene,{quality='high',aerialUniforms=createAerialUniforms()}={}){
    this.scene=scene;this.aerialUniforms=aerialUniforms;this.horizonChunks=new Map();this.mountainRegions=new Map();this.quality=quality==='medium'?'balanced':quality;this.chunks=new Map();this.encounterSites=[];this.encounterKey='';this.root=new THREE.Group();this.root.name='Endless alpine river';scene.add(this.root);
    this.box=new THREE.BoxGeometry(1,1,1);this.fern=buildFernGeometry(8175);this.sedge=buildSedgeGeometry(45832);this.forestClock={value:0};
    this.treeAtlas=createTreeAtlas();
    this.treeGeometries=Object.fromEntries(['near','mid','far'].map(detail=>[detail,Array.from({length:TREE_VARIANTS},(_,variant)=>buildTreeGeometry(variant,detail))]));
    this.treeMaterial=attachTreeWind(new THREE.MeshStandardMaterial({map:this.treeAtlas,vertexColors:true,roughness:.94,metalness:0,alphaTest:.22,side:THREE.DoubleSide}),this.forestClock);
    this.treeDepth=attachTreeWind(new THREE.MeshDepthMaterial({map:this.treeAtlas,alphaTest:.22,side:THREE.DoubleSide,depthPacking:THREE.RGBADepthPacking}),this.forestClock);
    this.rockMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.84,metalness:.015});
    this.groundMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.97});
    this.wetMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.3,metalness:.045});
    this.leafMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1});
    this.understoryMaterial=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:1,side:THREE.DoubleSide});
    this.mountains=new THREE.Group();this.mountains.name='Atmospheric mountain range';this.root.add(this.mountains);
    this.horizonRoot=new THREE.Group();this.horizonRoot.name='Continuous distant valley';this.root.add(this.horizonRoot);
    this.mountainMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0});
    // Opaque, multi-tier crowns avoid distant alpha-card shimmer and remain
    // inexpensive to instance. Their roots, height and seed match forestLayout.
    this.horizonTrees=[
      new THREE.LatheGeometry([[0,0],[.035,0],[.035,.21],[.23,.21],[.13,.39],[.19,.39],[.085,.62],[.13,.62],[0,1]].map(([x,y])=>new THREE.Vector2(x,y)),7),
      new THREE.LatheGeometry([[0,0],[.028,0],[.03,.34],[.19,.34],[.245,.52],[.21,.72],[.12,.9],[0,1]].map(([x,y])=>new THREE.Vector2(x,y)),7),
    ];
    this.horizonTreeMaterial=new THREE.MeshStandardMaterial({roughness:1});
    for(const material of [this.treeMaterial,this.rockMaterial,this.groundMaterial,this.wetMaterial,this.leafMaterial,this.understoryMaterial,this.mountainMaterial,this.horizonTreeMaterial])
      attachAerialPerspective(material,this.aerialUniforms);
    this.lastZ=0;this.update(0,0);
  }
  makeGround(side,start,palette,coarse=false){
    const steps=coarse?12:this.quality==='low'?24:48;
    const offsets=BANK_OFFSETS;
    const p=[],c=[],uv=[],ids=[],normals=[],tone=new THREE.Color(),rock=new THREE.Color(palette.stone),earth=new THREE.Color(palette.earth),moss=new THREE.Color(palette.moss);
    for(let j=0;j<=steps;j++){
      const zz=j/steps*CHUNK,z=start+zz;
      for(let i=0;i<offsets.length;i++){
        const d=offsets[i],x=shoreline(z,side)+side*d,height=landHeight(d,z,side);p.push(x,height,zz);uv.push(x*.38,z*.38);
        // Common analytical normals remove lighting seams at the LOD joins.
        const e=.25,dx=(landHeight(d+e,z,side)-landHeight(Math.max(0,d-e),z,side))/(d<e?d+e:2*e)*side;
        const dz=(landHeight(d,z+e,side)-landHeight(d,z-e,side))/(2*e)-dx*(shoreline(z+e,side)-shoreline(z-e,side))/(2*e);
        const inv=1/Math.hypot(dx,1,dz);normals.push(-dx*inv,inv,-dz*inv);
        const patch=fbm(x*.26+side*20,z*.26);tone.copy(rock).lerp(earth,clamp((d-1.4)/6,0,1));tone.lerp(moss,Math.max(0,patch-.38)*1.3*clamp(d/3,0,1));tone.multiplyScalar(.76+fbm(x*1.5,z*1.5)*.32);c.push(tone.r,tone.g,tone.b);
        if(j<steps&&i<offsets.length-1){const a=j*offsets.length+i,b=a+offsets.length;if(side===1)ids.push(a,b,a+1,a+1,b,b+1);else ids.push(a,a+1,b,a+1,b+1,b);}
      }
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(c,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(ids);geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    const mesh=new THREE.Mesh(geo,this.groundMaterial);mesh.name='Continuous glacial forest floor';mesh.receiveShadow=true;mesh.userData.ownedGeometry=true;return mesh;
  }
  addHorizonForest(group,index,palette,biome,outerOnly=false){
    const start=index*CHUNK,trees=[[],[]];
    for(const side of [-1,1]){
      if(!outerOnly)for(const tree of forestLayout(index,side,biome)){
        const {zz,offset,height,width,rotation,variation,lean,variant}=tree,z=start+zz;
        const broad=variant>=6?1:0,x=shoreline(z,side)+side*offset;
        if(insideEncounterClearing(this.encounterSites,x,z,side,2.5))continue;
        append(trees[broad],x,landHeight(offset,z,side)-.08,zz,
          height*width,height,height*width,palette.foliage,rotation,variation,lean);
      }
      // Same outer stands in both the full and coarse chunks: they do not
      // disappear when the detail boundary advances.
      const rng=random(Math.imul(index+93021,24917)^Math.imul(side,9137));
      for(let i=0;i<12;i++){
        const zz=rng()*CHUNK,z=start+zz,offset=78+rng()*74,height=6+rng()*10;
        append(trees[0],shoreline(z,side)+side*offset,landHeight(offset,z,side),zz,height*.85,height,height*.85,palette.foliage,rng()*6.28,.72+rng()*.40);
      }
    }
    for(let i=0;i<2;i++){
      const mesh=makeInstances(this.horizonTrees[i],this.horizonTreeMaterial,trees[i],'Distant forest crowns',false);
      if(mesh){mesh.receiveShadow=false;group.add(mesh);}
    }
  }
  buildHorizonChunk(index){
    const start=index*CHUNK,biome=((Math.floor(Math.max(0,start)/1500)%3)+3)%3,palette=palettes[biome];
    const group=new THREE.Group();group.name='Distant valley '+index;group.position.z=start;group.userData.encounterKey=this.chunkEncounterKey(index);
    for(const side of [-1,1])group.add(this.makeGround(side,start,palette,true));
    this.addHorizonForest(group,index,palette,biome);
    this.horizonRoot.add(group);this.horizonChunks.set(index,group);
  }
  releaseHorizonChunk(group){
    this.horizonRoot.remove(group);
    group.traverse(object=>{if(object.isInstancedMesh)object.dispose();else if(object.userData.ownedGeometry)object.geometry.dispose();});
  }
  updateHorizon(current,ahead){
    const first=current+ahead+1,last=current+Math.ceil(HORIZON_DISTANCE/CHUNK)+1;
    for(const [index,group] of this.horizonChunks)if(index<first||index>last){
      this.releaseHorizonChunk(group);this.horizonChunks.delete(index);
    }
    for(let index=first;index<=last;index++)if(!this.horizonChunks.has(index))this.buildHorizonChunk(index);
  }
  updateMountains(z){
    const current=Math.floor(z/MOUNTAIN_REGION),first=current-2,last=current+7;
    for(const [index,group] of this.mountainRegions)if(index<first||index>last){
      this.mountains.remove(group);group.traverse(mesh=>mesh.geometry?.dispose());this.mountainRegions.delete(index);
    }
    for(let index=first;index<=last;index++){
      if(this.mountainRegions.has(index))continue;
      const group=new THREE.Group();group.name='Anchored massif '+index;
      const rng=random(Math.imul(index+71021,97231));
      for(const side of [-1,1]){
        const cz=index*MOUNTAIN_REGION+MOUNTAIN_REGION*.5+(rng()-.5)*110;
        const radius=140+rng()*70,cx=riverCenter(cz)+side*(radius+56+rng()*32);
        group.add(makeMountain(cx,cz,radius,105+rng()*85,Math.floor(rng()*1e6),false,this.mountainMaterial));
        const farZ=cz+90+(rng()-.5)*95,farRadius=235+rng()*95;
        const farX=riverCenter(farZ)+side*(farRadius+170+rng()*110);
        group.add(makeMountain(farX,farZ,farRadius,220+rng()*125,Math.floor(rng()*1e6),true,this.mountainMaterial));
      }
      this.mountains.add(group);this.mountainRegions.set(index,group);
    }
  }
  buildChunk(index){
    const group=new THREE.Group();group.name=`Riverbank ${index}`;group.position.z=index*CHUNK;
    group.userData.encounterKey=this.chunkEncounterKey(index);
    const start=index*CHUNK,rng=random((index+50000)*62851),palette=palettes[((Math.floor(Math.max(0,start)/1500)%3)+3)%3],low=this.quality==='low';
    const rocks=[],wet=[],ferns=[],sedges=[],accents=[],trees=new Map();
    const biome=((Math.floor(Math.max(0,start)/1500)%3)+3)%3;
    for(const side of [-1,1]){
      group.add(this.makeGround(side,start,palette));
      // Irregular gravel and wet, fine fragments break the waterline naturally.
      for(let p=0;p<(low?65:150);p++){
        const zz=rng()*CHUNK,z=start+zz,d=.4+Math.pow(rng(),1.8)*4.5,x=shoreline(z,side)+side*d,size=.07+Math.pow(rng(),3)*.34;
        append(wet,x,landHeight(d,z,side)+size*.26,zz,size*1.3,size*.65,size,palette.stone,rng()*Math.PI,.58+rng()*.35,(rng()-.5)*.5);
      }
      // Fine 23 cm cells follow each boulder's own rotation and mineral strata.
      for(let b=0;b<(low?3:4);b++){
        const zz=rng()*CHUNK,worldZ=start+zz,radius=.9+rng()*1.5,offset=.9+rng()*7,x=shoreline(worldZ,side)+side*offset,base=landHeight(offset,worldZ,side)-.1;
        const cell=low?.40:.23,stretch=.8+rng()*.5,angle=rng()*Math.PI,cs=Math.cos(angle),sn=Math.sin(angle);
        const hidden=insideEncounterClearing(this.encounterSites,x,worldZ,side,radius);
        for(let rx=-radius;rx<=radius;rx+=cell)for(let rz=-radius;rz<=radius;rz+=cell){
          const dist=(rx*rx+rz*rz*stretch)/(radius*radius);if(dist>.94+noise(rx*3+b,rz*3)*.12)continue;
          const h=Math.max(cell,Math.sqrt(Math.max(0,1-dist))*radius*.78+noise(rx*3,rz*3+b)*.19),q=Math.ceil(h/cell)*cell,px=x+rx*cs+rz*sn,pz=zz-rx*sn+rz*cs;
          // Consume random values even in clearings to preserve the landscape.
          const variation=.74+rng()*.25;
          if(!hidden)append(rocks,px,base+q*.5,pz,cell*.995,q,cell*.995,palette.stone,angle,variation);
          if(dist<.72&&rng()<.32){const height=.045+rng()*.06,tone=.74+rng()*.36;if(!hidden)append(accents,px,base+q+.022,pz,cell,height,cell,palette.moss,angle,tone);}
        }
      }
      // Whole-tree instances with different crown architectures and rooted,
      // curved trunks. Lateral distance caps LOD, and chunk distance selects
      // the current mesh. The instance matrix and seeded skeleton stay put.
      for(const tree of forestLayout(index,side,biome)){
        if(low&&!tree.keepLow)continue;
        const {zz,offset,variant,height,width,rotation,variation,lean,hex,outer}=tree;
        const z=start+zz,x=shoreline(z,side)+side*offset,y=landHeight(offset,z,side)-.08;
        if(insideEncounterClearing(this.encounterSites,x,z,side,2.5))continue;
        const detail=outer||low?'far':this.quality==='balanced'||offset>19?'mid':'near';
        // Keep outer/low instances non-shadowing even if a batch uses the same LOD.
        const shadows=!low&&!outer,key=detail+':'+variant+':'+shadows;
        if(!trees.has(key))trees.set(key,{detail,variant,shadows,list:[]});
        append(trees.get(key).list,x,y,zz,height*width,height,height*width,hex,rotation,variation,lean);
      }
      // Broken patches of ferns and sedges bridge the forest and wet gravel.
      // A separate render-only seed preserves the underlying rock field.
      const plants=random(Math.imul(index+50173,97231)^Math.imul(side,15881));
      for(let p=0;p<(low?22:49);p++){
        const zz=plants()*CHUNK,z=start+zz,offset=1.9+Math.pow(plants(),1.6)*17,x=shoreline(z,side)+side*offset;
        const y=landHeight(offset,z,side)-.03,patch=fbm(x*.23,z*.23),fern=offset>4.1&&patch>.43&&plants()<.70;
        if(patch<.27)continue;
        const r=fern?.53+plants()*.83:.35+plants()*.74;
        const height=r*(.76+plants()*.38),rotation=plants()*Math.PI*2,variation=.73+plants()*.36,lean=(plants()-.5)*.17;
        if(!insideEncounterClearing(this.encounterSites,x,z,side))append(fern?ferns:sedges,x,y,zz,r,height,r,fern?palette.moss:palette.tips,rotation,variation,lean);
      }
    }
    const specs=[[rocks,this.box,this.rockMaterial,'Fine mineral voxels',true],[wet,this.box,this.wetMaterial,'Wet glacial gravel',false],[ferns,this.fern,this.understoryMaterial,'Fern understory',false],[sedges,this.sedge,this.understoryMaterial,'Riverbank sedges',false],[accents,this.box,this.leafMaterial,'Moss crowns and wildflowers',false]];
    for(const [list,geometry,material,name,shadows]of specs){const mesh=makeInstances(geometry,material,list,name,shadows);if(mesh)group.add(mesh);}
    for(const {detail,variant,shadows,list} of trees.values()){
      const geometry=this.treeGeometries[detail][variant];
      const mesh=makeInstances(geometry,this.treeMaterial,list,geometry.name,shadows);
      if(mesh){mesh.userData.treeBatch=true;mesh.userData.variant=variant;mesh.userData.baseDetail=detail;mesh.customDepthMaterial=this.treeDepth;group.add(mesh);}
    }
    this.addHorizonForest(group,index,palette,biome,true);
    this.root.add(group);this.chunks.set(index,group);
  }
  releaseChunk(group){this.root.remove(group);group.traverse(object=>{if(object.isInstancedMesh)object.dispose();else if(object.userData.ownedGeometry)object.geometry.dispose();});}
  chunkEncounterKey(index){
    const start=index*CHUNK;
    return this.encounterSites.filter(site=>site.z>=start-17&&site.z<=start+CHUNK+17).map(site=>`${site.id}:${site.x}:${site.z}:${site.side}:${site.kind}`).join('|');
  }
  setEncounters(sites=[]){
    const key=sites.map(site=>`${site.id}:${site.x}:${site.z}:${site.side}:${site.kind}`).join('|');
    if(key===this.encounterKey)return;
    this.encounterSites=sites;this.encounterKey=key;
    for(const[index,group]of this.chunks){
      if(group.userData.encounterKey===this.chunkEncounterKey(index))continue;
      this.releaseChunk(group);this.chunks.delete(index);
    }
    for(const [index,group] of this.horizonChunks){
      if(group.userData.encounterKey===this.chunkEncounterKey(index))continue;
      this.releaseHorizonChunk(group);this.horizonChunks.delete(index);
    }
    this.shadowChunk=undefined;
  }
  update(z,time=this.forestClock.value){
    this.lastZ=z;this.forestClock.value=time;const current=Math.floor(z/CHUNK),before=1,ahead=this.quality==='low'?6:this.quality==='balanced'?7:8;
    for(const[index,group]of this.chunks)if(index<current-before||index>current+ahead){this.releaseChunk(group);this.chunks.delete(index);}
    for(let index=current-before;index<=current+ahead;index++)if(!this.chunks.has(index))this.buildChunk(index);
    if(this.shadowChunk!==current){
      for(const[index,group]of this.chunks)group.traverse(object=>{
        if(!object.isInstancedMesh)return;
        const delta=index-current;
        object.castShadow=Boolean(object.userData.shadowCandidate)&&delta>=-1&&delta<=2;
        if(!object.userData.treeBatch)return;
        const {baseDetail,variant}=object.userData;
        const detail=baseDetail==='far'||delta>3?'far':baseDetail==='mid'||delta>1?'mid':'near';
        const geometry=this.treeGeometries[detail][variant];
        if(object.geometry!==geometry){object.geometry=geometry;object.name=geometry.name;object.computeBoundingSphere();}
      });
      this.shadowChunk=current;
    }
    this.updateHorizon(current,ahead);this.updateMountains(z);
  }
  setQuality(quality){quality=quality==='medium'?'balanced':quality;if(quality===this.quality)return;this.quality=quality;for(const group of this.chunks.values())this.releaseChunk(group);this.chunks.clear();this.shadowChunk=undefined;this.update(this.lastZ);}
  dispose(){
    this.scene.remove(this.root);for(const group of this.horizonChunks.values())this.releaseHorizonChunk(group);this.horizonChunks.clear();for(const g of this.horizonTrees)g.dispose();this.horizonTreeMaterial.dispose();for(const group of this.chunks.values())this.releaseChunk(group);this.chunks.clear();this.box.dispose();this.fern.dispose();this.sedge.dispose();this.treeAtlas.dispose();this.treeDepth.dispose();
    for(const geometries of Object.values(this.treeGeometries))for(const geometry of geometries)geometry.dispose();
    for(const material of[this.rockMaterial,this.groundMaterial,this.wetMaterial,this.leafMaterial,this.understoryMaterial,this.treeMaterial])material.dispose();this.mountains.traverse(object=>object.geometry?.dispose());this.mountainRegions.clear();this.mountainMaterial.dispose();
  }
}
