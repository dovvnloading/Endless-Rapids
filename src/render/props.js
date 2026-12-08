import * as THREE from 'three';
import { attachAerialToObject } from './aerial-perspective.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { random } from '../game/river.js';
import { createHazardSurfaces } from './hazard-surfaces.js';

function rockGeometry(seed) {
  const rng=random(seed), parts=[];
  const cell=.235;
  const inside=(x,y,z)=>x*x/.95+y*y/.62+z*z/1.14 < 1 + Math.sin(x*7+seed)*Math.cos(z*5)*.12;
  const color=new THREE.Color();
  for(let x=-1;x<=1;x+=cell) for(let z=-1.2;z<=1.2;z+=cell) for(let y=-.25;y<.86;y+=cell) {
    if(!inside(x,y,z))continue;
    if(inside(x+cell,y,z)&&inside(x-cell,y,z)&&inside(x,y+cell,z)&&inside(x,y-cell,z)&&inside(x,y,z+cell)&&inside(x,y,z-cell))continue;
    const g=new THREE.BoxGeometry(cell*.985,cell*.985,cell*.985);
    g.translate(x,y,z);
    const l=(y<.15?.21:.31)+rng()*.14;color.setRGB(l*.86,l,l*.94);
    if(y>.4 && rng()>.73)color.setRGB(.20+rng()*.08,.27+rng()*.09,.14+rng()*.04);
    const a=[];for(let i=0;i<g.attributes.position.count;i++)a.push(color.r,color.g,color.b);
    g.setAttribute('color',new THREE.Float32BufferAttribute(a,3));parts.push(g);
  }
  const result=mergeGeometries(parts);parts.forEach(g=>g.dispose());return result;
}

