import * as THREE from 'three';
import { random } from '../game/river.js';

const TAU=Math.PI*2;
function mesh(name,positions,colors,indices){
  const g=new THREE.BufferGeometry();g.name=name;
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();return g;
}
// Folded, tapered individual leaflets, not geometric rock-like clumps.
export function buildFernGeometry(seed){
  const rng=random(seed),p=[],c=[],idx=[];
  function vertex(x,y,z,shade){p.push(x,y,z);c.push(shade,shade,shade*.91);return p.length/3-1;}
  for(let frond=0;frond<7;frond++){
    const a=frond*TAU/7+rng()*.4,dx=Math.cos(a),dz=Math.sin(a),length=.62+rng()*.32,height=.36+rng()*.22;
    const path=t=>[dx*length*t,height*Math.sin(t*2.16)+.035,dz*length*t];
    for(let j=1;j<=8;j++){
      const t=j/9,base=path(t),next=path(Math.min(1,t+.13));
      const w=length*.22*Math.sin(t*Math.PI)*(.84+rng()*.26);
      for(const sign of [-1,1]){
        const x=base[0],y=base[1],z=base[2],sx=-dz*w*sign,sz=dx*w*sign,tip=[x+sx+dx*w*.60,y+w*.09,z+sz+dz*w*.60];
        const shade=.72+rng()*.25;
        const k=vertex(x,y,z,shade*.82);
        vertex(x+sx*.48+dx*w*.06,y+w*.05,z+sz*.48+dz*w*.06,shade);
        vertex(...tip,shade*1.12);
        vertex(x+sx*.46+dx*w*.67,y+w*.04,z+sz*.46+dz*w*.67,shade*.88);
        vertex(x+sx*.50+dx*w*.33,y+w*.13,z+sz*.50+dz*w*.33,shade*1.07);
        idx.push(k,k+1,k+4,k+1,k+2,k+4,k+2,k+3,k+4,k+3,k,k+4);
      }
      // Slender raised central rachis.
      const k=vertex(base[0]-dz*.009,base[1],base[2]+dx*.009,.77);
      vertex(base[0]+dz*.009,base[1],base[2]-dx*.009,.93);
      vertex(next[0]-dz*.006,next[1],next[2]+dx*.006,.92);
      vertex(next[0]+dz*.006,next[1],next[2]-dx*.006,1.0);idx.push(k,k+1,k+2,k+1,k+3,k+2);
    }
  }
  return mesh('Arching fern fronds',p,c,idx);
}

export function buildSedgeGeometry(seed){
  const rng=random(seed),p=[],c=[],idx=[];
  for(let i=0;i<14;i++){
    const a=rng()*TAU,dx=Math.cos(a),dz=Math.sin(a),length=.30+rng()*.47,bend=.13+rng()*.31,w=.016+rng()*.025;
    const x=(rng()-.5)*.18,z=(rng()-.5)*.18,k=p.length/3;
    for(let j=0;j<=4;j++){
      const t=j/4,d=bend*t*t,y=length*(t-.19*t*t),width=w*Math.max(.025,1-t);
      const shade=.57+.46*t;
      for(const sign of [-1,1]){p.push(x+dx*d-dz*sign*width,y,z+dz*d+dx*sign*width);c.push(shade,shade,shade*.87);}
      if(j<4){const a=k+j*2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}
    }
  }
  return mesh('Riparian sedge blades',p,c,idx);
}
