import * as THREE from 'three';
import { riverCenter, riverWidth, random } from '../game/river.js';
import { buildTreeGeometry, createTreeAtlas, forestLayout, TREE_VARIANTS, attachTreeWind } from './trees.js';
import { buildFernGeometry, buildSedgeGeometry } from './undergrowth.js';
import { GroundDetails, attachGroundDetail, sampleBankSurface } from './ground-detail.js';
import { BOULDER_VARIANTS, buildBoulderGeometry, attachLithicDetail } from './bank-geology.js';
import { GroundEcology, forestFloorAnchors, floorHabitat } from './bank-ecology.js';
import { attachAerialPerspective, createAerialUniforms, HORIZON_DISTANCE } from './aerial-perspective.js';

export const CHUNK = 36;
export const MOUNTAIN_REGION=320;
// Identical cross sections at all LOD boundaries, including low quality.
const BANK_OFFSETS=[0,.35,.7,1.1,1.6,2.2,3,4,5.2,6.6,8.2,10,12.2,15,18.5,23,28.5,35,43,52,63,76,92,111,132,165,205,255,320,400,500,620];
const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), groundYaw = new THREE.Quaternion(), up = new THREE.Vector3(0,1,0), position = new THREE.Vector3(), scale = new THREE.Vector3(), color = new THREE.Color();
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


// Keep the established high-quality placement, then take stable subsets
// on other quality tiers. The legacy stream is advanced without creating
// its former hundreds of voxel columns. All consumers share this layout.
export function bankDetailLayout(index){
  const start=index*CHUNK,rng=random((index+50000)*62851),result=[];
  for(const side of [-1,1]){
    const wet=[],rocks=[];
    for(let p=0;p<150;p++){
      const zz=rng()*CHUNK,z=start+zz,offset=.4+Math.pow(rng(),1.8)*4.5,x=shoreline(z,side)+side*offset,size=.07+Math.pow(rng(),3)*.34;
      const rotation=rng()*Math.PI,variation=.58+rng()*.35,lean=(rng()-.5)*.5;
      wet.push({zz,z,x,offset,size,rotation,variation,lean,keepLow:p<65});
    }
    for(let b=0;b<4;b++){
      const zz=rng()*CHUNK,z=start+zz,radius=.9+rng()*1.5,offset=.9+rng()*7,x=shoreline(z,side)+side*offset;
      const cell=.23,stretch=.8+rng()*.5,angle=rng()*Math.PI;
      const variant=((Math.imul(index,13)+b+(side===1?2:0))%BOULDER_VARIANTS+BOULDER_VARIANTS)%BOULDER_VARIANTS;
      rocks.push({zz,z,x,offset,radius,stretch,angle,variant,side,keepLow:b<3});
      for(let rx=-radius;rx<=radius;rx+=cell)for(let rz=-radius;rz<=radius;rz+=cell){
        const dist=(rx*rx+rz*rz*stretch)/(radius*radius);
        if(dist>.94+noise(rx*3+b,rz*3)*.12)continue;
        rng();if(dist<.72&&rng()<.32){rng();rng();}
      }
    }
    result.push({side,wet,rocks});
  }
  return result;
}

const CLEARING_RADIUS = Object.freeze({ cabin: 9, camp: 6, deer: 5, angler: 4, ranger: 4, otters: 3, heron: 3, cairn: 3, tracks: 4, bigfoot: 5 });

/** Clear a small sightline around authored bank scenes without changing terrain. */
export function insideEncounterClearing(sites,x,z,side,padding=0){
  return sites.some(site=>{
    if(site.side!==side)return false;
    const radius=(CLEARING_RADIUS[site.kind]||4)+padding;
    return Math.hypot((x-site.x)/radius,(z-site.z)/(radius*1.2))<1;
  });
}
function append(list,x,y,z,sx,sy,sz,hex,rotation=0,variation=1,lean=0,normal=null){list.push({x,y,z,sx,sy,sz,hex,rotation,variation,lean,normal});}
function makeInstances(geometry,material,list,name,shadows=true){
  if(!list.length)return null;const mesh=new THREE.InstancedMesh(geometry,material,list.length);mesh.name=name;
  for(let i=0;i<list.length;i++){const a=list[i];position.set(a.x,a.y,a.z);scale.set(a.sx,a.sy,a.sz);if(a.normal){quat.setFromUnitVectors(up,a.normal);groundYaw.setFromAxisAngle(up,a.rotation);quat.multiply(groundYaw);}else quat.setFromEuler(new THREE.Euler(a.lean,a.rotation,0));matrix.compose(position,quat,scale);mesh.setMatrixAt(i,matrix);color.set(a.hex).multiplyScalar(a.variation);mesh.setColorAt(i,color);}
  mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.castShadow=shadows;mesh.userData.shadowCandidate=shadows;mesh.receiveShadow=true;mesh.computeBoundingSphere();return mesh;
}

