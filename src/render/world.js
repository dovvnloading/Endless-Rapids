import * as THREE from 'three';
import { riverCenter, riverWidth, random } from '../game/river.js';

const CHUNK = 36;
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
function landHeight(offset,z,side){
  const d=Math.max(0,offset-.7),ridge=.68+.32*Math.sin(z*.024+side*2.4);
  const slope=Math.min(d,18)*.20+Math.max(0,d-18)*.095;
  return -.18+slope+Math.pow(Math.max(0,d-8),.79)*ridge*.23+noise(offset*side*.85+side*20,z*.7)*Math.min(1.6,d*.22)+Math.sin(z*.046+offset*.15+side)*Math.min(.55,d*.06);
}
function shoreline(z,side){return riverCenter(z)+side*(riverWidth(z)+.2+Math.sin(z*.19+side)*.19);}
function append(list,x,y,z,sx,sy,sz,hex,rotation=0,variation=1,lean=0){list.push({x,y,z,sx,sy,sz,hex,rotation,variation,lean});}
function makeInstances(geometry,material,list,name,shadows=true){
  if(!list.length)return null;const mesh=new THREE.InstancedMesh(geometry,material,list.length);mesh.name=name;
  for(let i=0;i<list.length;i++){const a=list[i];position.set(a.x,a.y,a.z);scale.set(a.sx,a.sy,a.sz);quat.setFromEuler(new THREE.Euler(a.lean,a.rotation,0));matrix.compose(position,quat,scale);mesh.setMatrixAt(i,matrix);color.set(a.hex).multiplyScalar(a.variation);mesh.setColorAt(i,color);}
  mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.castShadow=shadows;mesh.receiveShadow=true;mesh.computeBoundingSphere();return mesh;
}

/** Opaque needle clumps have an early-depth path in both view and reflection. */
function foliageGeometry(){
  const geo=new THREE.OctahedronGeometry(.5,0),points=geo.attributes.position,normals=geo.attributes.normal;
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i),n=new THREE.Vector3(x,y,z).normalize();
    normals.setXYZ(i,n.x,n.y,n.z);
  }
  normals.needsUpdate=true;return geo;
}
function distantFirGeometry(){
  const p=[],ids=[],sides=9,layers=11;
  for(let y=0;y<=layers;y++){
    const h=y/layers,base=Math.pow(1-h,.87)*.5;
    for(let j=0;j<sides;j++){
      const angle=j/sides*Math.PI*2,branch=.78+.22*hash(j+3,y+8),radius=base*branch;
      p.push(Math.sin(angle)*radius,h,Math.cos(angle)*radius);
      if(y<layers){const a=y*sides+j,b=y*sides+(j+1)%sides;ids.push(a,a+sides,b,b,a+sides,b+sides);}
    }
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setIndex(ids);geo.computeVertexNormals();return geo;
}
function mineralTexture(){
  const size=128,data=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const v=200+hash(x,y)*36+valueNoise(x*.17,y*.17)*19,i=(y*size+x)*4;data[i]=data[i+1]=data[i+2]=v;data[i+3]=255;}
  const texture=new THREE.DataTexture(data,size,size);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;return texture;
}

function makeMountain(cx,cz,radius,height,seed,distance,texture){
  const rng=random(seed),n=distance?88:112,positions=[],uvs=[],indices=[],phase=rng()*10,peakOffset=(rng()-.5)*radius*.32;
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
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));const material=new THREE.MeshStandardMaterial({vertexColors:true,map:texture,roughness:1,metalness:0,fog:false});const mesh=new THREE.Mesh(geo,material);mesh.name='Eroded alpine massif';return mesh;
}

