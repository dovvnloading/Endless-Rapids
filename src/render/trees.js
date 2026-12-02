import * as THREE from 'three';
import { random } from '../game/river.js';

// All dimensions are normalized to a one-meter tree. The instance supplies
// actual height, width, rotation and tint. Two independently grown meshes per
// species, not just scaled copies of the same silhouette.
export const TREE_SPECIES = [
  { name:'Mountain spruce', start:.10, spread:.188, tiers:14, limbs:5, droop:.33, rise:.13, taper:.67, height:[11,19], foliage:'#426c5b', tips:'#8ba478', bark:'#695746', tile:1 },
  { name:'Alpine fir', start:.10, spread:.232, tiers:13, limbs:5, droop:.15, rise:.24, taper:.72, height:[8,15], foliage:'#416c56', tips:'#87a679', bark:'#736452', tile:1 },
  { name:'Lodgepole pine', start:.36, spread:.228, tiers:12, limbs:4, droop:.07, rise:.25, taper:.58, height:[10,21], foliage:'#5c7846', tips:'#99a968', bark:'#92765a', tile:2 },
  { name:'Alpine larch', start:.18, spread:.208, tiers:13, limbs:4, droop:.31, rise:.20, taper:.64, height:[8,17], foliage:'#6c8749', tips:'#b0bb77', bark:'#795b48', tile:3 },
  { name:'Quaking aspen', start:.29, spread:.218, height:[8,17], foliage:'#648c4c', tips:'#accb78', bark:'#d0d0b9', barkTile:4, tile:5, broadleaf:true },
  { name:'River alder', start:.18, spread:.285, height:[5.5,10.5], foliage:'#46744a', tips:'#88ae72', bark:'#81786b', barkTile:7, tile:6, broadleaf:true },
];
export const TREE_VARIANTS = TREE_SPECIES.length * 2;
const TAU=Math.PI*2, TILE=512, ATLAS_W=TILE*4, ATLAS_H=TILE*2, PAD=9;
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
const unit=a=>mul(a,1/(Math.hypot(...a)||1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(a,b,t)=>a+(b-a)*t;
const uv=(tile,u,v)=>[(tile%4*TILE+PAD+u*(TILE-2*PAD))/ATLAS_W,(Math.floor(tile/4)*TILE+PAD+v*(TILE-2*PAD))/ATLAS_H];

// One generated atlas shared by every tree: three bark surfaces and five actual
// needle/leaf arrangements. Alpha-tested rather than blended, so cards sort
// correctly, write depth, and cast cutout shadows in the reflection pass.
// No image downloads, canvas, DOM, or runtime dependencies beyond Three.
export function createTreeAtlas(){
  const data=new Uint8Array(ATLAS_W*ATLAS_H*4), rng=random(74923);
  // Keep transparent texels color-dilated so filtered needle edges do not turn black.
  for(let i=0;i<data.length;i+=4)data[i]=data[i+1]=data[i+2]=205;
  const set=(tile,x,y,g,a)=>{
    const i=((Math.floor(tile/4)*TILE+y)*ATLAS_W+tile%4*TILE+x)*4;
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
  // Aspen's silver-white bark has dark, horizontal lenticels and old branch scars.
  // Alder is mottled grey, not the dark vertical fissures of a conifer.
  const scars=random(52911);
  const eyes=Array.from({length:39},()=>[scars(),scars(),.018+scars()*.083,.003+scars()*.012]);
  for(let y=0;y<TILE;y++)for(let x=0;x<TILE;x++){
    const u=x/TILE,v=y/TILE;
    let white=232+Math.sin(u*TAU*7+Math.sin(v*10)*.5)*9+(rng()-.5)*16;
    for(const [cx,cy,rx,ry] of eyes){
      const dx=Math.min(Math.abs(u-cx),1-Math.abs(u-cx))/rx,dy=(v-cy)/ry;
      const eye=dx*dx+dy*dy;
      if(eye<1)white=Math.min(white,65+eye*75);
    }
    set(4,x,y,Math.round(Math.max(45,Math.min(255,white))),255);
    const mottled=Math.sin(u*29+Math.sin(v*17)*2)*Math.sin(v*27+u*13);
    const crease=Math.pow(Math.max(0,Math.sin(u*TAU*11+Math.sin(v*9))),12);
    set(7,x,y,Math.round(Math.max(65,Math.min(240,181+mottled*26-crease*46+(rng()-.5)*27))),255);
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
        needles(a,b,tile===1?13:tile===2?7:9,tile===1?.070:tile===2?.133:.096,tile===2?2.4:2.25);
        if(tile===3){
          // Soft, radial tufts at spur shoots rather than a solid fern edge.
          for(let k=1;k<5;k++){
            const p=[mix(a[0],b[0],k/5),mix(a[1],b[1],k/5)];
            for(let j=0;j<6;j++){const angle=j*TAU/6+r()*.3;stroke(tile,p,[p[0]+Math.cos(angle)*.046,p[1]+Math.sin(angle)*.046],1.25,200+Math.round(r()*45),.12);}
          }
        }
      }
    }
    needles(stem(.08),stem(.97),tile===2?25:40,tile===2?.105:.068,2.1);
  }
  // Individually rasterized, pointed and serrated leaf silhouettes with a midrib.
  function leaf(tile,root,tip,width,gray){
    const len=TILE-2*PAD,ax=PAD+root[0]*len,ay=PAD+root[1]*len,bx=PAD+tip[0]*len,by=PAD+tip[1]*len;
    const dx=bx-ax,dy=by-ay,dist=Math.hypot(dx,dy)||1,hw=width*len/2;
    for(let y=Math.max(PAD,Math.floor(Math.min(ay,by)-hw-2));y<=Math.min(TILE-PAD-1,Math.ceil(Math.max(ay,by)+hw+2));y++){
      for(let x=Math.max(PAD,Math.floor(Math.min(ax,bx)-hw-2));x<=Math.min(TILE-PAD-1,Math.ceil(Math.max(ax,bx)+hw+2));x++){
        const t=((x-ax)*dx+(y-ay)*dy)/(dist*dist);if(t<0||t>1)continue;
        const d=Math.abs((x-ax)*dy-(y-ay)*dx)/dist;
        const outline=hw*Math.pow(Math.sin(Math.PI*t),tile===5?.63:.86)*(1+.045*Math.sin(t*TAU*12));
        const alpha=Math.round(255*Math.max(0,Math.min(1,outline+.65-d)));
        const rib=Math.exp(-d*.8)*17,veins=Math.max(0,Math.cos(t*TAU*8-d*.17))*7;
        if(alpha)set(tile,x,y,Math.round(Math.min(255,gray+rib+veins+(1-t)*7)),alpha);
      }
    }
  }
  for(let tile=5;tile<=6;tile++){
    const r=random(82731+tile*715),stem=t=>[.5+Math.sin(t*8)*.024,t];
    for(let i=0;i<12;i++)stroke(tile,stem(.04+i*.073),stem(.04+(i+1)*.073),2.1,163,.78);
    for(let i=0;i<13;i++)for(const sign of [-1,1]){
      const t=.10+i*.061+(sign===1?.018:0),a=stem(t),b=[a[0]+sign*(.14+.18*Math.sin(Math.PI*t)),Math.min(.95,t+.13)];
      stroke(tile,a,b,1.4,180,.5);
      for(let j=0;j<4;j++){
        const p=[mix(a[0],b[0],.21+j*.24),mix(a[1],b[1],.21+j*.24)];
        const size=(tile===5?.074:.10)*(.77+r()*.42);
        const end=[p[0]+sign*size*(.55+r()*.42),p[1]+size*(j%2===0?.80:-.46)];
        leaf(tile,p,end,size*(tile===5?.91:.62),185+Math.round(r()*51));
      }
      leaf(tile,b,[b[0]+sign*.050,b[1]+.071],tile===5?.070:.060,228);
    }
    leaf(tile,stem(.89),stem(.985),.075,235);
  }
  const texture=new THREE.DataTexture(data,ATLAS_W,ATLAS_H,THREE.RGBAFormat);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.anisotropy=4;texture.needsUpdate=true;
  texture.name='Procedural forest bark, needles and broadleaf atlas';
  return texture;
}

class TreeBuilder {
  constructor(spec,rng){this.spec=spec;this.rng=rng;this.p=[];this.c=[];this.uv=[];this.indices=[];this.seams=[];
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
        this.vertex(p,this.bark,shade*(.88+.12*Math.sin(a*3+phase)),this.spec.barkTile||0,j/sides,i/(points.length-1));
        if(j===sides)this.seams.push([base+i*stride,base+i*stride+j]);
        if(i<points.length-1&&j<sides){const k=base+i*stride+j;this.indices.push(k,k+1,k+stride,k+1,k+stride+1,k+stride);}
      }
    }
  }
  // A curved, tapered spray with a midrib. Secondary sprays radiate from
  // real limbs; they are neither camera-facing billboards nor solid cones.
  spray(a,b,width,roll,tone,detail){
    const dir=unit(sub(b,a)),side=unit(cross(Math.abs(dir[1])>.985?[0,0,1]:[0,1,0],dir));
    const normal=unit(cross(dir,side));
    const lateral=add(mul(side,Math.cos(roll)),mul(normal,Math.sin(roll)));
    const up=unit(cross(dir,lateral)),base=this.p.length/3;
    const rows=detail?[0,.34,.70,1]:[0,.5,1];
    for(let i=0;i<rows.length;i++){
      const t=rows[i],center=add(lerp(a,b,t),mul(up,Math.sin(t*Math.PI)*width*.16));
      const half=width*.5*(.56+.44*Math.sin(t*Math.PI));
      this.color.copy(this.leaf).lerp(this.tips,Math.min(.88,tone*.52+t*.27));
      const ambient=.72+.28*Math.min(1,center[1]*1.2+Math.hypot(center[0],center[2])*2.1);
      this.vertex(add(center,mul(lateral,-half)),this.color,ambient*(.78+t*.20),this.spec.tile,0,t);
      this.vertex(add(center,mul(lateral,half)),this.color,ambient*(.87+t*.19),this.spec.tile,1,t);
      if(i<rows.length-1){const k=base+i*2;this.indices.push(k,k+1,k+2,k+1,k+3,k+2);}
    }
  }
  finish(name){
    const g=new THREE.BufferGeometry();g.name=name;
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.indices);g.computeVertexNormals();
    const normal=g.attributes.normal;
    for(const [a,b] of this.seams){const n=unit([normal.getX(a)+normal.getX(b),normal.getY(a)+normal.getY(b),normal.getZ(a)+normal.getZ(b)]);normal.setXYZ(a,...n);normal.setXYZ(b,...n);}
    g.computeBoundingBox();g.computeBoundingSphere();
    g.boundingSphere.radius+=.016; // Conservative bounds for GPU wind deformation.
    return g;
  }
}

