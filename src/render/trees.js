import * as THREE from 'three';
import { random } from '../game/river.js';

// All dimensions are normalized to a one-meter tree. The instance supplies
// actual height, width, rotation and tint. Two independently grown meshes per
// species, not just scaled copies of the same silhouette.
export const TREE_SPECIES = [
  { name:'Mountain spruce', start:.13, spread:.177, tiers:11, limbs:5, droop:.25, rise:.12, taper:.87, height:[11,19], foliage:'#486d52', tips:'#82985d', bark:'#695746', tile:1 },
  { name:'Alpine fir', start:.18, spread:.224, tiers:9, limbs:5, droop:.12, rise:.26, taper:1.05, height:[8,15], foliage:'#426b59', tips:'#7e9d79', bark:'#736452', tile:1 },
  { name:'Lodgepole pine', start:.40, spread:.212, tiers:8, limbs:4, droop:.07, rise:.32, taper:.58, height:[10,21], foliage:'#526e43', tips:'#8b9b63', bark:'#92765a', tile:2 },
  { name:'Alpine larch', start:.23, spread:.203, tiers:9, limbs:4, droop:.29, rise:.22, taper:.70, height:[8,17], foliage:'#647d43', tips:'#a2b36b', bark:'#795b48', tile:3 },
];
export const TREE_VARIANTS = TREE_SPECIES.length * 2;
const TAU=Math.PI*2, TILE=512, ATLAS=TILE*2, PAD=9;
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
const unit=a=>mul(a,1/(Math.hypot(...a)||1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(a,b,t)=>a+(b-a)*t;
const uv=(tile,u,v)=>[(tile%2*TILE+PAD+u*(TILE-2*PAD))/ATLAS,(Math.floor(tile/2)*TILE+PAD+v*(TILE-2*PAD))/ATLAS];

// One generated atlas shared by every tree: opaque bark and three actual
// needle arrangements. Alpha-tested rather than blended, so cards sort
// correctly, write depth, and cast cutout shadows in the reflection pass.
// No image downloads, canvas, DOM, or runtime dependencies beyond Three.
export function createTreeAtlas(){
  const data=new Uint8Array(ATLAS*ATLAS*4), rng=random(74923);
  // Keep transparent texels color-dilated so filtered needle edges do not turn black.
  for(let i=0;i<data.length;i+=4)data[i]=data[i+1]=data[i+2]=205;
  const set=(tile,x,y,g,a)=>{
    const i=((Math.floor(tile/2)*TILE+y)*ATLAS+tile%2*TILE+x)*4;
    if(a>=data[i+3]){data[i]=data[i+1]=data[i+2]=g;data[i+3]=a;}
  };
  const phase=Array.from({length:19},()=>rng()*TAU);
  for(let y=0;y<TILE;y++)for(let x=0;x<TILE;x++){
    const u=(x-PAD)/(TILE-2*PAD),v=(y-PAD)/(TILE-2*PAD);
    const fissure=Math.sin(u*TAU*13+Math.sin(v*TAU*2+phase[0])*.85+Math.sin(v*TAU*5+phase[1])*.36);
    const fine=Math.sin(u*TAU*39+Math.sin(v*TAU*3+phase[2])*1.8);
    const ridge=Math.pow(Math.max(0,fissure),6);
    set(0,x,y,Math.round(Math.max(76,Math.min(250,199-ridge*81+fine*15+(rng()-.5)*33))),255);
  }
  // Rasterize tapered antialiased twigs and needles into their atlas tiles.
  function stroke(tile,a,b,width,gray,taper=.6){
    const len=TILE-2*PAD, ax=PAD+a[0]*len,ay=PAD+a[1]*len,bx=PAD+b[0]*len,by=PAD+b[1]*len;
    const dx=bx-ax,dy=by-ay,dd=dx*dx+dy*dy||1;
    const margin=width+2;
    for(let y=Math.max(PAD,Math.floor(Math.min(ay,by)-margin));y<=Math.min(TILE-PAD-1,Math.ceil(Math.max(ay,by)+margin));y++){
      for(let x=Math.max(PAD,Math.floor(Math.min(ax,bx)-margin));x<=Math.min(TILE-PAD-1,Math.ceil(Math.max(ax,bx)+margin));x++){
        const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/dd));
        const d=Math.hypot(x-ax-t*dx,y-ay-t*dy),r=width*mix(1,taper,t);
        const alpha=Math.round(255*Math.max(0,Math.min(1,r+.75-d)));
        if(alpha)set(tile,x,y,gray,alpha);
      }
    }
  }
  for(let tile=1;tile<=3;tile++){
    const r=random(3377+tile*971), stem=t=>[.5+Math.sin(t*7+tile)*.018*Math.sin(t*Math.PI),t];
    const needles=(a,b,count,length,width)=>{
      const dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;
      for(let j=0;j<count;j++){
        const t=(j+.3)/(count+.5),p=[mix(a[0],b[0],t),mix(a[1],b[1],t)];
        for(const side of [-1,1]){
          const n=length*(.70+r()*.55)*mix(1,.58,t),sweep=.28+r()*.45;
          const end=[p[0]+(-dy*side+dx*sweep)/l*n,p[1]+(dx*side+dy*sweep)/l*n];
          stroke(tile,p,end,width*(.78+r()*.42),Math.round(170+r()*80),.12);
        }
      }
    };
    for(let i=0;i<12;i++)stroke(tile,stem(.025+i*.077),stem(.025+(i+1)*.077),2.8-i*.14,156,.85);
    const count=tile===2?10:tile===3?11:15;
    for(let i=0;i<count;i++){
      const t=.10+i/(count-1)*.78,spread=(.33+.065*Math.sin(t*9))*Math.pow(1-t,.64);
      for(const side of [-1,1]){
        const a=stem(t+(r()-.5)*.025),b=[a[0]+side*spread*(.82+r()*.21),Math.min(.96,a[1]+.14+(1-t)*.075)];
        stroke(tile,a,b,1.7,181,.25);
        needles(a,b,tile===1?13:tile===2?7:9,tile===1?.070:tile===2?.133:.096,tile===2?2.05:1.95);
        if(tile===3){
          // Soft, radial tufts at spur shoots rather than a solid fern edge.
          for(let k=1;k<5;k++){
            const p=[mix(a[0],b[0],k/5),mix(a[1],b[1],k/5)];
            for(let j=0;j<6;j++){const angle=j*TAU/6+r()*.3;stroke(tile,p,[p[0]+Math.cos(angle)*.046,p[1]+Math.sin(angle)*.046],1.25,200+Math.round(r()*45),.12);}
          }
        }
      }
    }
    needles(stem(.08),stem(.97),tile===2?22:36,tile===2?.095:.060,1.9);
  }
  const texture=new THREE.DataTexture(data,ATLAS,ATLAS,THREE.RGBAFormat);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.anisotropy=4;texture.needsUpdate=true;
  texture.name='Procedural bark and needle atlas';
  return texture;
}

