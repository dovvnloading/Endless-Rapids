import * as THREE from 'three';
import { riverCenter, random } from '../game/river.js';
import { createWeatherUniforms, weatherGLSL } from './sky-weather.js';

export const MOUNTAIN_REGION=320;
export const MASSIF_X_STEP=10, MASSIF_Z_STEP=8, MASSIF_INNER=50, MASSIF_OUTER=1150;
const SUPPORT=1.52,TAU=Math.PI*2;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
function hash(x,z){
  let h=Math.imul(x|0,374761393)+Math.imul(z|0,668265263);
  h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;
}
function value(x,z){
  const i=Math.floor(x),j=Math.floor(z),u=smooth(0,1,x-i),v=smooth(0,1,z-j);
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}
function fbm(x,z){return value(x,z)*.57+value(x*2.03+11,z*2.03-7)*.28+value(x*4.07-16,z*4.07+13)*.15;}

// Keep the established primary peak positions and add independent, seeded
// satellite shoulders and a more remote skyline. Each massif has an oriented
// long axis, a distinct ridge architecture and a lee-side cirque.
export function mountainPeaks(index){
  const rng=random(Math.imul(index+71021,97231)),peaks=[];
  function add(cx,cz,radius,height,seed,kind){
    const r=random(seed),phase=r()*TAU,peakOffset=(r()-.5)*radius*.20;
    const heading=(r()-.5)*1.7,shape=Math.floor(r()*3);
    peaks.push({cx,cz,radius,height,phase,peakOffset,kind,shape,cs:Math.cos(heading),sn:Math.sin(heading),aspect:.79+r()*.31,erosion:.73+r()*.55});
  }
  for(const side of [-1,1]){
    const cz=index*MOUNTAIN_REGION+MOUNTAIN_REGION*.5+(rng()-.5)*110;
    const radius=140+rng()*70,cx=riverCenter(cz)+side*(radius+56+rng()*32);
    const height=105+rng()*85;
    add(cx,cz,radius,height,Math.floor(rng()*1e6),'front');
    const farZ=cz+90+(rng()-.5)*95,farRadius=235+rng()*95;
    const farX=riverCenter(farZ)+side*(farRadius+170+rng()*110);
    const farHeight=220+rng()*125;
    add(farX,farZ,farRadius,farHeight,Math.floor(rng()*1e6),'main');
    // A secondary crest shares the main massif's base, instead of another
    // identical cone. The separate stream leaves the original anchors fixed.
    const extra=random(Math.imul(index+91331,33811)^Math.imul(side,17191));
    const shoulderZ=farZ+(extra()<.5?-1:1)*(75+extra()*105);
    add(farX+side*((extra()-.55)*110),shoulderZ,farRadius*(.49+extra()*.20),
      farHeight*(.56+extra()*.25),Math.floor(extra()*1e6),'shoulder');
    const remoteZ=cz+(extra()-.5)*185,remoteRadius=275+extra()*105;
    const remoteX=riverCenter(remoteZ)+side*(740+extra()*135);
    add(remoteX,remoteZ,remoteRadius,300+extra()*115,Math.floor(extra()*1e6),'remote');
  }
  return peaks;
}
export function mountainRelief(x,z,p){
  const lx=x-p.cx-p.peakOffset,lz=z-p.cz;
  if(Math.abs(lx)>SUPPORT*p.radius||Math.abs(lz)>SUPPORT*p.radius)return 0;
  const u=(lx*p.cs+lz*p.sn)/p.radius,v=(-lx*p.sn+lz*p.cs)/(p.radius*p.aspect);
  const r=Math.hypot(u,v);
  if(r>=1.30)return 0;
  const a=Math.atan2(v,u),ph=p.phase;
  // Long spurs, shorter buttresses and unequal crest shapes. Preserve a
  // continuous support boundary; no individual intersecting mountain shells.
  const ribA=p.shape===0?3:p.shape===1?5:4,ribB=p.shape===2?11:8;
  const spine=1+.16*Math.sin(a*ribA+ph)+.095*Math.sin(a*ribB+r*4.2+ph*.7);
  const rWarp=r*spine;
  let y=Math.pow(Math.max(0,1-rWarp),p.shape===0?1.14:p.shape===1?1.60:1.36)*p.height;
  if(y<=0)return 0;
  // Incised branching avalanche gullies and a broad glacial cirque on one
  // side. Suppress erosion at the summit so ridges meet coherently.
  const drain=Math.pow(1-Math.abs(Math.sin(a*(ribA+2)+r*2.6+Math.sin(r*8.4+ph)*.57+ph)),3.1);
  const tributary=Math.pow(1-Math.abs(Math.sin(a*13-r*5.7+ph*.9)),5);
  const flank=smooth(.025,.19,r)*(1-smooth(.76,1.25,r));
  const cirque=Math.pow(Math.max(0,Math.cos(a-ph*.73)),7)*Math.exp(-Math.pow((r-.49)/.21,2));
  y-=Math.min(y*.38,p.height*flank*(drain*.092+tributary*.042+cirque*.072)*p.erosion);
  // The 8–10m terrain lattice resolves larger rock steps; sub-grid mineral
  // striation and windblown snow are handled separately by the material.
  const fracture=fbm(lx*.033+ph,lz*.033-ph)-.5;
  const broken=2*Math.abs(value(lx*.075+ph,lz*.075)-.5)-.38;
  y+=fracture*Math.min(25,y*.24)+broken*Math.min(8.5,y*.072);
  return Math.max(0,y)*(1-smooth(1.12,1.30,r));
}
export function mountainElevation(x,z,peaks){
  let sum=0;
  for(const p of peaks){const h=mountainRelief(x,z,p),cube=h*h*h;sum+=cube*cube;}
  const edge=Math.min(smooth(MASSIF_INNER,MASSIF_INNER+55,Math.abs(x)),1-smooth(MASSIF_OUTER-70,MASSIF_OUTER,Math.abs(x)));
  return Math.pow(sum,1/6)*edge-1.6;
}
function mountainPalette(x,z,y,ny,curvature,dx,dz){
  const distance=Math.abs(x-riverCenter(z)),remote=smooth(300,650,distance),height=y+1.6;
  const exposure=fbm(x*.020+31,z*.020-19),drainage=fbm(x*.052-63,z*.052+18);
  const altitude=height/mix(148,300,remote);
  const coldAspect=clamp(.5+.35*dx+.20*dz);
  const snowline=mix(83,145,remote)+(exposure-.5)*47-coldAspect*12;
  const snowHeight=smooth(snowline-12,snowline+30,height);
  const snowRetention=smooth(.28,.81,ny+clamp(curvature*.37,-.13,.16)+(drainage-.5)*.16);
  const couloir=smooth(.035,.23,curvature)*smooth(snowline-32,snowline+15,height)*smooth(.17,.61,ny);
  const snow=clamp(snowHeight*snowRetention+couloir*.30);
  const treeLine=mix(64,100,remote)+(exposure-.5)*27;
  const forest=(1-smooth(treeLine-19,treeLine+13,height))*smooth(.48,.91,ny)*smooth(.14,.63,drainage+.15)*(1-snow);
  const scree=clamp((1-forest)*(1-snow)*(smooth(.53,.92,ny)*.62+.32*smooth(.03,.22,curvature)));
  return [snow,forest,scree,clamp(altitude/1.25)];
}
const COLORS={
  nearStone:new THREE.Color('#536367'),farStone:new THREE.Color('#768b93'),
  nearSnow:new THREE.Color('#dce3dc'),farSnow:new THREE.Color('#d4e2e6'),
  nearForest:new THREE.Color('#355449'),farForest:new THREE.Color('#587575'),
  scree:new THREE.Color('#8b8a7d')
};
export function mountainRegionGeometry(index,side){
  const cols=(MASSIF_OUTER-MASSIF_INNER)/MASSIF_X_STEP,rows=MOUNTAIN_REGION/MASSIF_Z_STEP;
  const x0=side<0?-MASSIF_OUTER:MASSIF_INNER,z0=index*MOUNTAIN_REGION;
  // Peak radius and offset bounds fit in a three-region halo. All shared rows
  // and their central-difference normal samples see the same nonzero peaks.
  const peaks=[];
  for(let i=index-3;i<=index+3;i++)peaks.push(...mountainPeaks(i));
  const stride=cols+3,heights=new Float64Array(stride*(rows+3));
  for(let j=-1;j<=rows+1;j++){
    const z=z0+j*MASSIF_Z_STEP,active=peaks.filter(p=>Math.abs(z-p.cz)<=SUPPORT*p.radius);
    for(let i=-1;i<=cols+1;i++)heights[(j+1)*stride+i+1]=mountainElevation(x0+i*MASSIF_X_STEP,z,active);
  }
  const count=(rows+1)*(cols+1),positions=new Float32Array(count*3),normals=new Float32Array(count*3),colors=new Float32Array(count*3),surface=new Float32Array(count*4),indices=[];
  const stone=new THREE.Color(),snow=new THREE.Color(),forest=new THREE.Color(),c=new THREE.Color();
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const x=x0+i*MASSIF_X_STEP,z=z0+j*MASSIF_Z_STEP,k=(j+1)*stride+i+1,y=heights[k],n=j*(cols+1)+i;
    const dx=(heights[k+1]-heights[k-1])/(2*MASSIF_X_STEP),dz=(heights[k+stride]-heights[k-stride])/(2*MASSIF_Z_STEP),ny=1/Math.hypot(dx,1,dz);
    const curvature=(heights[k+1]+heights[k-1]-2*y)/MASSIF_X_STEP+(heights[k+stride]+heights[k-stride]-2*y)/MASSIF_Z_STEP;
    positions.set([x,y,z],n*3);normals.set([-dx*ny,ny,-dz*ny],n*3);
    const masks=mountainPalette(x,z,y,ny,curvature,dx,dz),[snowMask,forestMask,scree]=masks;
    surface.set(masks,n*4);
    const distant=smooth(280,650,Math.abs(x-riverCenter(z)));
    stone.copy(COLORS.nearStone).lerp(COLORS.farStone,distant);snow.copy(COLORS.nearSnow).lerp(COLORS.farSnow,distant);
    forest.copy(COLORS.nearForest).lerp(COLORS.farForest,distant);
    c.copy(stone).lerp(COLORS.scree,scree*.28).lerp(forest,forestMask*.93).lerp(snow,snowMask);
    const variation=.86+fbm(x*.078,z*.078)*.24;
    c.multiplyScalar(variation*(1-clamp(curvature*.12,0,.11)));
    colors.set([c.r,c.g,c.b],n*3);
    if(j<rows&&i<cols){const a=n,b=a+cols+1;indices.push(a,b,a+1,a+1,b,b+1);}
  }
  const geo=new THREE.BufferGeometry();
  geo.name='Eroded alpine massif / continuous ridge field';
  geo.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geo.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geo.setAttribute('massifSurface',new THREE.BufferAttribute(surface,4));
  geo.setIndex(indices);geo.computeBoundingSphere();return geo;
}

