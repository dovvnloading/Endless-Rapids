import * as THREE from 'three';
import { random } from '../game/river.js';
import { createBedTexture } from './water-textures.js';
import { createForestLitterTexture } from './forest-litter.js';

// One shared, tileable linear-data texture, in metres: R relief, G mineral
// aggregate, B organic cover, A fine mineral/needle flecks. No network assets.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const TAU=Math.PI*2;
function grid(seed,n){
  const rng=random(seed),data=Float32Array.from({length:n*n},()=>rng());
  const at=(x,y)=>data[((y%n+n)%n)*n+(x%n+n)%n];
  return (u,v)=>{
    const x=u*n,y=v*n,ix=Math.floor(x),iy=Math.floor(y);
    const tx=smooth(0,1,x-ix),ty=smooth(0,1,y-iy);
    return mix(mix(at(ix,iy),at(ix+1,iy),tx),mix(at(ix,iy+1),at(ix+1,iy+1),tx),ty);
  };
}
function cellular(seed,n){
  const rng=random(seed),points=Array.from({length:n*n},()=>[.16+rng()*.68,.16+rng()*.68,rng()]);
  return (u,v)=>{
    const x=u*n,y=v*n,ix=Math.floor(x),iy=Math.floor(y);
    let d=10,second=10,tone=0;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const cx=ix+i,cy=iy+j,p=points[((cy%n+n)%n)*n+(cx%n+n)%n];
      const dx=cx+p[0]-x,dy=cy+p[1]-y,dist=dx*dx+dy*dy;
      if(dist<d){second=d;d=dist;tone=p[2];}else if(dist<second)second=dist;
    }
    return [Math.sqrt(d),Math.sqrt(second)-Math.sqrt(d),tone];
  };
}
export function createGroundDetailTexture(size=256){
  if(!Number.isInteger(size)||size<16||size>1024||(size&(size-1)))throw new RangeError('Ground texture size must be a power of two (16–1024)');
  const organic=grid(841,7),earth=grid(9028,17),micro=grid(8152,71),grit=grid(1302,119),stone=cellular(615,25);
  const data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size,v=(y+.5)/size,[d,edge,tone]=stone(u,v);
    const grain=micro(u,v),fine=grit(u,v),soil=earth(u,v);
    const chip=(1-smooth(.29,.62,d))*smooth(.025,.17,edge);
    const moss=clamp(organic(u,v)*.72+soil*.28);
    const relief=clamp(.23+soil*.24+chip*(.21+tone*.25)+grain*.10+fine*.045);
    const fleck=smooth(.56,.85,grain*.55+fine*.45);
    const k=(y*size+x)*4;
    data[k]=Math.round(relief*255);
    data[k+1]=Math.round(clamp(chip*(.65+.35*tone))*255);
    data[k+2]=Math.round(moss*255);
    data[k+3]=Math.round(fleck*255);
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.name='Seamless mineral / forest floor detail';
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.anisotropy=4;
  texture.colorSpace=THREE.NoColorSpace;
  texture.needsUpdate=true;
  return texture;
}