class TreeBuilder {
  constructor(spec,rng){this.spec=spec;this.rng=rng;this.p=[];this.c=[];this.uv=[];this.indices=[];
    this.bark=new THREE.Color(spec.bark);this.leaf=new THREE.Color(spec.foliage);this.tips=new THREE.Color(spec.tips);this.color=new THREE.Color();}
  vertex(p,col,shade,tile,u,v){
    const i=this.p.length/3;this.p.push(...p);this.c.push(col.r*shade,col.g*shade,col.b*shade);this.uv.push(...uv(tile,u,v));return i;
  }
  tube(points,radii,sides,shade=1){
    const base=this.p.length/3,stride=sides+1,phase=this.rng()*TAU;
    for(let i=0;i<points.length;i++){
      const tangent=unit(sub(points[Math.min(i+1,points.length-1)],points[Math.max(0,i-1)]));
      const ref=Math.abs(tangent[1])>.91?[0,0,1]:[0,1,0],u=unit(cross(ref,tangent)),v=cross(tangent,u);
      for(let j=0;j<=sides;j++){
        const a=(j%sides)*TAU/sides,rr=radii[i]*(1+.09*Math.sin(a*3+phase)+.045*Math.cos(a*5+i*.8));
        const p=add(points[i],add(mul(u,Math.cos(a)*rr),mul(v,Math.sin(a)*rr)));
        this.vertex(p,this.bark,shade*(.88+.12*Math.sin(a*3+phase)),0,j/sides,i/(points.length-1));
        if(i<points.length-1&&j<sides){const k=base+i*stride+j;this.indices.push(k,k+1,k+stride,k+1,k+stride+1,k+stride);}
      }
    }
  }
  // A curved, tapered spray with a midrib. Secondary sprays radiate from
  // real limbs; they are neither camera-facing billboards nor solid cones.
  spray(a,b,width,roll,tone,detail){
    const dir=unit(sub(b,a)),side=unit(cross([0,1,0],dir));
    const normal=unit(cross(dir,side));
    const lateral=add(mul(side,Math.cos(roll)),mul(normal,Math.sin(roll)));
    const up=unit(cross(dir,lateral)),base=this.p.length/3;
    const rows=detail?[0,.34,.70,1]:[0,.5,1];
    for(let i=0;i<rows.length;i++){
      const t=rows[i],center=add(lerp(a,b,t),mul(up,Math.sin(t*Math.PI)*width*.16));
      const half=width*.5*(.56+.44*Math.sin(t*Math.PI));
      this.color.copy(this.leaf).lerp(this.tips,Math.min(.88,tone*.57+t*.24));
      this.vertex(add(center,mul(lateral,-half)),this.color,.79+t*.19,this.spec.tile,0,t);
      this.vertex(add(center,mul(lateral,half)),this.color,.87+t*.19,this.spec.tile,1,t);
      if(i<rows.length-1){const k=base+i*2;this.indices.push(k,k+1,k+2,k+1,k+3,k+2);}
    }
  }
  finish(name){
    const g=new THREE.BufferGeometry();g.name=name;
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
    return g;
  }
}

