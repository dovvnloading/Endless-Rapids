import * as THREE from 'three';
import { attachAerialToObject } from './aerial-perspective.js';
import { landHeight, shoreline } from './world.js';
import { RiverLifeAssets, RIVER_LIFE_KINDS } from './river-life-models.js';

export { RIVER_LIFE_KINDS } from './river-life-models.js';
const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => { const t=clamp(value);return t*t*(3-2*t); };
const qualityName = quality => quality==='low'?'low':quality==='balanced'||quality==='medium'?'balanced':'high';
const ACTORS = Object.freeze({angler:1,camp:0,deer:2,otters:2,heron:1,ranger:1,cabin:0,cairn:0,tracks:0,bigfoot:1});
const MAX_SITES = 12;

/** Bounded visual layer. Encounter timing and discovery remain in the pure director. */
export class RiverLife {
  constructor(scene,{quality='high',aerialUniforms}={}) {
    this.scene=scene;this.aerialUniforms=aerialUniforms;this.quality=qualityName(quality);this.items=new Map();this.assets=new RiverLifeAssets();this.revision=0;this.time=0;this.disposed=false;
    this.root=new THREE.Group();this.root.name='Living riverbanks';scene.add(this.root);
    this.bobber=new THREE.Group();const p=this.assets.builder(this.bobber,'Fishing float');p.sphere('cream',0,0,0,.065,.08,.065);p.sphere('red',0,.065,0,.043,.065,.043);p.rod('dark',[0,.08,0],[0,.2,0],.009);p.finish(false);
  }
  setNight(night) {
    this.assets.window.emissiveIntensity=night?1.35:0;
    this.assets.ember.emissiveIntensity=night?2.0:1.1;
  }
  setQuality(quality) {
    this.quality=qualityName(quality);
    for(const item of this.items.values()){item.shadowEnabled=null;this.applyQuality(item);}
  }
  applyQuality(item) {
    for(const mesh of item.meshes)if(mesh.userData.optional)mesh.visible=this.quality!=='low';
    if(item.site.kind==='camp')for(let i=0;i<4;i++)item.parts[`camp-smoke-${i}`].visible=this.quality==='high'||this.quality==='balanced'&&i<2;
  }
  groundHeight(item,x,z) {
    const worldZ=item.site.z+item.site.side*x,worldX=item.site.x-item.site.side*z;
    return landHeight((worldX-shoreline(worldZ,item.site.side))*item.site.side,worldZ,item.site.side);
  }
  ground(item,node,x=node.position.x,z=node.position.z,lift=node.userData.ground?.lift||0) {
    node.position.set(x,this.groundHeight(item,x,z)-item.baseY+lift,z);
  }
  create(site) {
    const template=this.assets.get(site.kind);if(!template)return null;
    const group=template.clone(true),parts=Object.create(null),meshes=[],grounded=[],owned=[];
    const offset=Number.isFinite(site.offset)?site.offset:(site.x-shoreline(site.z,site.side))*site.side;
    const item={group,parts,meshes,grounded,owned,site,baseY:landHeight(offset,site.z,site.side),offset,revision:this.revision,shadowEnabled:null};
    group.position.set(site.x,item.baseY,site.z);group.rotation.y=-site.side*Math.PI/2;
    group.traverse(node=>{if(node.name)parts[node.name]=node;if(node.isMesh)meshes.push(node);if(node.userData.ground)grounded.push(node);});
    for(const node of grounded){const g=node.userData.ground;this.ground(item,node,g.x,g.z,g.lift);if(site.kind==='tracks'&&node.name.startsWith('tracks-foot')){const d=.25;node.rotation.z=Math.atan((this.groundHeight(item,g.x+d,g.z)-this.groundHeight(item,g.x-d,g.z))/(2*d));node.rotation.x=-Math.atan((this.groundHeight(item,g.x,g.z+d)-this.groundHeight(item,g.x,g.z-d))/(2*d));}}
    if(site.kind==='angler'){
      const float=this.bobber.clone(true);float.name='angler-float';group.add(float);parts['angler-float']=float;float.traverse(node=>{if(node.isMesh)meshes.push(node);});
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(12*3),3).setUsage(THREE.DynamicDrawUsage));
      const line=new THREE.Line(geometry,this.assets.line);line.name='Fly line';line.frustumCulled=false;group.add(line);owned.push(geometry);item.line=geometry.attributes.position;
    }
    attachAerialToObject(group,this.aerialUniforms);
    this.applyQuality(item);this.root.add(group);this.items.set(site.id,item);return item;
  }
  remove(id,item){this.root.remove(item.group);for(const resource of item.owned)resource.dispose();this.items.delete(id);}
  update(sites,time,state={}) {
    if(this.disposed||!Array.isArray(sites))return;
    if(Number.isFinite(time))this.time=time;
    const playerZ=Number.isFinite(state.z)?state.z:0,range=this.quality==='high'?275:this.quality==='balanced'?240:205;
    this.revision++;
    let count=0;
    for(const site of sites){
      if(!site||!RIVER_LIFE_KINDS.includes(site.kind)||!Number.isFinite(site.x)||!Number.isFinite(site.z)||![-1,1].includes(site.side)||typeof site.id!=='string'||count>=MAX_SITES)continue;
      count++;
      let item=this.items.get(site.id);
      if(item&&(item.site.kind!==site.kind||item.site.x!==site.x||item.site.z!==site.z||item.site.side!==site.side)){this.remove(site.id,item);item=null;}
      item??=this.create(site);if(!item)continue;
      item.site=site;item.revision=this.revision;const distance=site.z-playerZ;
      item.group.visible=distance>-65&&distance<range;
      const shadow=this.quality!=='low'&&Math.abs(distance)<(this.quality==='high'?90:60);
      if(shadow!==item.shadowEnabled){for(const mesh of item.meshes)mesh.castShadow=shadow&&Boolean(mesh.userData.shadowCandidate);item.shadowEnabled=shadow;}
      if(item.group.visible)this.animate(item,this.time+(Number.isFinite(site.phase)?site.phase:(site.seed>>>0)%1000*.037),state);
    }
    for(const [id,item] of this.items)if(item.revision!==this.revision)this.remove(id,item);
  }
  animate(item,t,state) {
    const p=item.parts,site=item.site,r=clamp(Number.isFinite(site.reaction)?site.reaction:0);
    if(site.kind==='angler'||site.kind==='ranger'){
      const name=site.kind,wave=ease((r-.16)/.18)*(1-ease((r-.8)/.2));
      const left=p[`${name}-arm--1`],right=p[`${name}-arm-1`],head=p[`${name}-head`];
      left.rotation.z=-.08-wave*(2.15+Math.sin(t*5.1)*.19);left.rotation.x=-.1;
      right.rotation.x=name==='angler'?-.85+.035*Math.sin(t*.8):-.08;right.rotation.z=.08;
      const localX=site.side*((Number.isFinite(state.z)?state.z:site.z-30)-site.z),localZ=-site.side*((Number.isFinite(state.x)?state.x:site.x-site.side*20)-site.x);
      head.rotation.y=Math.max(-.7,Math.min(.7,Math.atan2(localX,localZ)*.48));
      if(name==='angler'){
        const rod=p['angler-rod'],human=p['angler-person'],float=p['angler-float'];rod.rotation.x=Math.sin(t*.65)*.045;
        float.position.set(.35+Math.sin(t*.7)*.05,.055-item.baseY+Math.sin(t*2.3)*.026,item.offset+.55+Math.cos(t*.6)*.045);
        const angle=rod.rotation.x,tipY=human.position.y+1.19+1.48*Math.cos(angle)-2.22*Math.sin(angle),tipZ=.33+1.48*Math.sin(angle)+2.22*Math.cos(angle),line=item.line;
        for(let i=0;i<line.count;i++){const u=i/(line.count-1);line.setXYZ(i,.42+(float.position.x-.42)*u,tipY+(float.position.y+.1-tipY)*u-Math.sin(u*Math.PI)*.25,tipZ+(float.position.z-tipZ)*u);}line.needsUpdate=true;
      }
    }else if(site.kind==='camp'){
      p['camp-embers'].scale.y=.9+Math.sin(t*5.7)*.1+Math.sin(t*9.1)*.06;
      for(let i=0;i<4;i++){const smoke=p[`camp-smoke-${i}`],u=((t*.14+i*.25)%1+1)%1;smoke.position.set(Math.sin(t*.3+i)*.09+u*.42,.55+u*2.3,-u*.3);smoke.scale.setScalar(Math.max(.001,Math.sin(u*Math.PI)*(.12+u*.32)));}
    }else if(site.kind==='deer'){
      const retreat=ease((r-.67)/.33);
      for(const [name,index] of [['deer-doe',0],['deer-fawn',1]]){
        const animal=p[name],g=animal.userData.ground,phase=t*7.5+index*1.7;
        this.ground(item,animal,g.x+retreat*(index?1.2:-.7),g.z-retreat*(index?3.2:3.8),g.lift+Math.abs(Math.sin(phase))*.16*retreat);
        animal.rotation.y=retreat*Math.PI*.8+index*.2;
        p[`${name}-head`].rotation.x=-.3*(1-r)+Math.sin(t*.8+index)*.08;p[`${name}-head`].rotation.y=Math.sin(t*.6+index)*.18*(1-retreat);
        for(const side of [-1,1])for(const end of [-1,1])p[`${name}-leg-${side}-${end}`].rotation.x=Math.sin(phase+side*end)*.6*retreat;
      }
    }else if(site.kind==='otters'){
      const swim=ease((r-.55)/.45);
      for(const [name,i] of [['otter-one',0],['otter-two',1]]){
        const animal=p[name],g=animal.userData.ground,x=g.x+Math.sin(t*.9+i*2)*.13*swim,z=g.z+swim*(item.offset+.35);
        this.ground(item,animal,x,z,g.lift);animal.position.y=animal.position.y*(1-swim)+(.02-item.baseY+Math.sin(t*2.4+i)*.025)*swim;animal.rotation.y=Math.sin(t*.7+i)*.15;animal.rotation.x=Math.sin(t*1.7+i)*.06;
        const ring=p[`otter-ripple-${i}`],cycle=((t*.42+i*.5)%1+1)%1;ring.position.set(x,.045-item.baseY,z);ring.scale.set(.3+cycle*.8,.22+cycle*.56,1);ring.visible=(this.quality!=='low'||i===0)&&swim>.2;
      }
    }else if(site.kind==='heron'){
      const fly=ease((r-.6)/.4),bird=p['heron-bird'],g=bird.userData.ground;
      this.ground(item,bird,g.x+fly*5,g.z+fly*2.2,g.lift+fly*5.5);bird.rotation.x=-fly*.15;bird.rotation.y=fly*.4;p['heron-head'].rotation.x=-fly*.35+Math.sin(t*.5)*.035;
      for(const side of [-1,1])p[`heron-wing-${side}`].rotation.z=side*((-1.1)*(1-fly)+Math.sin(t*7.8)*.75*fly);
    }else if(site.kind==='bigfoot'){
      const retreat=ease((r-.55)/.45),actor=p['bigfoot-actor'],g=actor.userData.ground;
      this.ground(item,actor,g.x+retreat*.65,g.z-retreat*5.2,g.lift+Math.abs(Math.sin(t*5.1))*.045*retreat);actor.rotation.y=retreat*Math.PI*.88;actor.rotation.z=Math.sin(t*.9)*.014*(1-retreat);
      p['bigfoot-head'].rotation.y=Math.sin(t*.62)*.12-retreat*.4;p['bigfoot-head'].rotation.x=-.045;
      for(const side of [-1,1]){p[`bigfoot-arm-${side}`].rotation.x=Math.sin(t*5.1+side*Math.PI/2)*.43*retreat;p[`bigfoot-arm-${side}`].rotation.z=side*(.05+Math.sin(t*.8)*.014);p[`bigfoot-leg-${side}`].rotation.x=-Math.sin(t*5.1+side*Math.PI/2)*.35*retreat;}
    }
  }
  getStats(){
    let visibleSites=0,meshes=0,triangles=0,animatedActors=0;
    for(const item of this.items.values())if(item.group.visible){visibleSites++;animatedActors+=ACTORS[item.site.kind]||0;for(const mesh of item.meshes)if(mesh.visible){meshes++;triangles+=(mesh.geometry.index?.count||mesh.geometry.attributes.position.count)/3;}}
    return {sites:this.items.size,visibleSites,meshes,triangles,animatedActors,quality:this.quality};
  }
  reset(){for(const [id,item] of this.items)this.remove(id,item);}
  dispose(){if(this.disposed)return;this.reset();this.scene.remove(this.root);this.assets.dispose();this.disposed=true;}
}