// Extend the existing lit PBR terrain; aerial perspective can compose after
// this hook. Existing world-space UVs span chunk/LOD boundaries exactly.
export function attachGroundDetail(material,texture,bedTexture=texture,litterTexture=texture){
  if(material.userData.groundDetail)return material;
  material.bumpMap=texture;
  material.bumpScale=.055;
  const original=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.uniforms.uGroundDetail={value:texture};shader.uniforms.uGroundBed={value:bedTexture};shader.uniforms.uGroundLitter={value:litterTexture};
    shader.vertexShader='attribute float bankOffset;\nattribute vec4 floorHabitat;\nvarying vec4 vFloorHabitat;\nvarying vec2 vGroundUV;\nvarying float vBankOffset;\nvarying float vGroundUp;\nvarying float vGroundElevation;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vGroundUV=uv; vBankOffset=bankOffset; vGroundUp=normal.y; vFloorHabitat=floorHabitat; vGroundElevation=position.y;');
    shader.fragmentShader='uniform sampler2D uGroundDetail;\nuniform sampler2D uGroundBed;\nuniform sampler2D uGroundLitter;\nvarying vec4 vFloorHabitat;\nvarying vec2 vGroundUV;\nvarying float vBankOffset;\nvarying float vGroundUp;\nvarying float vGroundElevation;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>', [
      '#include <color_fragment>',
      'vec4 gdMacro=texture2D(uGroundDetail,vGroundUV*.137+vec2(.31,.67));',
      'vec2 gdWarp=(gdMacro.rg-.4)*.18;',
      'vec4 gdFine=texture2D(uGroundDetail,vGroundUV+gdWarp);',
      'vec4 gdMicro=texture2D(uGroundDetail,vGroundUV*3.71+vec2(.19,.43)+gdWarp);',
      'vec4 gdOrganic=texture2D(uGroundDetail,vGroundUV*.61+vec2(.53,.21));',
      // Smooth lateral ecotones: wet mineral margin, exposed slopes, moss
      // colonies and dry organic litter. All RGB multipliers are linear.
      'float gdWet=(1.0-smoothstep(.04,.68,vGroundElevation+(gdOrganic.b-.5)*.13))*(1.0-smoothstep(2.5,4.1,vBankOffset));',
      'float gdCanopy=clamp(vFloorHabitat.r,0.0,1.0),gdTreeLitter=clamp(vFloorHabitat.g,0.0,1.0),gdRoot=clamp(vFloorHabitat.b,0.0,1.0),gdMeadow=clamp(vFloorHabitat.a,0.0,1.0);',
      'float gdSlope=1.0-smoothstep(.70,.94,vGroundUp);',
      'float gdExposure=smoothstep(.42,.74,gdOrganic.b+gdSlope*.20);',
      'float gdShore=1.0-smoothstep(1.05,3.25,vBankOffset+(gdMacro.b-.5)*1.1);',
      'float gdMineral=clamp(max(max(gdWet,gdShore*.78),gdSlope*gdExposure*.63)+(1.0-smoothstep(2.0,7.0,vBankOffset))*.20,0.0,1.0);',
      'float gdMoss=smoothstep(.36,.68,gdMacro.b*.63+gdOrganic.b*.37+.10*(gdMicro.b-.5))*(1.0-gdMineral);',
      'float gdLitter=max(0.0,1.0-gdMoss-gdMineral);',
      'vec3 gdShingle=mix(vec3(.63,.69,.69),vec3(1.40,1.36,1.26),gdFine.g*.78+gdMicro.a*.22);',
      'vec3 gdDuff=mix(vec3(.68,.49,.31),vec3(1.31,1.13,.71),gdOrganic.b*.61+gdMicro.a*.39);',
      'vec3 gdGreen=mix(vec3(.58,.78,.42),vec3(1.12,1.42,.72),gdOrganic.b*.55+gdMicro.b*.45);',
      'vec3 gdTint=gdShingle*gdMineral+gdDuff*gdLitter+gdGreen*gdMoss;',
      'float gdGrain=.81+.25*gdMicro.r+.21*gdMicro.a+.12*gdOrganic.b;',
      'vec3 gdFloor=diffuseColor.rgb*gdTint*gdGrain;',
      'vec4 gdLeaf=texture2D(uGroundLitter,vGroundUV*1.57+gdWarp*.67);',
      'float gdSeasonZ=mod(max(0.0,vGroundUV.y/.38),4500.0);',
      'float gdAutumn=smoothstep(2976.0,3024.0,gdSeasonZ)*(1.0-smoothstep(4476.0,4500.0,gdSeasonZ));',
      'vec3 gdExposedDuff=vec3(.115,.073,.035)*(.57+.53*gdOrganic.b+.30*gdMicro.a);',
      'gdExposedDuff=mix(gdExposedDuff,gdLeaf.rgb*mix(vec3(1.0),vec3(1.25,1.12,.79),gdAutumn),.60+.30*gdTreeLitter);',
      'float gdDuffMask=clamp(gdTreeLitter*(.72+.28*gdOrganic.b)+gdLitter*.34*gdExposure,0.0,.93)*(1.0-gdMineral);',
      'vec3 gdEcoFloor=mix(gdFloor,gdExposedDuff,gdDuffMask);',
      'gdEcoFloor=mix(gdEcoFloor,vec3(.085,.126,.037)*(.76+.39*gdMicro.a),gdMeadow*.40*(1.0-gdMineral));',
      'gdEcoFloor*=mix(1.0,.76,gdCanopy*.48+gdRoot*.52);',
      // Sample the exact same linear sediment texture, scale and world coordinates as the water bed.
      'vec4 gdBedSample=texture2D(uGroundBed,vGroundUV*.5);',
      'vec3 gdBed=gdBedSample.rgb;',
      'float gdSediment=gdShore*(.68+.24*gdWet);',
      'diffuseColor.rgb=mix(gdEcoFloor,gdBed*.70,gdSediment)*mix(1.0,.78,gdWet);',
      'float gdHeight=mix(gdMicro.r*.007+gdMicro.a*.004,gdFine.r*.024+gdMicro.r*.008,gdMineral);',
      'gdHeight=mix(gdHeight,gdLeaf.a*.006,gdDuffMask*.78);',
      'gdHeight=mix(gdHeight,gdBedSample.a*.010+gdMicro.r*.003,gdSediment*.88);'
    ].join('\n'));
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(.94,mix(.47,.68,gdFine.g),gdWet); roughnessFactor=mix(roughnessFactor,.83,gdMoss*.55);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',[
      '#ifdef USE_BUMPMAP',
      'normal=perturbNormalArb(-vViewPosition,normal,vec2(dFdx(gdHeight),dFdy(gdHeight)),faceDirection);',
      '#else',
      '#include <normal_fragment_maps>',
      '#endif'
    ].join('\n'));
  };
  material.customProgramCacheKey=()=>key+'|ground-detail-v4';
  material.userData.groundDetail=true;
  material.needsUpdate=true;
  return material;
}