// Each streamed region owns a disjoint rectangular patch on each valley side.
// Nearby and distant summits contribute to ONE elevation field, rather than
// drawing independent intersecting mountain shells.
const MOUNTAIN_STEP=10, MOUNTAIN_INNER=50, MOUNTAIN_OUTER=1150;
function mountainPeaks(index){
  const rng=random(Math.imul(index+71021,97231)),peaks=[];
  function add(cx,cz,radius,height,seed){
    const shape=random(seed),phase=shape()*10,peakOffset=(shape()-.5)*radius*.32;
    peaks.push({cx,cz,radius,height,phase,peakOffset});
  }
  for(const side of [-1,1]){
    const cz=index*MOUNTAIN_REGION+MOUNTAIN_REGION*.5+(rng()-.5)*110;
    const radius=140+rng()*70,cx=riverCenter(cz)+side*(radius+56+rng()*32);
    add(cx,cz,radius,105+rng()*85,Math.floor(rng()*1e6));
    const farZ=cz+90+(rng()-.5)*95,farRadius=235+rng()*95;
    const farX=riverCenter(farZ)+side*(farRadius+170+rng()*110);
    add(farX,farZ,farRadius,220+rng()*125,Math.floor(rng()*1e6));
  }
  return peaks;
}
function mountainRelief(x,z,peak){
  const {cx,cz,radius,height,phase,peakOffset}=peak;
  const lx=x-cx,lz=z-cz,dx=(lx-peakOffset)/radius,dz=lz/radius;
  if(Math.abs(dx)>1.27||Math.abs(dz)>1.27)return 0;
  const r=Math.hypot(dx,dz);
  if(r>1.27)return 0;
  const angle=Math.atan2(dz,dx);
  const spine=1+Math.sin(angle*5+phase)*.14+Math.sin(angle*11-r*4+phase)*.065;
  let y=Math.pow(Math.max(0,1-r*spine),1.5)*height;
  const erosion=Math.abs(Math.sin(angle*13+Math.sin(r*9+phase)*.75+phase));
  y=Math.max(0,y-erosion*Math.min(1,r*4)*Math.max(0,1-r)*height*.075);
  if(y===0)return 0;
  y+=(fbm(lx*.048+phase,lz*.048)-.5)*Math.min(14,y*.22);
  y+=(valueNoise(lx*.21,lz*.21+phase)-.5)*Math.min(2.1,y*.035);
  return Math.max(0,y);
}
function mountainElevation(x,z,peaks){
  // Sixth-power blend is a smooth maximum: retain the individual summits
  // while merging their foothills/saddles without depth or material seams.
  let sum=0;
  for(const peak of peaks){
    const h=mountainRelief(x,z,peak),cube=h*h*h;
    sum+=cube*cube;
  }
  const edge=Math.min(THREE.MathUtils.smoothstep(Math.abs(x),MOUNTAIN_INNER,MOUNTAIN_INNER+50),
    1-THREE.MathUtils.smoothstep(Math.abs(x),MOUNTAIN_OUTER-50,MOUNTAIN_OUTER));
  return Math.pow(sum,1/6)*edge-1.6;
}
export function mountainRegionGeometry(index,side){
  const cols=(MOUNTAIN_OUTER-MOUNTAIN_INNER)/MOUNTAIN_STEP,rows=MOUNTAIN_REGION/MOUNTAIN_STEP;
  const x0=side<0?-MOUNTAIN_OUTER:MOUNTAIN_INNER,z0=index*MOUNTAIN_REGION;
  // Three neighboring regions on either side cover every possible summit
  // influence, including the one-cell normal halo at both tile boundaries.
  const peaks=[];
  for(let i=index-3;i<=index+3;i++)peaks.push(...mountainPeaks(i));
  const stride=cols+3,heights=new Float64Array(stride*(rows+3));
  for(let j=-1;j<=rows+1;j++){
    const z=z0+j*MOUNTAIN_STEP;
    const active=peaks.filter(p=>Math.abs(z-p.cz)<=1.27*p.radius);
    for(let i=-1;i<=cols+1;i++)heights[(j+1)*stride+i+1]=mountainElevation(x0+i*MOUNTAIN_STEP,z,active);
  }
  const positions=[],normals=[],colors=[],indices=[];
  const nearStone=new THREE.Color('#647b78'),farStone=new THREE.Color('#87989b');
  const nearSnow=new THREE.Color('#d5dcd2'),farSnow=new THREE.Color('#d9e0dc');
  const nearForest=new THREE.Color('#4a6657'),farForest=new THREE.Color('#738e8b');
  const stone=new THREE.Color(),snow=new THREE.Color(),forest=new THREE.Color(),c=new THREE.Color();
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const x=x0+i*MOUNTAIN_STEP,z=z0+j*MOUNTAIN_STEP,k=(j+1)*stride+i+1,y=heights[k];
    const dx=(heights[k+1]-heights[k-1])/(2*MOUNTAIN_STEP),dz=(heights[k+stride]-heights[k-stride])/(2*MOUNTAIN_STEP);
    const ny=1/Math.hypot(dx,1,dz);
    positions.push(x,y,z);normals.push(-dx*ny,ny,-dz*ny);
    // Color is a continuous function of world position, elevation and slope;
    // it never changes abruptly because another summit becomes dominant.
    const distant=THREE.MathUtils.smoothstep(Math.abs(x-riverCenter(z)),280,540);
    const altitude=(y+1.6)/mix(155,280,distant);
    stone.copy(nearStone).lerp(farStone,distant);snow.copy(nearSnow).lerp(farSnow,distant);forest.copy(nearForest).lerp(farForest,distant);
    const snowline=.53+(fbm(x*.035,z*.035)-.5)*.24;
    const snowCover=clamp((altitude-snowline)*6,0,1)*clamp((ny-.26)*2.5,0,1);
    c.copy(forest).lerp(stone,clamp((altitude-.22)*3.4,0,1)).lerp(snow,snowCover);
    c.multiplyScalar(.85+fbm(x*.13,z*.13)*.27);colors.push(c.r,c.g,c.b);
    if(j<rows&&i<cols){const a=j*(cols+1)+i,b=a+cols+1;indices.push(a,b,a+1,a+1,b,b+1);}
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);return geo;
}