export function buildTreeGeometry(variant,detail='near'){
  const species=Math.floor(variant/2),base=TREE_SPECIES[species],rng=random(84537+variant*19373);
  // The two warm variants are autumn morphs with their own skeletons.
  const alternate=variant%2===1;
  // Secondary morphs change the crown envelope, not only the random seed.
  const alternates=[
    {start:.08,spread:.207,taper:.79,droop:.46,tiers:13}, // older, pendulous spruce
    {start:.17,spread:.198,taper:.59,rise:.19,tiers:14}, // narrow mature fir
    {start:.47,spread:.257,taper:.47,rise:.17,tiers:10}, // high, wind-shaped pine
    {start:.14,spread:.228,taper:.75,droop:.37,foliage:'#a77d32',tips:'#e2bc61'},
    {start:.24,spread:.251,foliage:'#b68c37',tips:'#e4ca66'},
    {start:.13,spread:.31},
  ];
  const spec=alternate?{...base,...alternates[species]}:base;
  if(spec.broadleaf)return buildBroadleaf(variant,spec,detail);
  const high=detail==='near',mid=detail==='mid',b=new TreeBuilder(spec,random(9173+variant*4177)),roots=random(47581+variant*391);
  const yaw=rng()*TAU,lean=(species===2&&alternate?.050:.012)+rng()*.045,asym=.90+rng()*.18,phase=rng()*TAU;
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
    const f=i/(tiers-1),t=spec.start+f*(.96-spec.start)+(rng()-.5)*.020;
    const count=i===tiers-1?3:spec.limbs+(rng()>.68?1:0);
    for(let j=0;j<count;j++){
      const a=j*TAU/count+phase+i*2.399+(rng()-.5)*.46;
      let spread=spec.spread*Math.pow(Math.max(.015,1-f),spec.taper)*(.77+rng()*.39);
      if(species===2)spread*=.60+.58*Math.sin(Math.PI*(f*.90+.08));
      spread=Math.max(.029,spread)*(1+(species===2&&alternate?.32:.15)*Math.sin(a+yaw))*asym;
      const d=[Math.cos(a),0,Math.sin(a)],side=[-d[2],0,d[0]],origin=trunkAt(t+(rng()-.5)*.036*(1-f));
      const curl=(rng()-.5)*spread*.24;
      const middle=add(origin,add(mul(d,spread*.49),[side[0]*curl,-spread*spec.droop,side[2]*curl]));
      const tip=add(origin,add(mul(d,spread),[side[0]*curl*1.6,spread*(spec.rise-spec.droop*.55),side[2]*curl*1.6]));
      limbs.push({i,j,count,f,spread,d,side,origin,middle,tip,tone:rng(),skew:(rng()-.5)*.45});
    }
  }
  // Per-limb independent randomness makes simplification stable.
  for(const l of limbs){
    if(!high&&!mid&&l.j%3===1&&l.j!==l.count-1&&l.f<.85)continue;
    if(!high&&l.i%4===1&&l.j===l.count-1&&l.count>3)continue;
    const {origin,middle,tip,side,d,spread,f}=l;
    if(high||(mid&&f<.59)){
      const radius=baseRadius*(.27-.17*f);
      b.tube([origin,middle,tip],[radius,radius*.57,.0011],4,.85+l.tone*.16);
    }
    const stages=high?[.20,.45,.70]:mid?[.28,.68]:[.44];
    for(const u of stages){
      const p=u<.5?lerp(origin,middle,u*2):lerp(middle,tip,(u-.5)*2);
      for(const sign of [-1,1]){
        const reach=spread*(.48-.21*u),forward=spread*(.25+.07*u);
        const end=add(p,add(mul(d,forward),add(mul(side,sign*reach),[0,spread*(.04+spec.rise*.18+(sign===1?.10:-.12)),0])));
        b.spray(p,end,Math.max(.026,spread*(species===1?.70:species===2?.58:.65)),sign*(.63+l.skew)+l.tone*.64,l.tone,high);
      }
    }
    const start=lerp(middle,tip,.12);
    b.spray(start,add(tip,add(mul(d,spread*.14),[0,.012,0])),Math.max(.030,spread*.67),l.skew+.35,l.tone+.15,high);
    // Tilted upper spray adds a second volume layer and covers bare middles.
    b.spray(lerp(origin,middle,.28),add(middle,add(mul(d,spread*.24),[0,spread*.37+.025,0])),Math.max(.028,spread*.52),Math.PI*.37+l.skew,l.tone*.8,high);
  }
  // Extra hanging sprays make the profile volumetric from the low river camera.
  if(high||mid)for(const l of limbs){
    if(l.f>.91||(!high&&l.j%2===1))continue;
    const a=lerp(l.middle,l.tip,.15),tip=add(l.tip,add(mul(l.side,l.spread*.13),[0,-l.spread*(species===0||species===3?.55:.32)-.013,0]));
    b.spray(a,tip,Math.max(.023,l.spread*.52),1.1+l.skew,l.tone*.65,high);
  }
  // Small shoots fill the leader from different angles instead of leaving
  // a bare pole between the crown tiers. They are sparse on mature pines.
  const topStart=species===2?.73:.55;
  for(let i=0;i<(high?13:mid?9:5);i++){
    const count=high?13:mid?9:5,t=topStart+(i+.25)/count*(.96-topStart),a=phase+i*2.399,d=[Math.cos(a),0,Math.sin(a)];
    const length=.064*(1-t)/Math.max(.1,1-topStart)+.022;
    b.spray(trunkAt(t),add(trunkAt(t+.025),mul(d,length)),.034+i/count*.006,1.1+(i%3)*.50,.65,high);
  }
  // A living leader and narrow top whorl; no detached cap or perfect cone.
  for(let j=0;j<(high?5:3);j++){
    const a=j*TAU/(high?5:3)+phase,d=[Math.cos(a),0,Math.sin(a)];
    b.spray(trunkAt(.91),add(trunkAt(.99),mul(d,.025)),.033,j*.67,.72,high);
  }
  return b.finish(spec.name+' '+(variant%2+1)+' '+detail);
}