// Sample the actual triangulated bank, not the analytic height field. The
// bank is a row-major ribbon with an identical diagonal on both sides.
export function sampleBankSurface(geometry,columns,side,x,z){
  const p=geometry.attributes.position,n=geometry.attributes.normal;
  const rows=p.count/columns,step=p.getZ(columns)-p.getZ(0);
  const row=clamp(Math.floor(z/step),0,rows-2),v=clamp((z-p.getZ(row*columns))/step);
  const left=row*columns,right=left+columns;
  const at=i=>side*mix(p.getX(left+i),p.getX(right+i),v);
  const target=side*x;
  if(target<at(0)||target>at(columns-1))return null;
  let col=0;
  while(col<columns-2&&target>at(col+1))col++;
  const a=left+col,b=right+col;
  // Exact triangle barycentrics, even when the two row widths differ
  // (e.g. floating-point quantization at very large downstream distances).
  const ax=side*p.getX(a),a1x=side*p.getX(a+1),bx=side*p.getX(b),b1x=side*p.getX(b+1);
  const diagonal=mix(a1x,bx,v);
  let ids,weights;
  if(target<=diagonal){
    const w=clamp((target-mix(ax,bx,v))/Math.max(1e-9,a1x-ax),0,1-v);
    ids=[a,b,a+1];weights=[1-v-w,v,w];
  }else{
    const w=clamp((target-diagonal)/Math.max(1e-9,b1x-bx),0,v);
    ids=[a+1,b,b+1];weights=[1-v,v-w,w];
  }
  let y=0,nx=0,ny=0,nz=0;
  for(let k=0;k<3;k++){
    const i=ids[k],w=weights[k];y+=p.getY(i)*w;nx+=n.getX(i)*w;ny+=n.getY(i)*w;nz+=n.getZ(i)*w;
  }
  return {y,normal:new THREE.Vector3(nx,ny,nz).normalize()};
}