/** Smooth glacial landform, fine mineral voxels and fully opaque conifer foliage. */
export class RiverWorld {
  constructor(scene,{quality='high'}={}){
    this.scene=scene;this.quality=quality==='medium'?'balanced':quality;this.chunks=new Map();this.root=new THREE.Group();this.root.name='Endless alpine river';scene.add(this.root);
    this.box=new THREE.BoxGeometry(1,1,1);this.needles=foliageGeometry();this.distantFir=distantFirGeometry();this.minerals=mineralTexture();
    this.rockMaterial=new THREE.MeshStandardMaterial({color:0xffffff,map:this.minerals,roughness:.84,metalness:.015});
    this.groundMaterial=new THREE.MeshStandardMaterial({vertexColors:true,map:this.minerals,roughness:.97});
    this.wetMaterial=new THREE.MeshStandardMaterial({color:0xffffff,map:this.minerals,roughness:.3,metalness:.045});
    this.leafMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1});
    this.needleMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1});
    this.barkMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1});
    this.mountains=new THREE.Group();this.mountains.name='Atmospheric mountain range';this.root.add(this.mountains);
    const peaks=[[-275,430,205,160,511,true],[-95,510,218,198,523,true],[135,490,190,166,543,true],[325,450,220,180,572,true],[-225,325,150,125,91,false],[245,340,160,143,104,false],[35,480,135,157,183,false]];
    peaks.forEach(p=>this.mountains.add(makeMountain(...p,this.minerals)));this.lastZ=0;this.update(0,0);
  }
  makeGround(side,start,palette){
    const low=this.quality==='low',steps=low?24:48;
    const offsets=low?[0,.7,1.5,2.5,4,6,8,11,15,20,26,34,44,57,73,94,120]:[0,.35,.7,1.1,1.6,2.2,3,4,5.2,6.6,8.2,10,12.2,15,18.5,23,28.5,35,43,52,63,76,92,111,132];
    const p=[],c=[],uv=[],ids=[],tone=new THREE.Color(),rock=new THREE.Color(palette.stone),earth=new THREE.Color(palette.earth),moss=new THREE.Color(palette.moss);
    for(let j=0;j<=steps;j++){
      const zz=j/steps*CHUNK,z=start+zz;
      for(let i=0;i<offsets.length;i++){
        const d=offsets[i],x=shoreline(z,side)+side*d,height=landHeight(d,z,side);p.push(x,height,zz);uv.push(x*.38,z*.38);
        const patch=fbm(x*.26+side*20,z*.26);tone.copy(rock).lerp(earth,clamp((d-1.4)/6,0,1));tone.lerp(moss,Math.max(0,patch-.38)*1.3*clamp(d/3,0,1));tone.multiplyScalar(.76+fbm(x*1.5,z*1.5)*.32);c.push(tone.r,tone.g,tone.b);
        if(j<steps&&i<offsets.length-1){const a=j*offsets.length+i,b=a+offsets.length;if(side===1)ids.push(a,b,a+1,a+1,b,b+1);else ids.push(a,a+1,b,a+1,b+1,b);}
      }
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(c,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(ids);geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,this.groundMaterial);mesh.name='Continuous glacial forest floor';mesh.receiveShadow=true;mesh.userData.ownedGeometry=true;return mesh;
  }
  buildChunk(index){
    const group=new THREE.Group();group.name=`Riverbank ${index}`;group.position.z=index*CHUNK;
    const start=index*CHUNK,rng=random((index+50000)*62851),palette=palettes[((Math.floor(Math.max(0,start)/1500)%3)+3)%3],low=this.quality==='low';
    const rocks=[],wet=[],foliage=[],bark=[],accents=[],outerForest=[];
    for(const side of [-1,1]){
      group.add(this.makeGround(side,start,palette));
      // Irregular gravel and wet, fine fragments break the waterline naturally.
      for(let p=0;p<(low?65:150);p++){
        const zz=rng()*CHUNK,z=start+zz,d=.4+Math.pow(rng(),1.8)*4.5,x=shoreline(z,side)+side*d,size=.07+Math.pow(rng(),3)*.34;
        append(wet,x,landHeight(d,z,side)+size*.26,zz,size*1.3,size*.65,size,palette.stone,rng()*Math.PI,.58+rng()*.35,(rng()-.5)*.5);
      }
      // Sub-20 cm cells follow each boulder's own rotation and mineral strata.
      for(let b=0;b<(low?3:4);b++){
        const zz=rng()*CHUNK,worldZ=start+zz,radius=.9+rng()*1.5,offset=.9+rng()*7,x=shoreline(worldZ,side)+side*offset,base=landHeight(offset,worldZ,side)-.1;
        const cell=low?.36:.19,stretch=.8+rng()*.5,angle=rng()*Math.PI,cs=Math.cos(angle),sn=Math.sin(angle);
        for(let rx=-radius;rx<=radius;rx+=cell)for(let rz=-radius;rz<=radius;rz+=cell){
          const dist=(rx*rx+rz*rz*stretch)/(radius*radius);if(dist>.94+noise(rx*3+b,rz*3)*.12)continue;
          const h=Math.max(cell,Math.sqrt(Math.max(0,1-dist))*radius*.78+noise(rx*3,rz*3+b)*.19),q=Math.ceil(h/cell)*cell,px=x+rx*cs+rz*sn,pz=zz-rx*sn+rz*cs;
          append(rocks,px,base+q*.5,pz,cell*.995,q,cell*.995,palette.stone,angle,.74+rng()*.25);
          if(dist<.72&&rng()<.32)append(accents,px,base+q+.022,pz,cell,.045+rng()*.06,cell,palette.moss,angle,.74+rng()*.36);
        }
      }
      // Compact opaque clumps make irregular boughs without alpha overdraw.
      const treeCount=low?5:8;
      for(let t=0;t<treeCount;t++){
        const zz=(t+rng()*.85)/treeCount*CHUNK,z=start+zz,offset=6+rng()*25,x=shoreline(z,side)+side*offset,y=landHeight(offset,z,side),height=7+rng()*11,radius=height*(.15+rng()*.04);
        const trunk=height*.014;append(bark,x,y+height*.44,zz,trunk,height*.88,trunk,'#605343',.1,.75+rng()*.2);
        const tiers=low?8:12,phase=rng()*Math.PI*2;
        for(let tier=0;tier<tiers;tier++){
          const f=tier/(tiers-1),ty=y+height*(.12+f*.82)+(rng()-.5)*.3,spread=radius*Math.pow(1-f,.79),branches=tier===tiers-1?1:tier>tiers-3?4:6;
          for(let branch=0;branch<branches;branch++){
            const a=branch/branches*Math.PI*2+phase+tier*.78+(rng()-.5)*.33,reach=spread*(.72+rng()*.37),dx=Math.sin(a),dz=Math.cos(a);
            if(tier<tiers-3&&branch%2===0)append(bark,x+dx*reach*.42,ty-reach*.03,zz+dz*reach*.42,.035+height*.001,.035,reach*.86,'#544c3e',a,.8,-.06);
            const sprays=low?1:2;
            for(let shoot=0;shoot<sprays;shoot++){
              const u=.22+shoot/Math.max(1,sprays-1)*.72,r=reach*u,tuft=(.46+(1-u)*.58)*(height/12)+.16,leafY=ty-reach*.14+u*u*reach*.16+(rng()-.5)*height*.035;
              append(foliage,x+dx*r,leafY,zz+dz*r,tuft,tuft*.8,Math.max(.48,reach/sprays*1.36),shoot===sprays-1&&rng()>.5?palette.tips:palette.foliage,a+(rng()-.5)*.5,.72+rng()*.42,(rng()-.5)*.52);
            }
          }
          append(foliage,x+(rng()-.5)*.14,ty,zz,Math.max(.35,spread*.65),Math.max(.4,spread*.6),Math.max(.45,spread*.65),palette.foliage,phase+tier*.6,.85,.6);
        }
        append(foliage,x,y+height*.96,zz,.24,height*.12,.24,palette.tips,phase,.9,0);
      }
      // Dense, inexpensive outer woodland hides the exposed bank continuation.
      for(let t=0;t<(low?9:15);t++){
        const zz=rng()*CHUNK,z=start+zz,offset=25+rng()*57,x=shoreline(z,side)+side*offset,y=landHeight(offset,z,side);
        const height=6+rng()*12,radius=height*(.15+rng()*.055);
        append(outerForest,x,y+.5,zz,radius*2,height,radius*2,palette.foliage,rng()*Math.PI,.67+rng()*.28);
      }
      for(let p=0;p<(low?16:35);p++){
        const zz=rng()*CHUNK,z=start+zz,offset=3.2+rng()*13,x=shoreline(z,side)+side*offset,y=landHeight(offset,z,side)+.03,r=.28+rng()*.48;
        for(let leaf=0;leaf<7;leaf++){const angle=leaf*.897+rng()*.3;append(foliage,x+Math.sin(angle)*r*.3,y+r*.25,zz+Math.cos(angle)*r*.3,r*.5,r*.45,r*1.5,palette.tips,angle,.85+rng()*.3,-.35);}
        if(!low&&rng()<.18)append(accents,x,y+r*.7,zz,.055,.045,.055,'#d9d2b1',0,1.1);
      }
    }
    const specs=[[rocks,this.box,this.rockMaterial,'Fine mineral voxels',true],[wet,this.box,this.wetMaterial,'Wet glacial gravel',false],[bark,this.box,this.barkMaterial,'Fir trunks and branches',true],[foliage,this.needles,this.needleMaterial,'Opaque fir needle clumps',!low],[outerForest,this.distantFir,this.needleMaterial,'Distant forest canopy',false],[accents,this.box,this.leafMaterial,'Moss crowns and wildflowers',false]];
    for(const [list,geometry,material,name,shadows]of specs){const mesh=makeInstances(geometry,material,list,name,shadows);if(mesh)group.add(mesh);}
    this.root.add(group);this.chunks.set(index,group);
  }
  releaseChunk(group){this.root.remove(group);group.traverse(object=>{if(object.isInstancedMesh)object.dispose();else if(object.userData.ownedGeometry)object.geometry.dispose();});}
  update(z){
    this.lastZ=z;const current=Math.floor(z/CHUNK),before=2,ahead=this.quality==='low'?7:this.quality==='balanced'?9:11;
    for(const[index,group]of this.chunks)if(index<current-before||index>current+ahead){this.releaseChunk(group);this.chunks.delete(index);}
    for(let index=current-before;index<=current+ahead;index++)if(!this.chunks.has(index))this.buildChunk(index);
    this.mountains.position.set(riverCenter(z)*.3,-2,z);
  }
  setQuality(quality){quality=quality==='medium'?'balanced':quality;if(quality===this.quality)return;this.quality=quality;for(const group of this.chunks.values())this.releaseChunk(group);this.chunks.clear();this.update(this.lastZ);}
  dispose(){
    this.scene.remove(this.root);for(const group of this.chunks.values())this.releaseChunk(group);this.chunks.clear();this.box.dispose();this.needles.dispose();this.distantFir.dispose();this.minerals.dispose();
    for(const material of[this.rockMaterial,this.groundMaterial,this.wetMaterial,this.leafMaterial,this.needleMaterial,this.barkMaterial])material.dispose();this.mountains.traverse(object=>{object.geometry?.dispose();object.material?.dispose();});
  }
}
