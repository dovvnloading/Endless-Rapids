import * as THREE from 'three';
import { random } from '../game/river.js';

const SIZE=512, clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const byte=x=>Math.round(clamp(x)*255);
function noise(seed,period){
  const rng=random(seed),values=Float32Array.from({length:period*period},rng);
  const mask=period-1;
  return (u,v)=>{
    const x=u*period,y=v*period,i=Math.floor(x),j=Math.floor(y);
    let a=x-i,b=y-j;a=a*a*(3-2*a);b=b*b*(3-2*b);
    const x0=i&mask,x1=(i+1)&mask,y0=(j&mask)*period,y1=((j+1)&mask)*period;
    return mix(mix(values[y0+x0],values[y0+x1],a),mix(values[y1+x0],values[y1+x1],a),b);
  };
}
function cells(seed,period){
  const rng=random(seed),points=Array.from({length:period*period},()=>[.15+rng()*.70,.15+rng()*.70,rng()]);
  const mask=period-1;
  return (u,v)=>{
    const x=u*period,y=v*period,ix=Math.floor(x),iy=Math.floor(y);
    let a=99,b=99,tone=0,dx=0,dy=0;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const cx=ix+i,cy=iy+j,p=points[(cy&mask)*period+(cx&mask)],px=x-cx-p[0],py=y-cy-p[1],d=px*px+py*py;
      if(d<a){b=a;a=d;tone=p[2];dx=px;dy=py;}else if(d<b)b=d;
    }
    return [Math.sqrt(a),Math.sqrt(b)-Math.sqrt(a),tone,dx,dy];
  };
}
function texture(data,name,colorSpace=THREE.NoColorSpace){
  const t=new THREE.DataTexture(data,SIZE,SIZE,THREE.RGBAFormat);
  t.name=name;t.colorSpace=colorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;
  return t;
}
// RG: wavelet slopes. B: warped cellular foam filaments. A: turbulence.
// Independent wavelengths, seeded and periodic; no runtime file requests.
export function createFlowTexture(){
  const n0=noise(72315,8),n1=noise(91043,16),n2=noise(6371,32),n3=noise(36531,64),n4=noise(84567,128);
  const cell=cells(41891,16),micro=cells(28911,32);
  const h=(u,v)=>.50*n1(u,v)+.25*n2(u,v)+.15*n3(u,v)+.10*n4(u,v);
  const data=new Uint8Array(SIZE*SIZE*4),e=1/SIZE;
  for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){
    const u=x/SIZE,v=y/SIZE,i=(y*SIZE+x)*4;
    const dx=(h(u+e,v)-h(u-e,v))/(e*2),dy=(h(u,v+e)-h(u,v-e))/(e*2);
    const wx=u+(n0(u,v)-.5)*.13+(n2(u,v)-.5)*.032+(n3(u,v)-.5)*.012;
    const wy=v+(n1(u+.31,v+.17)-.5)*.11+(n3(u+.13,v)-.5)*.018;
    const [d,gap]=cell(wx,wy),[md,mgap]=micro(wx+.017,wy-.013);
    // Foam strands accumulate along distorted cell boundaries, with perforated
    // interiors and fine bubbles. The shader decides where aeration exists.
    // Variable-width interrupted films, fine bubbles and soft aerated
    // clusters replace the continuous high-contrast polygon outlines.
    const erosion=smooth(.25,.68,n2(wx+.13,wy)*.57+n3(wx,wy)*.43);
    const film=(1-smooth(.018,.17,gap))*(.28+.72*erosion);
    const bubbles=(1-smooth(.025,.12,mgap))*(.38+.62*n4(u,v));
    const froth=smooth(.42,.75,n1(wx,wy)*.40+n3(wx,wy)*.60)*(1-smooth(.22,.72,md));
    const filament=clamp(film*.58+bubbles*.27+froth*.55);
    const turbulence=.46*n0(u,v)+.31*n1(u+.23,v)+.16*n2(u,v)+.07*n3(u,v);
    data[i]=byte(.5+dx*.036);data[i+1]=byte(.5+dy*.036);
    data[i+2]=byte(filament);data[i+3]=byte(turbulence*.84+(1-smooth(.20,.64,Math.min(d,md)))*.16);
  }
  return texture(data,'Periodic river wavelets and cellular foam');
}
// Gravel, rounded pebbles and dark sediment, in linear reflectance. The bed
// is evaluated at a refracted world-space hit, not overlaid on the water.
export function createBedTexture(){
  const pebble=cells(63919,32),small=cells(19557,64),n0=noise(66131,8),n1=noise(17691,32),n2=noise(62891,128),rng=random(77115);
  const data=new Uint8Array(SIZE*SIZE*4);
  for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){
    const u=x/SIZE,v=y/SIZE,i=(y*SIZE+x)*4;
    const wu=u+(n0(u,v)-.5)*.032,wv=v+(n1(u,v)-.5)*.009;
    const [d,gap,tone,dx,dy]=pebble(wu,wv),[sd,sgap,st]=small(wu+.13,wv+.07);
    const mask=smooth(.018,.092,gap)*(1-smooth(.57,.81,d));
    const grain=.75+n2(u,v)*.35+rng()*.10;
    const rounded=clamp(.70-.33*dx+.39*dy+.22*(1-d),.44,1.15);
    const rock=(.16+tone*.21)*rounded*grain;
    const gravel=(.095+st*.115)*smooth(.009,.09,sgap)*(1-smooth(.45,.80,sd))+.058;
    const base=mix(gravel,rock,mask),mineral=n0(u,v);
    data[i]=byte(base*(.86+mineral*.22));data[i+1]=byte(base*(.90+mineral*.14));data[i+2]=byte(base*(.78+mineral*.13));data[i+3]=byte(mask);
  }
  return texture(data,'Rounded submerged river gravel');
}