// All assets have a local ground contact at y=0, with a small buried portion
// for stones and wood. Vertex color is linear, then multiplied by the biome tint.
function sculptedPebble(seed,detail=0){
  const g=new THREE.IcosahedronGeometry(1,detail),p=g.attributes.position,colors=[];
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const wave=Math.sin(x*9.1+z*4.7+seed)*Math.cos(z*7.2-y*3.1+seed);
    const r=1+.13*wave+.065*Math.sin(y*11+x*5+seed);
    p.setXYZ(i,x*.56*r,.13+y*.32*r,z*.48*r);
    const band=.82+.12*Math.sin(y*11+x*2+z*3+seed)+.08*wave;
    const buried=.73+.27*smooth(-.85,.38,y),oxide=.5+.5*Math.sin(x*7+z*4+seed);
    colors.push(band*buried*(.94+.10*oxide),band*buried,band*buried*(1.04-.09*oxide));
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();g.computeBoundingSphere();g.name='Water-worn angular pebble';
  return g;
}
function builder(name){
  const p=[],c=[];
  return {
    tri(a,b,d,shade,tint=[1,1,1]){
      p.push(...a,...b,...d);
      for(let i=0;i<3;i++)c.push(shade*tint[0],shade*tint[1],shade*tint[2]);
    },
    append(g,x,y,z,sx,sy,sz,angle){
      const pos=g.attributes.position,col=g.attributes.color,cs=Math.cos(angle),sn=Math.sin(angle);
      for(let i=0;i<pos.count;i++){
        const px=pos.getX(i)*sx,pz=pos.getZ(i)*sz;
        p.push(x+px*cs+pz*sn,y+pos.getY(i)*sy,z-px*sn+pz*cs);
        c.push(col.getX(i),col.getY(i),col.getZ(i));
      }
    },
    finish(){
      const g=new THREE.BufferGeometry();g.name=name;
      g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
      g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));
      g.computeVertexNormals();g.computeBoundingSphere();return g;
    }
  };
}
function gravelGeometry(){
  const b=builder('Alluvial pebble clusters'),rng=random(1746),stones=[sculptedPebble(11),sculptedPebble(92),sculptedPebble(173)];
  for(let i=0;i<7;i++){
    const angle=i*2.399+rng()*.45,r=i===0?0:.20+rng()*.30,s=.13+rng()*.22;
    b.append(stones[i%3],Math.cos(angle)*r,0,Math.sin(angle)*r,s,s*(.65+rng()*.5),s,rng()*TAU);
  }
  stones.forEach(g=>g.dispose());return b.finish();
}
function leaf(b,x,y,z,angle,length,width,rise,shade,tint){
  const dx=Math.cos(angle),dz=Math.sin(angle);
  const at=(t,w,h)=>[x+dx*length*t-dz*w,y+h,z+dz*length*t+dx*w];
  const base=at(0,0,0),left=at(.46,width,rise*.55),tip=at(1,0,rise),right=at(.53,-width,rise*.45),ridge=at(.51,0,rise*.78+.008);
  b.tri(base,left,ridge,shade*.86,tint);b.tri(left,tip,ridge,shade,tint);
  b.tri(tip,right,ridge,shade*.94,tint);b.tri(right,base,ridge,shade*.76,tint);
}
function litterGeometry(){
  const b=builder('Leaf litter and pine needles'),rng=random(91373);
  for(let i=0;i<16;i++){
    const angle=rng()*TAU,r=Math.sqrt(rng())*.54;
    const needle=i%3!==0;
    leaf(b,Math.cos(angle)*r,.012+rng()*.018,Math.sin(angle)*r,rng()*TAU,
      needle?.10+rng()*.14:.14+rng()*.14,needle?.009:.035+rng()*.025,.008+rng()*.026,.62+rng()*.41,
      i%4===0?[1,.85,.61]:[1,.93,.79]);
  }
  return b.finish();
}
function mossGeometry(){
  const b=builder('Moss and low broadleaf ground cover'),rng=random(66281);
  for(let i=0;i<6;i++){
    const a=i*2.399,r=i===0?0:.14+rng()*.28,x=Math.cos(a)*r,z=Math.sin(a)*r;
    for(let j=0;j<5;j++)leaf(b,x,.01,z,j*TAU/5+rng()*.7,.14+rng()*.11,.035+rng()*.022,.05+rng()*.11,.63+rng()*.48,[.91,1,.77]);
  }
  // Narrow grass blades emerge irregularly among the moss and low leaves.
  for(let i=0;i<9;i++){
    const a=rng()*TAU,dx=Math.cos(a),dz=Math.sin(a),r=rng()*.24,x=dx*r,z=dz*r;
    const h=.13+rng()*.21,w=.009+rng()*.010,bend=.035+rng()*.10;
    const baseL=[x-dz*w,.005,z+dx*w],baseR=[x+dz*w,.005,z-dx*w];
    const midL=[x+dx*bend*.3-dz*w*.6,h*.56,z+dz*bend*.3+dx*w*.6];
    const midR=[x+dx*bend*.3+dz*w*.6,h*.56,z+dz*bend*.3-dx*w*.6];
    const tip=[x+dx*bend,h,z+dz*bend],tone=.65+rng()*.26;
    b.tri(baseL,baseR,midL,tone,[.72,.94,.52]);b.tri(baseR,midR,midL,tone*.91,[.72,.94,.52]);
    b.tri(midL,midR,tip,tone*1.22,[.86,1,.68]);
  }
  return b.finish();
}
// Irregular six-sided bark rings along a gently crooked main axis and two
// broken branches; pale end grain is part of the mesh rather than a decal.
function branch(b,a,end,r0,r1,seed){
  const rng=random(seed),origin=new THREE.Vector3(...a),tip=new THREE.Vector3(...end),axis=tip.clone().sub(origin).normalize();
  const u=new THREE.Vector3().crossVectors(axis,new THREE.Vector3(0,1,0)).normalize();
  const v=new THREE.Vector3().crossVectors(axis,u);
  const rings=[],sides=7;
  for(let j=0;j<4;j++){
    const t=j/3,center=origin.clone().lerp(tip,t);
    center.y+=Math.sin(t*Math.PI)*r0*.36;
    const ring=[];
    for(let i=0;i<sides;i++){
      const angle=i*TAU/sides,r=mix(r0,r1,t)*(.82+rng()*.36);
      ring.push(center.clone().addScaledVector(u,Math.cos(angle)*r).addScaledVector(v,Math.sin(angle)*r).toArray());
    }
    rings.push(ring);
  }
  for(let j=0;j<3;j++)for(let i=0;i<sides;i++){
    const next=(i+1)%sides,shade=.65+rng()*.33;
    b.tri(rings[j][i],rings[j][next],rings[j+1][i],shade,[.83,.70,.55]);
    b.tri(rings[j][next],rings[j+1][next],rings[j+1][i],shade,[.83,.70,.55]);
  }
  for(let i=0;i<sides;i++){
    const next=(i+1)%sides;
    b.tri(tip.toArray(),rings[3][next],rings[3][i],.93,[1.35,1.16,.80]);
    b.tri(origin.toArray(),rings[0][i],rings[0][next],.87,[1.22,1.02,.73]);
  }
}
function woodGeometry(){
  const b=builder('Weathered driftwood and broken branches');
  branch(b,[-.76,.045,-.04],[.77,.09,.05],.09,.045,581);
  branch(b,[-.18,.075,0],[.10,.14,.35],.042,.013,662);
  branch(b,[.35,.085,.025],[.55,.20,-.23],.036,.012,890);
  return b.finish();
}
function flowersGeometry(){
  const b=builder('Subtle alpine wildflower sprigs'),rng=random(904);
  for(let i=0;i<4;i++){
    const a=i*2.399,r=.08+rng()*.15,x=Math.cos(a)*r,z=Math.sin(a)*r,h=.18+rng()*.18,w=.012;
    for(let j=0;j<2;j++){
      const angle=j*Math.PI/2,dx=Math.cos(angle)*w,dz=Math.sin(angle)*w;
      b.tri([x-dx,0,z-dz],[x+dx,0,z+dz],[x,h,z],.76,[.45,.69,.32]);
    }
    leaf(b,x,.05,z,a,.12,.032,.06,.87,[.49,.75,.35]);
    for(let j=0;j<5;j++){
      const angle=j*TAU/5,dx=Math.cos(angle),dz=Math.sin(angle);
      b.tri([x,h,z],[x+dx*.066-dz*.022,h+.012,z+dz*.066+dx*.022],[x+dx*.066+dz*.022,h+.018,z+dz*.066-dx*.022],.93,[1,.91,.65]);
    }
  }
  return b.finish();
}
export const GROUND_SCATTER=Object.freeze({
  gravel:{count:56,patches:8,min:.65,max:6,scale:[.75,1.75],padding:0,fine:true},
  cobble:{count:21,patches:6,min:1.3,max:8,scale:[.24,.71],padding:.35,fine:false},
  litter:{count:56,patches:7,min:4,max:21,scale:[.60,1.34],padding:0,fine:true},
  moss:{count:42,patches:6,min:2.5,max:17,scale:[.58,1.35],padding:0,fine:true},
  wood:{count:5,patches:4,min:3,max:17,scale:[.68,1.5],padding:1,fine:false},
  flowers:{count:8,patches:3,min:4,max:13,scale:[.62,1.1],padding:.2,fine:true}
});
const COLORS=[
  {gravel:'#92978c',cobble:'#89938b',litter:'#87734d',moss:'#537845',wood:'#887255',flowers:'#f0e1bb'},
  {gravel:'#87969a',cobble:'#78898e',litter:'#746e53',moss:'#50775d',wood:'#81776a',flowers:'#e5e6c6'},
  {gravel:'#aaa08b',cobble:'#9b927e',litter:'#ab8650',moss:'#777b3c',wood:'#9b7953',flowers:'#e9c879'}
];
export function groundScatterLayout(index,side,biome,chunkSize=36){
  const layout=[];
  for(const [kind,spec] of Object.entries(GROUND_SCATTER)){
    const rng=random(Math.imul(index+90813,71611)^Math.imul(side,9137)^Math.imul([...kind].reduce((h,c)=>Math.imul(h,31)+c.charCodeAt(0),0),4177));
    const patches=Array.from({length:spec.patches},()=>({z:rng()*chunkSize,d:mix(spec.min,spec.max,kind==='gravel'?rng()**2:rng())}));
    for(let i=0;i<spec.count;i++){
      const patch=patches[i%patches.length];
      const zz=patch.z+(rng()+rng()-1)*5.5,offset=patch.d+(rng()+rng()-1)*2.7;
      const size=mix(...spec.scale,rng()**(kind==='cobble'?1.7:1));
      const rotation=rng()*TAU,rank=rng(),variation=.78+rng()*.34,stretch=.80+rng()*.44;
      if(zz<0||zz>=chunkSize||offset<spec.min||offset>spec.max)continue;
      layout.push({kind,zz,offset,size,rotation,rank,variation,stretch,hex:COLORS[biome][kind]});
    }
  }
  return layout;
}
export function groundDensity(quality,delta,fine){
  const q=quality==='low'?.30:quality==='balanced'?.65:1;
  const d=fine?(delta<=1?1:delta===2?.72:delta===3?.38:delta===4?.14:0):(delta<=3?1:delta<=5?.65:.30);
  return q*d;
}
// Fine directional bark and exposed end grain use local coordinates, so the
// grain turns with the branch. Derivative filtering reduces distant shimmer.
export function attachWoodGrain(material){
  if(material.userData.woodGrain)return material;
  const original=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.vertexShader='varying vec3 vBarkLocal;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vBarkLocal=position;');
    shader.fragmentShader='varying vec3 vBarkLocal;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',[
      '#include <color_fragment>',
      'vec3 barkN=abs(cross(dFdx(vBarkLocal),dFdy(vBarkLocal)));',
      'float barkEnd=smoothstep(.75,.97,barkN.x/max(length(barkN),1e-8));',
      'float barkPhase=(vBarkLocal.y+vBarkLocal.z*.83)*186.0+sin(vBarkLocal.x*9.0)*2.2+sin(vBarkLocal.x*23.0)*.5;',
      'float barkFade=1.0-smoothstep(.75,3.0,fwidth(barkPhase));',
      'float barkRidges=pow(max(0.0,sin(barkPhase)),3.0)*barkFade;',
      'float barkRing=length(vBarkLocal.yz-vec2(.065,0.0))*170.0;',
      'float barkRings=(.5+.5*sin(barkRing))*(1.0-smoothstep(.75,3.0,fwidth(barkRing)));',
      'diffuseColor.rgb*=mix(1.10-barkRidges*.46,1.12-barkRings*.27,barkEnd);'
    ].join('\n'));
  };
  material.customProgramCacheKey=()=>key+'|wood-grain-v1';
  material.userData.woodGrain=true;material.needsUpdate=true;return material;
}