// Broadleaf crowns grow ascending forks with recursive lateral twigs instead
// of radial conifer whorls. Aspen is upright and light; alder grows spreading
// multi-stem crowns adapted to the bank. LODs share the same seeded skeleton.
function buildBroadleaf(variant,spec,detail){
  const rng=random(61073+variant*19031),b=new TreeBuilder(spec,random(3107+variant*449));
  const high=detail==='near',mid=detail==='mid',alder=spec.tile===6;
  const alternate=variant%2===1,phase=rng()*TAU,lean=.016+rng()*.052,baseRadius=alder?.026:.019;
  const trunk=t=>[Math.cos(phase)*lean*t*t+Math.sin(t*9+phase)*.009*t,t,Math.sin(phase)*lean*t*t+Math.cos(t*8+phase)*.011*t];
  const rings=high?12:mid?8:6,points=[],radii=[];
  for(let i=0;i<=rings;i++){
    const t=i/rings;points.push(trunk(t-.018*(1-t)));
    radii.push(Math.max(.001,baseRadius*Math.pow(1-t,.77)*(i===0?1.65:1)));
  }
  b.tube(points,radii,high?10:mid?7:5);
  // Forked alder and old aspen keep a secondary leader. Branch origins
  // alternate between stems, producing several irregular crown lobes.
  const forked=alder||alternate,forkAngle=phase+.92,forkDir=[Math.cos(forkAngle),0,Math.sin(forkAngle)];
  const fork=t=>add(trunk(t),mul(forkDir,Math.pow(Math.max(0,t-.13),.85)*(alder?.18:.12)));
  if(forked)b.tube([trunk(.13),fork(.30),fork(.56),fork(.76),fork(.91)],[baseRadius*.72,baseRadius*.53,baseRadius*.34,baseRadius*.14,.001],high?8:mid?6:4,.91);
  const limbs=[],count=alder?14:15;
  for(let i=0;i<count;i++){
    const f=i/(count-1),start=spec.start+f*(.91-spec.start)+(rng()-.5)*.042;
    const angle=phase+i*2.399+(rng()-.5)*.88,d=[Math.cos(angle),0,Math.sin(angle)],side=[-d[2],0,d[0]];
    const spread=spec.spread*(.39+.69*Math.sin(Math.PI*(f*.93+.035)))*(.79+rng()*.27);
    const rise=Math.min(.98-start,(1-start)*(alder?.20+rng()*.22:.31+rng()*.25));
    const origin=forked&&i%3===1?fork(Math.min(start,.86)):trunk(start);
    const midPoint=add(origin,add(mul(d,spread*.43),[0,rise*.45,0]));
    const end=add(origin,add(mul(d,spread),[0,rise,0]));
    limbs.push({origin,midPoint,end,d,side,spread,rise,tone:rng(),f});
  }
  for(const l of limbs){
    const {origin,midPoint,end,d,side,spread,rise,tone,f}=l;
    b.tube([origin,midPoint,end],[baseRadius*(alder?.48:.33)*(1-f*.63),baseRadius*.17,.001],high?6:mid?4:3,.91+tone*.1);
    const forks=[.24,.53,.79];
    for(const [k,u] of forks.entries()){
      if(!high&&!mid&&k===0)continue;
      const p=u<.5?lerp(origin,midPoint,u*2):lerp(midPoint,end,(u-.5)*2);
      for(const sign of [-1,1]){
        const reach=spread*(.49-u*.20),q=add(p,add(mul(side,sign*reach),add(mul(d,spread*.22),[0,Math.max(.018,rise*.26)+(sign===1?.024:-.018),0])));
        if(high||mid)b.tube([p,lerp(p,q,.53),q],[baseRadius*.12,.0018,.00055],high?4:3,.87+tone*.18);
        const w=Math.max(.048,spread*(alder?.49:.45));
        b.spray(p,add(q,[0,.022,0]),w,sign*.62+tone*.63,tone,high);
        b.spray(lerp(p,q,.40),add(q,add(mul(d,.034),[0,.048,0])),w*.83,sign*1.35,tone+.15,high);
        if(high)b.spray(lerp(p,q,.15),add(q,add(mul(side,sign*.025),[0,-.036,0])),w*.93,sign*.43-tone*.64,tone*.75,true);
        if(high||mid)b.spray(lerp(p,q,.28),add(q,add(mul(d,-.027),[0,.038,0])),w*.76,sign*2.15+tone,tone*.94,high);
      }
    }
    const q=add(end,add(mul(d,.024),[0,.038,0]));
    b.spray(midPoint,q,Math.max(.048,spread*.56),.55+tone,tone,high);
    b.spray(lerp(midPoint,end,.35),q,Math.max(.048,spread*.54),1.58+tone,tone+.14,high);
  }
  for(let j=0;j<7;j++){
    const a=phase+j*2.399,d=[Math.cos(a),0,Math.sin(a)];
    b.spray(trunk(.81+j*.015),add(trunk(.95+j*.006),mul(d,.045)),.071,j*.87,.80,high);
  }
  if(forked)for(let j=0;j<4;j++){
    const a=phase+j*TAU/4,d=[Math.cos(a),0,Math.sin(a)];
    b.spray(fork(.77),add(fork(.93),mul(d,.063)),.072,j*.91,.71,high);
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
    const weights=biome===2?[.17,.15,.20,.23,.19,.06]:biome===1?[.28,.19,.25,.08,.08,.12]:[.27,.24,.17,.11,.10,.11];
    const adjusted=weights.map((w,i)=>w*(i===0?.68+grove*.75:i===1?1.35-grove*.65:i===2?.70+offset/92:i===4?.65+grove*.8:i===5?Math.max(.06,2.1-offset/15):1));
    let pick=rng()*adjusted.reduce((a,b)=>a+b,0),species=0;
    while(species<TREE_SPECIES.length-1&&pick>=adjusted[species])pick-=adjusted[species++];
    return species;
  };
  for(const outer of [false,true]){
    const count=outer?10:9;
    for(let i=0;i<count;i++){
      const zz=(i+.1+rng()*.8)/count*36,z=index*36+zz;
      const grove=.5+.5*Math.sin(z*.078+side*1.7);
      const offset=outer?33+rng()*40:5.8+rng()*19+grove*5;
      const species=choose(z,offset),spec=TREE_SPECIES[species],morph=rng();
      const variant=species*2+(species===3||species===4?Number(morph<(biome===2?.82:.10)):Math.floor(morph*2));
      const age=rng(),height=mix(spec.height[0],spec.height[1],age)*(outer?.94:1)*(rng()<.15?(species===5?.90:.69):1);
      const width=.80+rng()*.43,rotation=rng()*TAU,variation=.79+rng()*.30,lean=(rng()-.5)*.065;
      if(result.some(p=>Math.hypot(p.zz-zz,p.offset-offset)<3.4))continue;
      result.push({zz,offset,variant,height,width,rotation,variation,lean,outer,hex:tints[biome]||tints[0],keepLow:i%3!==1});
    }
  }
  return result;
}

