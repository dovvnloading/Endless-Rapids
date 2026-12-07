import * as THREE from 'three';
import { random } from '../game/river.js';

const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t,byte=v=>Math.round(clamp(v)*255);
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
function noise(seed,n){
  const rng=random(seed),table=Float32Array.from({length:n*n},rng),mask=n-1;
  return (u,v)=>{
    const x=u*n,y=v*n,i=Math.floor(x),j=Math.floor(y),a=smooth(0,1,x-i),b=smooth(0,1,y-j);
    const x0=i&mask,x1=(i+1)&mask,y0=(j&mask)*n,y1=((j+1)&mask)*n;
    return mix(mix(table[y0+x0],table[y0+x1],a),mix(table[y1+x0],table[y1+x1],a),b);
  };
}

/** Procedural macro photograph substitute in linear reflectance.
 * RGB: layered humus, folded deciduous fragments and conifer needles.
 * A: shallow contact/relief. Every stamp wraps at the tile boundary.
 * One tile spans approximately 1.68m in the terrain shader. */
export function createForestLitterTexture(size=512){
  if(!Number.isInteger(size)||size<64||size>1024||(size&(size-1)))throw new RangeError('Forest litter resolution must be a power of two (64–1024)');
  const data=new Uint8Array(size*size*4),mask=size-1,rng=random(178291);
  const large=noise(421,8),soil=noise(5917,32),fine=noise(12291,128);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size,v=(y+.5)/size,a=large(u,v),b=soil(u,v),c=fine(u,v);
    const grain=.65+.36*a+.25*b+.19*c,k=(y*size+x)*4;
    data[k]=byte(.087*grain);data[k+1]=byte(.050*grain);data[k+2]=byte(.025*grain);
    data[k+3]=byte(.08+.13*b+.045*c);
  }
  function stamp(cx,cy,length,width,angle,type,tone,curve){
    const cs=Math.cos(angle),sn=Math.sin(angle),hl=length*.5,hw=width*.5;
    const radius=Math.ceil(hl+hw+2),leaf=type==='leaf',needle=type==='needle';
    for(let y=Math.floor(cy)-radius;y<=Math.floor(cy)+radius;y++)for(let x=Math.floor(cx)-radius;x<=Math.floor(cx)+radius;x++){
      const dx=x+.5-cx,dy=y+.5-cy,p=(dx*cs+dy*sn)/hl;
      if(Math.abs(p)>1.06)continue;
      const q=-dx*sn+dy*cs-curve*hw*p*p;
      const shape=leaf?Math.pow(Math.max(0,1-Math.pow(Math.abs(p),1.25)),.64)*(.94+.06*Math.cos(p*37)):
        Math.max(.10,1-Math.pow(Math.abs(p),needle?7:3))*.96;
      const edge=hw*shape-Math.abs(q),alpha=smooth(-.66,.65,edge)*smooth(1.05,.91,Math.abs(p));
      if(alpha<.012)continue;
      const k=(((y&mask)*size)+(x&mask))*4;
      const ridge=1-smooth(.0,leaf?.21:.42,Math.abs(q)/Math.max(.4,hw));
      const vein=leaf?Math.max(ridge*.84,(1-smooth(.03,.16,Math.abs(Math.sin(p*29-Math.abs(q/hw)*3))))*.32):ridge*.55;
      const folded=.72+.24*smooth(-hw,hw,q)+.14*vein+.12*Math.cos(p*8+tone*TAU);
      // Desaturated tawny fragments, dark wet needles and woody splinters.
      const base=leaf?[.14+.17*tone,.069+.095*tone,.024+.054*tone]:
        needle?[.12+.15*tone,.067+.071*tone,.027+.036*tone]:[.115+.105*tone,.063+.075*tone,.031+.036*tone];
      const contact=1-.24*(1-smooth(-.62,.4,edge));
      for(let c=0;c<3;c++)data[k+c]=Math.round(mix(data[k+c]*contact,byte(base[c]*folded),alpha));
      const height=(leaf?.28:.19)+.30*shape+.10*ridge+.06*tone;
      data[k+3]=Math.round(mix(data[k+3],byte(height),alpha));
    }
  }
  const TAU=Math.PI*2,unit=size/512;
  // First lay darker fragmented leaves, then overlapping fine needles,
  // then a sparse assortment of lighter broadleaf fragments and twigs.
  for(const [type,count,minL,maxL,minW,maxW] of [
    ['leaf',390,8,23,3.8,11],['needle',1780,7,25,1.0,2.5],
    ['leaf',220,10,28,5,13],['twig',78,11,31,1.7,4.1],
  ]){
    for(let i=0;i<count;i++){
      const x=rng()*size,y=rng()*size,length=mix(minL,maxL,rng())*unit,width=mix(minW,maxW,rng())*unit;
      const angle=rng()*TAU,tone=rng(),curve=(rng()-.5)*.75;
      stamp(x,y,Math.max(.85,length),Math.max(.66,width),angle,type,tone,curve);
    }
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.name='Layered pine needles, deciduous fragments and humus';
  texture.colorSpace=THREE.NoColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.anisotropy=4;texture.needsUpdate=true;return texture;
}