/** Smooth glacial landform, fine mineral voxels and instanced alpine forest assets. */
export class RiverWorld {
  constructor(scene,{quality='high',aerialUniforms=createAerialUniforms(),bedTexture=null}={}){
    this.scene=scene;this.aerialUniforms=aerialUniforms;this.horizonChunks=new Map();this.mountainRegions=new Map();this.quality=quality==='medium'?'balanced':quality;this.chunks=new Map();this.encounterSites=[];this.encounterKey='';this.root=new THREE.Group();this.root.name='Endless alpine river';scene.add(this.root);
    this.boulderGeometries=Array.from({length:BOULDER_VARIANTS},(_,i)=>buildBoulderGeometry(i));this.fern=buildFernGeometry(8175);this.sedge=buildSedgeGeometry(45832);this.forestClock={value:0};
    this.treeAtlas=createTreeAtlas();
    this.treeGeometries=Object.fromEntries(['near','mid','far'].map(detail=>[detail,Array.from({length:TREE_VARIANTS},(_,variant)=>buildTreeGeometry(variant,detail))]));
    this.treeMaterial=attachTreeWind(new THREE.MeshStandardMaterial({map:this.treeAtlas,vertexColors:true,roughness:.94,metalness:0,alphaTest:.22,side:THREE.DoubleSide}),this.forestClock);
    this.treeDepth=attachTreeWind(new THREE.MeshDepthMaterial({map:this.treeAtlas,alphaTest:.22,side:THREE.DoubleSide,depthPacking:THREE.RGBADepthPacking}),this.forestClock);
    this.groundDetails=new GroundDetails(bedTexture);this.groundEcology=new GroundEcology(this.forestClock);this.bankLayouts=new Map();
    this.lithicBump={value:this.quality==='low'?0:1};
    attachLithicDetail(this.groundDetails.mineral,this.groundDetails.texture,this.lithicBump,.40);
    this.rockMaterial=attachLithicDetail(new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.84,metalness:0}),this.groundDetails.texture,this.lithicBump);
    this.groundMaterial=attachGroundDetail(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.97}),this.groundDetails.texture,this.groundDetails.bedTexture,this.groundDetails.litterTexture);
    if(this.quality==='low')this.groundMaterial.bumpMap=null;
    this.wetMaterial=attachLithicDetail(new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.48,metalness:0}),this.groundDetails.texture,this.lithicBump,.22);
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
    for(const material of [this.treeMaterial,this.rockMaterial,this.groundMaterial,this.wetMaterial,this.understoryMaterial,this.mountainMaterial,this.horizonTreeMaterial,...this.groundDetails.materials,...this.groundEcology.materials])
      attachAerialPerspective(material,this.aerialUniforms);
    this.lastZ=0;this.update(0,0);
  }
  makeGround(side,start,palette,coarse=false){
    const steps=coarse?12:this.quality==='low'?24:48;
    const offsets=BANK_OFFSETS;
    const anchors=forestFloorAnchors(Math.round(start/CHUNK),side,shoreline,CHUNK);
    const p=[],c=[],uv=[],bankOffset=[],habitat=[],ids=[],normals=[],tone=new THREE.Color(),rock=new THREE.Color(),earth=new THREE.Color(),moss=new THREE.Color(),nextTone=new THREE.Color();
    for(let j=0;j<=steps;j++){
      const zz=j/steps*CHUNK,z=start+zz;
      // Palette transitions are defined by world distance, not chunk identity.
      // Every shared boundary row evaluates the same blend at every LOD.
      const boundary=Math.round(z/1500)*1500,blend=boundary>0&&Math.abs(z-boundary)<24;
      const a=blend?palettes[(boundary/1500-1)%3]:palettes[Math.floor(Math.max(0,z)/1500)%3];
      const b=blend?palettes[(boundary/1500)%3]:a;
      const t=blend?THREE.MathUtils.smoothstep(z,boundary-24,boundary+24):0;
      rock.set(a.stone).lerp(nextTone.set(b.stone),t);
      earth.set(a.earth).lerp(nextTone.set(b.earth),t);
      moss.set(a.moss).lerp(nextTone.set(b.moss),t);
      for(let i=0;i<offsets.length;i++){
        const d=offsets[i],x=shoreline(z,side)+side*d,height=landHeight(d,z,side);p.push(x,height,zz);uv.push(x*.38,z*.38);bankOffset.push(d);habitat.push(...floorHabitat(anchors,x,z,d));
        // Common analytical normals remove lighting seams at the LOD joins.
        const e=.25,dx=(landHeight(d+e,z,side)-landHeight(Math.max(0,d-e),z,side))/(d<e?d+e:2*e)*side;
        const dz=(landHeight(d,z+e,side)-landHeight(d,z-e,side))/(2*e)-dx*(shoreline(z+e,side)-shoreline(z-e,side))/(2*e);
        const inv=1/Math.hypot(dx,1,dz);normals.push(-dx*inv,inv,-dz*inv);
        const patch=fbm(x*.26+side*20,z*.26);tone.copy(rock).lerp(earth,clamp((d-1.4)/6,0,1));tone.lerp(moss,Math.max(0,patch-.38)*1.3*clamp(d/3,0,1));tone.multiplyScalar(.76+fbm(x*1.5,z*1.5)*.32);c.push(tone.r,tone.g,tone.b);
        if(j<steps&&i<offsets.length-1){const a=j*offsets.length+i,b=a+offsets.length;if(side===1)ids.push(a,b,a+1,a+1,b,b+1);else ids.push(a,a+1,b,a+1,b+1,b);}
      }
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(c,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setAttribute('bankOffset',new THREE.Float32BufferAttribute(bankOffset,1));geo.setAttribute('floorHabitat',new THREE.Float32BufferAttribute(habitat,4));geo.setIndex(ids);geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    const mesh=new THREE.Mesh(geo,this.groundMaterial);mesh.name='Continuous glacial forest floor';mesh.receiveShadow=true;mesh.userData.ownedGeometry=true;mesh.userData.floorAnchors=anchors;return mesh;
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
      for(const side of [-1,1]){
        const mesh=new THREE.Mesh(mountainRegionGeometry(index,side),this.mountainMaterial);
        mesh.name='Continuous alpine ridgeline';group.add(mesh);
      }
      this.mountains.add(group);this.mountainRegions.set(index,group);
    }
  }
  bankLayout(index){if(!this.bankLayouts.has(index))this.bankLayouts.set(index,bankDetailLayout(index));return this.bankLayouts.get(index);}
  buildChunk(index){
    const group=new THREE.Group();group.name=`Riverbank ${index}`;group.position.z=index*CHUNK;
    group.userData.encounterKey=this.chunkEncounterKey(index);
    const start=index*CHUNK,palette=palettes[((Math.floor(Math.max(0,start)/1500)%3)+3)%3],low=this.quality==='low';
    const rocks=Array.from({length:BOULDER_VARIANTS},()=>[]),wet=[],ferns=[],sedges=[],trees=new Map(),banks=[];
    const biome=((Math.floor(Math.max(0,start)/1500)%3)+3)%3;
    const layout=this.bankLayout(index);
    // Neighbouring footprints are independent of clearings and quality.
    // Removing a rock for an authored scene must not sprout new plants.
    const rockFootprints=[index-1,index,index+1].flatMap(k=>this.bankLayout(k).flatMap(b=>b.rocks));
    const blocked=(x,z,side,padding=0,ignoreTrees=false)=>{
      for(const rock of rockFootprints)if(rock.side===side&&Math.hypot(x-rock.x,z-rock.z)<rock.radius*.86+padding)return true;
      if(!ignoreTrees){
        const bank=banks.find(b=>b.side===side);
        if(bank?.anchors.some(tree=>Math.hypot(x-tree.x,z-tree.z)<tree.trunk+padding))return true;
      }
      return false;
    };
    for(const {side,wet:wetLayout,rocks:rockLayout} of layout){
      const ground=this.makeGround(side,start,palette);group.add(ground);banks.push({side,geometry:ground.geometry,anchors:ground.userData.floorAnchors});
      // Wet shingle is a stable subset at low quality and cannot protrude
      // through a boulder or a trunk.
      for(const a of wetLayout){
        if((low&&!a.keepLow)||blocked(a.x,a.z,side,a.size*.22))continue;
        const surface=sampleBankSurface(ground.geometry,BANK_OFFSETS.length,side,a.x,a.zz);
        if(surface)append(wet,a.x,surface.y+.015*a.size,a.zz,a.size*1.3,a.size*.65,a.size,palette.stone,a.rotation,a.variation,a.lean,surface.normal);
      }
      for(const a of rockLayout){
        if((low&&!a.keepLow)||insideEncounterClearing(this.encounterSites,a.x,a.z,side,a.radius))continue;
        const surface=sampleBankSurface(ground.geometry,BANK_OFFSETS.length,side,a.x,a.zz);
        if(surface)append(rocks[a.variant],a.x,surface.y-a.radius*.12,a.zz,a.radius,a.radius,a.radius/Math.sqrt(a.stretch),palette.stone,a.angle,.93);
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
        const patch=fbm(x*.23,z*.23),fern=offset>4.1&&patch>.43&&plants()<.70;
        if(patch<.27)continue;
        const r=fern?.53+plants()*.83:.35+plants()*.74;
        const height=r*(.76+plants()*.38),rotation=plants()*Math.PI*2,variation=.73+plants()*.36,lean=(plants()-.5)*.17;
        const surface=sampleBankSurface(ground.geometry,BANK_OFFSETS.length,side,x,zz);
        if(surface&&surface.normal.y>.62&&!blocked(x,z,side,r*.28)&&!insideEncounterClearing(this.encounterSites,x,z,side))append(fern?ferns:sedges,x,surface.y-.025,zz,r,height,r,fern?palette.moss:palette.tips,rotation,variation,lean,surface.normal.lerp(up,.75).normalize());
      }
    }
    const specs=[[wet,this.groundDetails.pebble,this.wetMaterial,'Wet glacial gravel',false],[ferns,this.fern,this.understoryMaterial,'Fern understory',false],[sedges,this.sedge,this.understoryMaterial,'Riverbank sedges',false]];
    for(let variant=0;variant<rocks.length;variant++)specs.push([rocks[variant],this.boulderGeometries[variant],this.rockMaterial,this.boulderGeometries[variant].name,true]);
    for(const [list,geometry,material,name,shadows]of specs){const mesh=makeInstances(geometry,material,list,name,shadows);if(mesh)group.add(mesh);}
    for(const {detail,variant,shadows,list} of trees.values()){
      const geometry=this.treeGeometries[detail][variant];
      const mesh=makeInstances(geometry,this.treeMaterial,list,geometry.name,shadows);
      if(mesh){mesh.userData.treeBatch=true;mesh.userData.variant=variant;mesh.userData.baseDetail=detail;mesh.customDepthMaterial=this.treeDepth;group.add(mesh);}
    }
    const clearing=(x,z,side,padding)=>insideEncounterClearing(this.encounterSites,x,z,side,padding);
    this.groundDetails.populate(group,index,biome,this.quality,CHUNK,BANK_OFFSETS.length,banks,shoreline,clearing,blocked);
    this.groundEcology.populate(group,index,biome,this.quality,CHUNK,BANK_OFFSETS.length,banks,shoreline,clearing,blocked);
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
        this.groundDetails.updateMesh(object,this.quality,delta);this.groundEcology.updateMesh(object,this.quality,delta);
        object.castShadow=Boolean(object.userData.shadowCandidate)&&delta>=-1&&delta<=2;
        if(!object.userData.treeBatch)return;
        const {baseDetail,variant}=object.userData;
        const detail=baseDetail==='far'||delta>3?'far':baseDetail==='mid'||delta>1?'mid':'near';
        const geometry=this.treeGeometries[detail][variant];
        if(object.geometry!==geometry){object.geometry=geometry;object.name=geometry.name;object.computeBoundingSphere();}
      });
      this.shadowChunk=current;
    }
    for(const index of this.bankLayouts.keys())if(index<current-before-1||index>current+ahead+1)this.bankLayouts.delete(index);
    this.updateHorizon(current,ahead);this.updateMountains(z);
  }
  setQuality(quality){quality=quality==='medium'?'balanced':quality;if(quality===this.quality)return;this.quality=quality;this.lithicBump.value=quality==='low'?0:1;const bump=quality==='low'?null:this.groundDetails.texture;if(this.groundMaterial.bumpMap!==bump){this.groundMaterial.bumpMap=bump;this.groundMaterial.needsUpdate=true;}for(const group of this.chunks.values())this.releaseChunk(group);this.chunks.clear();this.shadowChunk=undefined;this.update(this.lastZ);}
  dispose(){
    this.scene.remove(this.root);for(const group of this.horizonChunks.values())this.releaseHorizonChunk(group);this.horizonChunks.clear();for(const g of this.horizonTrees)g.dispose();this.horizonTreeMaterial.dispose();for(const group of this.chunks.values())this.releaseChunk(group);this.chunks.clear();for(const geometry of this.boulderGeometries)geometry.dispose();this.fern.dispose();this.sedge.dispose();this.groundDetails.dispose();this.groundEcology.dispose();this.bankLayouts.clear();this.treeAtlas.dispose();this.treeDepth.dispose();
    for(const geometries of Object.values(this.treeGeometries))for(const geometry of geometries)geometry.dispose();
    for(const material of[this.rockMaterial,this.groundMaterial,this.wetMaterial,this.understoryMaterial,this.treeMaterial])material.dispose();this.mountains.traverse(object=>object.geometry?.dispose());this.mountainRegions.clear();this.mountainMaterial.dispose();
  }
}