// The exact same vertex deformation is used for visible meshes and depth
// materials. This avoids detached shadows and motionless reflections.
// The trunk bends from its anchored base; only leaf/needle tiles flutter.
export function attachTreeWind(material,clock){
  material.onBeforeCompile=shader=>{
    shader.uniforms.forestTime=clock;
    shader.vertexShader='uniform float forestTime;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec3 treeOrigin=(modelMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;
      #ifdef USE_INSTANCING
        treeOrigin=(modelMatrix*instanceMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;
      #endif
      float treePhase=treeOrigin.x*0.069+treeOrigin.z*0.043;
      float heightWeight=max(0.0,position.y);
      heightWeight*=heightWeight;
      float gust=0.60+0.40*sin(forestTime*0.37+treePhase*0.32);
      transformed.x+=heightWeight*gust*(0.0065*sin(forestTime*1.12+treePhase)+0.0020*sin(forestTime*2.13+treePhase*1.7));
      transformed.z+=heightWeight*gust*0.0045*cos(forestTime*0.91+treePhase);
      float tile=floor(uv.x*4.0)+4.0*floor(uv.y*2.0);
      float leafMask=step(0.5,tile)*(1.0-step(3.5,tile))+step(4.5,tile)*(1.0-step(6.5,tile));
      float flutter=leafMask*min(1.0,max(0.0,position.y)*2.0)*0.0014*sin(forestTime*4.3+treePhase+position.x*51.0+position.z*39.0);
      transformed.y+=flutter;
    `);
  };
  material.customProgramCacheKey=()=> 'endless-forest-wind-v2';
  return material;
}