export class GroundDetails{
  constructor(bedTexture=null){
    this.texture=createGroundDetailTexture();this.ownsBedTexture=!bedTexture;this.bedTexture=bedTexture||createBedTexture();this.litterTexture=createForestLitterTexture();
    this.pebble=sculptedPebble(561,0);
    this.geometries={gravel:gravelGeometry(),cobble:sculptedPebble(81,1),litter:litterGeometry(),moss:mossGeometry(),wood:woodGeometry(),flowers:flowersGeometry()};
    this.mineral=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.61,metalness:0});
    this.organic=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.92,side:THREE.DoubleSide});
    this.wood=attachWoodGrain(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.91,side:THREE.DoubleSide}));
    this.materials=[this.mineral,this.organic,this.wood];
  }
  populate(group,index,biome,quality,chunkSize,columns,banks,shoreline,clearing,blocked=()=>false){
    const lists=Object.fromEntries(Object.keys(GROUND_SCATTER).map(kind=>[kind,[]]));
    const start=index*chunkSize;
    for(const {side,geometry} of banks)for(const item of groundScatterLayout(index,side,biome,chunkSize)){
      const spec=GROUND_SCATTER[item.kind],z=start+item.zz,x=shoreline(z,side)+side*item.offset;
      // Quality is a fixed rank threshold, never a prefix of the surviving
      // count: removing a clearing cannot promote unrelated instances.
      const padding=item.kind==='wood'?item.size*.53:item.kind==='cobble'?item.size*.35:.08;
      if(item.rank>groundDensity(quality,0,spec.fine)||clearing(x,z,side,spec.padding)||blocked(x,z,side,padding))continue;
      const surface=sampleBankSurface(geometry,columns,side,x,item.zz);
      if(!surface||surface.normal.y<.64)continue;
      if(item.kind==='wood'){
        // Reject rigid logs spanning a depression or abrupt slope change.
        // The full endpoint check keeps fallen wood grounded, not floating.
        let conforms=true;
        for(const sign of [-1,1]){
          const dx=Math.cos(item.rotation)*item.size*item.stretch*.72*sign,dz=-Math.sin(item.rotation)*item.size*item.stretch*.72*sign;
          const end=item.zz+dz;
          const s=end>=0&&end<=chunkSize?sampleBankSurface(geometry,columns,side,x+dx,end):null;
          const plane=surface.y-(surface.normal.x*dx+surface.normal.z*dz)/Math.max(.2,surface.normal.y);
          if(!s||Math.abs(s.y-plane)>.14||blocked(x+dx,z+dz,side,.12)||clearing(x+dx,z+dz,side,.2)){conforms=false;break;}
        }
        if(!conforms)continue;
      }
      lists[item.kind].push({...item,x,y:surface.y,normal:surface.normal});
    }
    const up=new THREE.Vector3(0,1,0),position=new THREE.Vector3(),scale=new THREE.Vector3(),normal=new THREE.Vector3(),tilt=new THREE.Quaternion(),yaw=new THREE.Quaternion(),matrix=new THREE.Matrix4(),color=new THREE.Color();
    for(const [kind,list] of Object.entries(lists)){
      if(!list.length)continue;
      list.sort((a,b)=>a.rank-b.rank);
      const mineral=kind==='gravel'||kind==='cobble',g=this.geometries[kind];
      const mesh=new THREE.InstancedMesh(g,mineral?this.mineral:kind==='wood'?this.wood:this.organic,list.length);
      mesh.name=g.name;mesh.userData.groundScatter=kind;mesh.userData.detailRanks=list.map(item=>item.rank);
      for(let i=0;i<list.length;i++){
        const a=list[i];
        position.set(a.x,a.y+(kind==='litter'?.018:kind==='wood'?.012:0),a.zz);
        scale.set(a.size*a.stretch,a.size,a.size/a.stretch);
        normal.copy(a.normal).lerp(up,kind==='flowers'||kind==='moss'?.52:0).normalize();
        tilt.setFromUnitVectors(up,normal);yaw.setFromAxisAngle(up,a.rotation);tilt.multiply(yaw);
        matrix.compose(position,tilt,scale);mesh.setMatrixAt(i,matrix);
        mesh.setColorAt(i,color.set(a.hex).multiplyScalar(a.variation));
      }
      mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;
      mesh.receiveShadow=true;mesh.castShadow=false;
      mesh.computeBoundingSphere();group.add(mesh);
    }
  }
  updateMesh(mesh,quality,delta){
    const kind=mesh.userData.groundScatter;
    if(!kind)return;
    const ranks=mesh.userData.detailRanks,limit=groundDensity(quality,delta,GROUND_SCATTER[kind].fine);
    let count=0;
    while(count<ranks.length&&ranks[count]<=limit)count++;
    mesh.count=count;mesh.visible=count>0;
  }
  dispose(){
    this.texture.dispose();this.litterTexture.dispose();if(this.ownsBedTexture)this.bedTexture.dispose();this.pebble.dispose();
    for(const g of Object.values(this.geometries))g.dispose();
    for(const m of this.materials)m.dispose();
  }
}
