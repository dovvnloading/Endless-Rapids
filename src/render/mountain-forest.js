import * as THREE from 'three';
import { random } from '../game/river.js';
import { MASSIF_X_STEP, MASSIF_Z_STEP, MASSIF_INNER, MASSIF_OUTER, MOUNTAIN_REGION } from './mountain-landforms.js';

// Opaque evergreen silhouettes rather than expensive full trees or cards.
// Six-sided, three-tier crowns provide recognizable scale in the distance.
export const ALPINE_GROVE_CAP=72;
export function buildAlpineGroveGeometry(){
  const profile=[[0,0],[.035,0],[.035,.20],[.20,.20],[.08,.40],[.16,.40],[.055,.60],[.12,.60],[0,1]];
  const geometry=new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),6);
  geometry.name='Distant alpine fir silhouette';
  const p=geometry.attributes.position,c=[];
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),shade=.71+.27*y+.065*Math.sin(Math.atan2(p.getZ(i),p.getX(i))*3);
    c.push(shade,shade*.99,shade*.94);
  }
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(c,3));
  geometry.computeBoundingSphere();return geometry;
}
export function sampleMassif(geometry,x,z){
  const p=geometry.attributes.position,n=geometry.attributes.normal,m=geometry.attributes.massifSurface;
  const x0=p.getX(0),z0=p.getZ(0),cols=(MASSIF_OUTER-MASSIF_INNER)/MASSIF_X_STEP+1,rows=p.count/cols;
  const u=(x-x0)/MASSIF_X_STEP,v=(z-z0)/MASSIF_Z_STEP;
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
  if(i<0||i>=cols-1||j<0||j>=rows-1)return null;
  const k=j*cols+i,l=k+cols;
  const ids=a+b<=1?[k,l,k+1]:[k+1,l,l+1];
  const weights=a+b<=1?[1-a-b,b,a]:[1-b,1-a,a+b-1];
  const sample=(attr,component)=>ids.reduce((sum,id,q)=>sum+attr.array[id*attr.itemSize+component]*weights[q],0);
  return {y:sample(p,1),up:sample(n,1),forest:sample(m,1),snow:sample(m,0)};
}
export function alpineGroveLayout(index,side,geometry,valleyHeight=()=>-Infinity){
  const rng=random(Math.imul(index+38901,19211)^Math.imul(side,93113)),candidates=[];
  for(let j=0;j<20;j++)for(let i=0;i<26;i++){
    const z=index*MOUNTAIN_REGION+(j+.16+rng()*.68)*16;
    const x=side*(164+(i+.16+rng()*.68)*15);
    const rank=rng(),chance=rng(),height=3.8+rng()*6.4,width=.83+rng()*.40,rotation=rng()*Math.PI*2,tint=rng();
    const a=sampleMassif(geometry,x,z);
    if(!a||a.y<18||a.y<valleyHeight(x,z)+.85||a.up<.53||a.snow>.28||a.forest<.24||chance>a.forest*.91)continue;
    candidates.push({x,y:a.y-.11,z,height,width,rotation,rank,tint,forest:a.forest});
  }
  candidates.sort((a,b)=>a.rank-b.rank);
  return candidates.slice(0,ALPINE_GROVE_CAP);
}
export function alpineGroveCount(total,quality,delta){
  const q=quality==='low'?.24:quality==='balanced'?.59:1;
  const d=delta<=2?1:delta<=4?.66:.38;
  return Math.floor(total*q*d);
}
export function createAlpineGrove(index,side,terrain,geometry,material,valleyHeight){
  const list=alpineGroveLayout(index,side,terrain,valleyHeight);
  if(!list.length)return null;
  const mesh=new THREE.InstancedMesh(geometry,material,list.length),matrix=new THREE.Matrix4(),pos=new THREE.Vector3(),scale=new THREE.Vector3(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0),c=new THREE.Color(),dark=new THREE.Color('#3d6158'),light=new THREE.Color('#637a68');
  mesh.name='Alpine timberline stands';
  for(let i=0;i<list.length;i++){
    const a=list[i];
    pos.set(a.x,a.y,a.z);scale.set(a.height*a.width,a.height,a.height*a.width);q.setFromAxisAngle(up,a.rotation);
    matrix.compose(pos,q,scale);mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,c.copy(dark).lerp(light,a.tint*.70).multiplyScalar(.85+a.forest*.20));
  }
  mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;mesh.userData.alpineGrove=true;mesh.userData.capacity=list.length;
  mesh.castShadow=false;mesh.receiveShadow=false;mesh.computeBoundingSphere();return mesh;
}