export function buildTreeGeometry(variant,detail='near'){
  const species=Math.floor(variant/2),spec=TREE_SPECIES[species],rng=random(84537+variant*19373);
  const high=detail==='near',mid=detail==='mid',b=new TreeBuilder(spec,random(9173+variant*4177)),roots=random(47581+variant*391);
  const yaw=rng()*TAU,lean=.013+rng()*.045,asym=.86+rng()*.29,phase=rng()*TAU;
  const trunkAt=t=>[Math.cos(yaw)*lean*t*t+Math.sin(t*7+phase)*.012*t,t,Math.sin(yaw)*lean*t*t+Math.cos(t*8+phase)*.011*t];
  const baseRadius=(species===2?.017:.021)*(.84+rng()*.31);
  const rings=high?12:mid?8:5,points=[],radii=[];
  for(let i=0;i<=rings;i++){
    const t=i/rings;points.push(trunkAt(t-.015*(1-t)));
    radii.push(Math.max(.001,baseRadius*Math.pow(1-t,.83)*(i===0?1.85:i===1?1.14:1)));
  }
  b.tube(points,radii,high?10:mid?7:5);
  if(high)for(let j=0;j<5;j++){
    const a=j*TAU/5+yaw+roots()*.45,d=[Math.cos(a),0,Math.sin(a)];
    b.tube([add(mul(d,.067+roots()*.025),[0,-.022,0]),add(mul(d,.032),[0,.007,0]),trunkAt(.051)],[.004,.012,baseRadius*.7],5,.82);
  }
  const tiers=spec.tiers,limbs=[];
  // Grow the skeleton once, regardless of LOD. Reduced meshes omit selected
  // limbs and secondary sprays, not resample the species into a different tree.
  for(let i=0;i<tiers;i++){
    const f=i/(tiers-1),t=spec.start+f*(.94-spec.start)+(rng()-.5)*.028;
    const count=i===tiers-1?3:spec.limbs+(rng()>.68?1:0);
    for(let j=0;j<count;j++){
      const a=j*TAU/count+phase+i*2.399+(rng()-.5)*.46;
      let spread=spec.spread*Math.pow(1-f,spec.taper)*(.69+rng()*.49);
      spread=Math.max(.022,spread)*(1+.15*Math.sin(a+yaw))*asym;
      if(species===2&&i===1)spread*=1.19;
      const d=[Math.cos(a),0,Math.sin(a)],side=[-d[2],0,d[0]],origin=trunkAt(t);
      const curl=(rng()-.5)*spread*.24;
      const middle=add(origin,add(mul(d,spread*.49),[side[0]*curl,-spread*spec.droop,side[2]*curl]));
      const tip=add(origin,add(mul(d,spread),[side[0]*curl*1.6,spread*(spec.rise-spec.droop*.55),side[2]*curl*1.6]));
      limbs.push({i,j,count,f,spread,d,side,origin,middle,tip,tone:rng(),skew:(rng()-.5)*.45});
    }
  }
  // Per-limb independent randomness makes simplification stable.
  for(const l of limbs){
    if(!high&&!mid&&l.j%2===1&&l.j!==l.count-1)continue;
    if(!high&&l.i%3===1&&l.j===l.count-1&&l.count>3)continue;
    const {origin,middle,tip,side,d,spread,f}=l;
    if(high||(mid&&f<.78)){
      const radius=baseRadius*(.27-.17*f);
      b.tube([origin,middle,tip],[radius,radius*.57,.0011],high?5:4,.85+l.tone*.16);
    }
    const stages=high?[.24,.49,.72]:mid?[.37,.70]:[.49];
    for(const u of stages){
      const p=u<.5?lerp(origin,middle,u*2):lerp(middle,tip,(u-.5)*2);
      for(const sign of [-1,1]){
        const reach=spread*(.48-.21*u),forward=spread*(.25+.07*u);
        const end=add(p,add(mul(d,forward),add(mul(side,sign*reach),[0,spread*(.08+spec.rise*.21),0])));
        b.spray(p,end,Math.max(.019,spread*(species===1?.54:species===2?.40:.47)),sign*(.20+l.skew)+l.tone*.4,l.tone,high);
      }
    }
    const start=lerp(middle,tip,.12);
    b.spray(start,add(tip,add(mul(d,spread*.15),[0,.017,0])),Math.max(.022,spread*.51),l.skew,l.tone+.15,high);
    // Tilted upper spray adds a second volume layer and covers bare middles.
    if(high||mid)b.spray(lerp(origin,middle,.48),add(middle,add(mul(d,spread*.40),[0,spread*.22+.014,0])),Math.max(.018,spread*.39),Math.PI*.37+l.skew,l.tone*.8,high);
  }
  // A living leader and narrow top whorl; no detached cap or perfect cone.
  for(let j=0;j<(high?5:3);j++){
    const a=j*TAU/(high?5:3)+phase,d=[Math.cos(a),0,Math.sin(a)];
    b.spray(trunkAt(.91),add(trunkAt(.99),mul(d,.025)),.033,j*.67,.72,high);
  }
  return b.finish(spec.name+' '+(variant%2+1)+' '+detail);
}

