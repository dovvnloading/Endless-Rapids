import * as THREE from 'three';

// A single locally baked, seamless hydraulic atlas shared by the GPU surface,
// CPU boat buoyancy, foam, and breaking-crest placement. 0.5 m longitudinal
// texels capture localized wave packets without per-pixel Voronoi loops.
export const HYDRAULIC_WIDTH=256;
export const HYDRAULIC_HEIGHT=1024;
export const HYDRAULIC_SPAN_X=48;
export const HYDRAULIC_SPAN_Z=512;
const CELL_SIZE=8, CELL_COUNT=HYDRAULIC_SPAN_Z/CELL_SIZE;
const TAU=Math.PI*2;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const mix=(a,b,t)=>a+(b-a)*t;
const frac=x=>x-Math.floor(x);
const hash=(id,salt)=>frac(Math.sin(id*127.1+salt*311.7)*43758.5453123);
const wrap=(n,size)=>(n%size+size)%size;
let sharedData;

function packet(cell,lane){
  const id=wrap(cell,CELL_COUNT),seed=id*2+lane;
  const cx=(hash(seed,4)*2-1)*14.2;
  const cz=cell*CELL_SIZE+(.9+hash(seed,6)*5.8)+(lane===1?1.2:0);
  return {
    cx,cz,
    spread:1.65+hash(seed,7)*3.1,
    length:.55+hash(seed,8)*.65,
    tilt:(hash(seed,9)-.5)*.75,
    arc:(hash(seed,10)-.5)*.55,
    amplitude:.17+hash(seed,11)*.23,
    phase:hash(seed,12)*TAU,
    frequency:1.6+hash(seed,13)*1.8,
  };
}
const packetCache=Array.from({length:CELL_COUNT*2},(_,i)=>packet(Math.floor(i/2),i%2));
function fieldAt(u,z){
  let elevation=0,foam=0;
  const cell=Math.floor(z/CELL_SIZE);
  for(let k=-1;k<=1;k++)for(let lane=0;lane<2;lane++){
    const cellId=cell+k,wrapId=wrap(cellId,CELL_COUNT);
    const p=packetCache[wrapId*2+lane];
    const dx=u-p.cx;
    const envelopeX=Math.exp(-dx*dx/(2*p.spread*p.spread));
    const crestZ=z-(p.cz+(cellId-wrapId)*CELL_SIZE)+p.tilt*dx+p.arc*Math.sin(dx*.74+p.phase);
    const g=Math.exp(-crestZ*crestZ/(2*p.length*p.length));
    const leeZ=crestZ-(1.0+p.length*.6);
    const lee=Math.exp(-leeZ*leeZ/(2*(p.length*1.8)**2));
    // Strong, rounded hydraulic jump followed by a lower-pressure trough.
    // Radial ripples break its lip into tiny nonuniform tongues.
    const modulation=.83+.17*Math.sin(dx*p.frequency+p.phase);
    const wave=(g-.37*lee)*envelopeX*modulation*p.amplitude;
    elevation+=wave;
    foam=Math.max(foam,g*envelopeX*modulation*(.85+.15*hash(cell+k,24)));
  }
  return [clamp(elevation,-.38,.38),clamp(foam)];
}
function generate(){
  const W=HYDRAULIC_WIDTH,H=HYDRAULIC_HEIGHT;
  const heights=new Float32Array(W*H),foam=new Float32Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const u=(x+.5)/W*HYDRAULIC_SPAN_X-HYDRAULIC_SPAN_X/2;
    const z=(y+.5)/H*HYDRAULIC_SPAN_Z;
    const i=y*W+x,[h,m]=fieldAt(u,z);heights[i]=h;foam[i]=m;
  }
  const data=new Uint8Array(W*H*4);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=y*W+x,k=i*4;
    const hx=(heights[y*W+wrap(x+1,W)]-heights[y*W+wrap(x-1,W)])*(W/(2*HYDRAULIC_SPAN_X));
    const hz=(heights[wrap(y+1,H)*W+x]-heights[wrap(y-1,H)*W+x])*(H/(2*HYDRAULIC_SPAN_Z));
    data[k]=Math.round(clamp(.5+heights[i]*1.1)*255);
    data[k+1]=Math.round(clamp(.5+hx*.42)*255);
    data[k+2]=Math.round(clamp(.5+hz*.42)*255);
    data[k+3]=Math.round(clamp(foam[i])*255);
  }
  return data;
}
export function hydraulicData(){return sharedData||(sharedData=generate());}
// CPU bilinear matches a normalized Uint8 texture with RepeatWrapping and
// LinearFilter (including its half-texel sampling convention).
function sampleChannel(u,z,channel){
  const x=frac(u/HYDRAULIC_SPAN_X+.5)*HYDRAULIC_WIDTH-.5;
  const y=frac(z/HYDRAULIC_SPAN_Z)*HYDRAULIC_HEIGHT-.5;
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const W=HYDRAULIC_WIDTH,H=HYDRAULIC_HEIGHT,data=hydraulicData();
  const at=(a,b)=>data[(wrap(b,H)*W+wrap(a,W))*4+channel]/255;
  return mix(mix(at(ix,iy),at(ix+1,iy),fx),mix(at(ix,iy+1),at(ix+1,iy+1),fx),fy);
}
export function hydraulicHeight(u,z){return (sampleChannel(u,z,0)-.5)/1.1;}
export function hydraulicFoam(u,z){return sampleChannel(u,z,3);}
export function createHydraulicTexture(){
  const tex=new THREE.DataTexture(hydraulicData(),HYDRAULIC_WIDTH,HYDRAULIC_HEIGHT,THREE.RGBAFormat);
  tex.name='Seeded 2D hydraulic wave packets and breakup';
  tex.colorSpace=THREE.NoColorSpace;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.magFilter=THREE.LinearFilter;
  tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;
  tex.anisotropy=4;
  tex.needsUpdate=true;
  return tex;
}