/** Periodic mineral, fractured cliff, snow and canopy detail channels.
 * A single linear-data texture is shared across all streamed mountain tiles. */
export function createMassifTexture(size=256){
  if(!Number.isInteger(size)||size<32||size>1024||(size&(size-1)))throw new RangeError('Massif texture resolution must be a power of two (32–1024)');
  const rng=random(86211),fields=[8,16,32,64,128].map(n=>({n,table:Float32Array.from({length:n*n},()=>rng())}));
  function sample(k,u,v){
    const {n,table}=fields[k],x=u*n,y=v*n,i=Math.floor(x),j=Math.floor(y),a=smooth(0,1,x-i),b=smooth(0,1,y-j),mask=n-1;
    return mix(mix(table[(j&mask)*n+(i&mask)],table[(j&mask)*n+((i+1)&mask)],a),
      mix(table[((j+1)&mask)*n+(i&mask)],table[((j+1)&mask)*n+((i+1)&mask)],a),b);
  }
  const data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size,v=(y+.5)/size,warp=(sample(0,u,v)-.5)*.09;
    const broad=sample(1,u+warp,v-warp),detail=sample(2,u+warp,v),fine=sample(4,u,v);
    const fracture=1-Math.abs(2*sample(3,u+warp,v-warp)-1);
    const snow=sample(1,u+.32,v+.14)*.55+sample(3,u,v+warp)*.45;
    const forest=sample(4,u,v)*.64+sample(2,u,v)*.36,k=(y*size+x)*4;
    for(const [j,a] of [broad*.48+detail*.31+fine*.21,fracture,snow,forest].entries())data[k+j]=Math.round(clamp(a)*255);
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.name='Massif mineral, snow drift and timberline detail';texture.colorSpace=THREE.NoColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.anisotropy=4;texture.needsUpdate=true;return texture;
}
export function attachMassifDetail(material,texture,quality={value:2},weatherUniforms=createWeatherUniforms(),sunDirection={value:new THREE.Vector3(-.4,.38,.835).normalize()}){
  if(material.userData.massifDetail)return material;
  const original=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.uniforms.uMassifMap={value:texture};shader.uniforms.uMassifQuality=quality;
    Object.assign(shader.uniforms,weatherUniforms);shader.uniforms.uMassifSun=sunDirection;
    shader.vertexShader='attribute vec4 massifSurface;\nvarying vec4 vMassifSurface;\nvarying vec3 vMassifPosition;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vMassifSurface=massifSurface; vMassifPosition=(modelMatrix*vec4(position,1.0)).xyz;');
    shader.fragmentShader='uniform sampler2D uMassifMap;\nuniform float uMassifQuality;\nuniform vec3 uMassifSun;\nvarying vec4 vMassifSurface;\nvarying vec3 vMassifPosition;\n'+weatherGLSL+'\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',[
      '#include <color_fragment>',
      'vec3 mfP=vMassifPosition;',
      'vec4 mfBroad=texture2D(uMassifMap,vec2(mfP.x*.0041+mfP.z*.0013,mfP.z*.0037-mfP.y*.0031));',
      'vec4 mfFine=texture2D(uMassifMap,vec2(mfP.x*.019+mfP.z*.013,mfP.y*.031+mfP.z*.008));',
      'float mfSnow=clamp(vMassifSurface.r,0.0,1.0),mfForest=clamp(vMassifSurface.g,0.0,1.0),mfScree=vMassifSurface.b;',
      'float mfRock=max(0.0,1.0-mfSnow-mfForest);',
      // Oblique bedding and interrupted dark fracture lines on bare faces.
      'float mfPhase=mfP.y*.25+mfP.x*.044+mfP.z*.026+(mfBroad.r-.5)*5.4;',
      'float mfBand=(.5+.5*sin(mfPhase))*(1.0-smoothstep(.5,3.0,fwidth(mfPhase)));',
      'float mfCrack=smoothstep(.70,.94,mfFine.g)*smoothstep(.33,.73,mfBroad.r);',
      'vec3 mfStone=mix(vec3(.76,.87,1.02),vec3(1.21,1.13,.98),mfBroad.r)*(.84+.25*mfFine.r+.11*mfBand-.12*mfCrack);',
      'vec3 mfIce=mix(vec3(.73,.86,.97),vec3(1.08,1.06,1.00),mfFine.b)*(.91+.13*mfBroad.b);',
      'float mfCrowns=smoothstep(.24,.81,mfFine.a);',
      'vec3 mfTrees=mix(vec3(.63,.77,.76),vec3(1.12,1.19,1.06),mfCrowns)*(.83+.28*mfBroad.a);',
      'vec3 mfTint=mfStone*mfRock+mfIce*mfSnow+mfTrees*mfForest;',
      'diffuseColor.rgb*=mix(vec3(1.0),mfTint,.80);',
      'diffuseColor.rgb*=mix(1.0,.86+.28*mfFine.r,mfScree*.40);',
      'float mfRelief=(mfFine.g*.70+mfBand*.30)*mfRock*.75+mfFine.b*mfSnow*.14+mfFine.a*mfForest*.38;',
      'if(uWeatherEnabled>.5&&uMassifQuality>.5){',
      ' vec4 mfCloud=texture2D(uWeatherMap,weatherCoordinates(uMassifSun,mfP,false));',
      ' float mfShade=weatherOpacity(weatherBody(mfCloud))*.18;',
      ' diffuseColor.rgb*=mix(vec3(1.0),vec3(.83,.91,1.04),mfShade);',
      ' diffuseColor.rgb*=1.0-mfShade;',
      '}'
    ].join('\n'));
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(.95,.78,mfSnow*.55);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',[
      '#include <normal_fragment_maps>',
      'if(uMassifQuality>.5){',
      ' vec3 mfQx=dFdx(-vViewPosition),mfQy=dFdy(-vViewPosition);',
      ' vec3 mfR1=cross(mfQy,normal),mfR2=cross(normal,mfQx);',
      ' float mfDet=dot(mfQx,mfR1),mfHeight=mfRelief*.80;',
      ' vec3 mfGrad=sign(mfDet)*(dFdx(mfHeight)*mfR1+dFdy(mfHeight)*mfR2);',
      ' if(abs(mfDet)>1e-9)normal=normalize(abs(mfDet)*normal-mfGrad);',
      '}'
    ].join('\n'));
  };
  material.customProgramCacheKey=()=>key+'|massif-material-v2';material.userData.massifDetail=true;material.needsUpdate=true;return material;
}