function labelTexture(text) {
  const canvas=document.createElement('canvas');canvas.width=192;canvas.height=96;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#133e34';ctx.fillRect(0,0,192,96);
  ctx.strokeStyle='#d6eea6';ctx.lineWidth=2;ctx.strokeRect(5,5,182,86);
  ctx.fillStyle='#eff4df';ctx.font='700 46px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,96,49);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}

export class RiverProps {
  constructor(scene,aerialUniforms) {
    this.scene=scene;this.aerialUniforms=aerialUniforms;this.items=new Map();
    this.rockGeometries=[rockGeometry(31),rockGeometry(932),rockGeometry(175)];
    this.rockMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.68,metalness:.08});
    this.wood=new THREE.MeshStandardMaterial({color:0x65533a,roughness:.97});
    this.woodEnd=new THREE.MeshStandardMaterial({color:0xb59b69,roughness:.92});
    this.green=new THREE.MeshStandardMaterial({color:0xc7f168,roughness:.4,emissive:0x7a981c,emissiveIntensity:.12});
    this.white=new THREE.MeshStandardMaterial({color:0xe9ead9,roughness:.5});
    this.rope=new THREE.MeshStandardMaterial({color:0x9f9a7f,roughness:1});
    this.logGeometry=new THREE.CylinderGeometry(.32,.42,1,12,1);
    this.poleGeometry=new THREE.CylinderGeometry(.065,.065,.55,8);
    this.floatGeometry=new THREE.SphereGeometry(.23,12,8);
    this.energyGeometry=new THREE.OctahedronGeometry(.42,0);
    this.hydraulics=createHazardSurfaces(aerialUniforms);
    this.hazardAccent=new THREE.MeshStandardMaterial({color:0xd99c51,roughness:.72});
    const greenParts=[],whiteParts=[];
    for(const side of [-1,1]) {
      for(let j=0;j<7;j++) {
        const piece=this.poleGeometry.clone().translate(side*3.1,.65+j*.55,0);
        (j%2?whiteParts:greenParts).push(piece);
      }
      greenParts.push(this.floatGeometry.clone().scale(1.8,.8,1.8).translate(side*3.1,.25,0));
    }
    this.gateGreenGeometry=mergeGeometries(greenParts);this.gateWhiteGeometry=mergeGeometries(whiteParts);
    [...greenParts,...whiteParts].forEach(g=>g.dispose());
    const catenary=new THREE.CatmullRomCurve3([new THREE.Vector3(-3.1,4.25,0),new THREE.Vector3(0,4.0,0),new THREE.Vector3(3.1,4.25,0)]);
    this.gateRopeGeometry=new THREE.TubeGeometry(catenary,16,.018,4,false);
  }
  setNight(night) {
    // Gates and pickups remain recognizable from the normal scouting range.
    this.green.emissiveIntensity=night?.72:.12;
    this.white.emissive.setHex(night?0xabc9d6:0x000000);
    this.white.emissiveIntensity=night?.26:1;
  }
  create(object) {
    const group=new THREE.Group();group.name=`${object.type} ${object.id}`;const extras=[];
    if(object.type==='rock') {
      const mesh=new THREE.Mesh(this.rockGeometries[(object.variant||0)%3],this.rockMaterial);
      mesh.scale.setScalar(object.radius||1);mesh.rotation.y=object.rotation||0;mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
    } else if(object.type==='log'||object.type==='strainer'||object.type==='sweeper') {
      const log=new THREE.Group();const length=object.length||3;
      const wood=new THREE.Mesh(this.logGeometry,[this.wood,this.woodEnd,this.woodEnd]);
      wood.scale.set(object.radius/.37,length,object.radius/.37);wood.rotation.z=Math.PI/2;wood.castShadow=true;log.add(wood);
      const branchCount=object.type==='strainer'?8:object.type==='sweeper'?5:3;
      for(let i=0;i<branchCount;i++) {
        const t=i/(branchCount-1),side=i%2?1:-1;
        const branch=new THREE.Mesh(this.logGeometry,this.wood);
        branch.scale.set(.24,object.type==='strainer'?1.2:.75,.24);
        branch.position.set((t-.5)*length*.83,.20,side*.16);branch.rotation.set(side*.72,0,(t-.5)*1.6);
        branch.castShadow=true;log.add(branch);
      }
      if(object.type==='strainer') {
        // Root fans and a dense tangle identify a trapped tree, distinct from
        // loose driftwood, without extending its collision silhouette.
        for(let i=0;i<7;i++) {
          const root=new THREE.Mesh(this.logGeometry,this.woodEnd);
          root.scale.set(.20,1.05,.20);root.position.set(-length*.40,.35,0);
          root.rotation.set(Math.sin(i*2.4)*.70,0,(i-3)*.40);log.add(root);
        }
      } else if(object.type==='sweeper') {
        const scar=new THREE.Mesh(this.logGeometry,this.hazardAccent);
        scar.scale.set(object.radius/.37+.015,.22,object.radius/.37+.015);scar.rotation.z=Math.PI/2;scar.position.x=length*.3;log.add(scar);
      }
      log.rotation.y=-(object.rotation||0);group.add(log);group.userData.trunk=log;group.position.y=.08;
    } else if(object.type==='whirlpool'||object.type==='wave') {
      const wave=object.type==='wave';
      const mesh=new THREE.Mesh(this.hydraulics.geometry,this.hydraulics.materials[wave?1:0]);
      mesh.scale.set(wave?(object.length||object.width||4)*.5:object.radius,1,wave?Math.max(.85,object.radius*1.65):object.radius);
      mesh.rotation.y=-(object.rotation||0);mesh.renderOrder=2;group.add(mesh);
    } else if(object.type==='gate') {
      const width=object.width||6.2;
      for(const [geometry,material] of [[this.gateGreenGeometry,this.green],[this.gateWhiteGeometry,this.white],[this.gateRopeGeometry,this.rope]]) {
        const mesh=new THREE.Mesh(geometry,material);mesh.scale.x=width/6.2;mesh.castShadow=true;group.add(mesh);
      }
      const texture=labelTexture(String(Math.max(1,Math.round(object.z/110))).padStart(2,'0'));
      const material=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide});const geo=new THREE.PlaneGeometry(1.0,.5);
      const label=new THREE.Mesh(geo,material);label.position.y=3.65;label.rotation.y=Math.PI;group.add(label);extras.push(texture,material,geo);
    } else if(object.type==='energy') {
      const pickup=new THREE.Mesh(this.energyGeometry,this.green);pickup.position.y=.9;group.add(pickup);
      const ringGeo=new THREE.TorusGeometry(.65,.035,6,36);extras.push(ringGeo);const ring=new THREE.Mesh(ringGeo,this.green);ring.position.y=.9;group.add(ring);
    }
    attachAerialToObject(group,this.aerialUniforms);
    group.position.x=object.x;group.position.z=object.z;this.scene.add(group);this.items.set(object.id,{group,extras,object});return group;
  }
  update(objects,time) {
    this.hydraulics.update(time);
    const active=new Set();
    for(const object of objects) {
      active.add(object.id);const group=this.items.get(object.id)?.group||this.create(object);
      group.position.x=object.x;group.position.z=object.z;
      if(object.type==='energy') {group.rotation.y=time*1.6;group.position.y=Math.sin(time*2+object.z)*.12;group.visible=!object.collected;}
      if(object.type==='gate') {group.rotation.z=Math.sin(time*1.5+object.z)*.009;group.position.y=Math.sin(time*2+object.z)*.04;}
      if(object.type==='log'||object.type==='strainer'||object.type==='sweeper') {
        group.rotation.z=Math.sin(time*1.5+object.z)*.025;
        group.userData.trunk.rotation.y=-(object.rotation||0);
      }
    }
    for(const [id,item] of this.items)if(!active.has(id)){this.scene.remove(item.group);item.extras.forEach(a=>a.dispose());this.items.delete(id);}
  }
  reset() {
    for(const item of this.items.values()){this.scene.remove(item.group);item.extras.forEach(a=>a.dispose());}this.items.clear();
  }
  dispose() {
    this.reset();
    this.hydraulics.dispose();this.hazardAccent.dispose();
    [...this.rockGeometries,this.rockMaterial,this.wood,this.woodEnd,this.green,this.white,this.rope,this.logGeometry,this.poleGeometry,this.floatGeometry,this.energyGeometry,this.gateGreenGeometry,this.gateWhiteGeometry,this.gateRopeGeometry].forEach(x=>x.dispose());
  }
}