// Render-only stand layout, stable across streaming and quality changes. A
// grove field biases both species and distances without repeating a grid.
export function forestLayout(index,side,biome=0){
  const rng=random(Math.imul(index+50000,172411)^Math.imul(side,81743));
  const result=[],tints=['#f4f5e9','#e8f1f4','#ffe9bc'];
  const choose=(z,offset)=>{
    const grove=.5+.5*Math.sin(z*.043+side*2.1+Math.sin(z*.017)*1.6);
    const weights=biome===2?[.22,.19,.25,.34]:biome===1?[.39,.20,.31,.10]:[.35,.32,.20,.13];
    const adjusted=weights.map((w,i)=>w*(i===0?.68+grove*.75:i===1?1.35-grove*.65:i===2?.70+offset/92:1));
    let pick=rng()*adjusted.reduce((a,b)=>a+b,0),species=0;
    while(species<3&&pick>=adjusted[species])pick-=adjusted[species++];
    return species;
  };
  for(const outer of [false,true]){
    const count=outer?10:9;
    for(let i=0;i<count;i++){
      const zz=(i+.1+rng()*.8)/count*36,z=index*36+zz;
      const grove=.5+.5*Math.sin(z*.078+side*1.7);
      const offset=outer?33+rng()*40:5.8+rng()*19+grove*5;
      const species=choose(z,offset),spec=TREE_SPECIES[species],variant=species*2+Math.floor(rng()*2);
      const age=rng(),height=mix(spec.height[0],spec.height[1],age)*(outer?.94:1)*(rng()<.15?.69:1);
      const width=.84+rng()*.34,rotation=rng()*TAU,variation=.82+rng()*.25,lean=(rng()-.5)*.045;
      if(result.some(p=>Math.hypot(p.zz-zz,p.offset-offset)<3.4))continue;
      result.push({zz,offset,variant,height,width,rotation,variation,lean,outer,hex:tints[biome]||tints[0],keepLow:i%3!==1});
    }
  }
  return result;
}
