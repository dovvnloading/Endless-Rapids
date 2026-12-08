import * as THREE from 'three';
import { random } from '../game/river.js';

const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const byte=v=>Math.round(clamp(v)*255);
function lattice(seed,n){
  const rng=random(seed),table=Float32Array.from({length:n*n},()=>rng()),mask=n-1;
  return (u,v)=>{
    const x=u*n,y=v*n,i=Math.floor(x),j=Math.floor(y),a=smooth(0,1,x-i),b=smooth(0,1,y-j);
    return mix(mix(table[(j&mask)*n+(i&mask)],table[(j&mask)*n+((i+1)&mask)],a),
      mix(table[((j+1)&mask)*n+(i&mask)],table[((j+1)&mask)*n+((i+1)&mask)],a),b);
  };
}
function puffs(seed,n){
  const rng=random(seed),cells=Array.from({length:n*n},()=>[.18+rng()*.64,.18+rng()*.64,.46+rng()*.24,.66+rng()*.34]),mask=n-1;
  return (u,v)=>{
    const x=u*n,y=v*n,ix=Math.floor(x),iy=Math.floor(y);
    let a=0,b=0;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const cx=ix+i,cy=iy+j,[px,py,r,h]=cells[(cy&mask)*n+(cx&mask)];
      const dx=x-cx-px,dy=y-cy-py,d=Math.hypot(dx,dy);
      const body=(1-smooth(r*.25,r*1.40,d))*h;
      if(body>a){b=a;a=body;}else b=Math.max(b,body);
    }
    return clamp(a+b*.34);
  };
}
/** A periodic weather field in linear RGBA:
 * R cloud body, G column density, B fibrous high cirrus, A eroded edges.
 * Several bands and wrapped puffs create irregular cloud masses without
 * raymarching or a downloaded sky panorama.
 */
export function createWeatherTexture(size=512){
  if(!Number.isInteger(size)||size<64||size>1024||(size&(size-1)))throw new RangeError('Weather texture resolution must be a power of two (64–1024)');
  const n0=lattice(76182,4),n1=lattice(17383,8),n2=lattice(91937,16),n3=lattice(8114,32),n4=lattice(11837,64),n5=lattice(61358,128);
  const billows=puffs(92813,16),data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size,v=(y+.5)/size;
    const wx=u+(n0(u,v)-.5)*.16+(n2(u,v)-.5)*.022,wy=v+(n0(u+.31,v+.67)-.5)*.13;
    const synoptic=n0(u,v)*.38+n1(wx,wy)*.62;
    const fbm=n1(wx,wy)*.39+n2(wx,wy)*.30+n3(wx,wy)*.17+n4(wx,wy)*.09+n5(wx,wy)*.05;
    const puff=billows(wx,wy);
    const body=clamp(fbm*.50+puff*.31+synoptic*.19);
    const column=clamp(body*.66+synoptic*.24+puff*.10);
    // Integer-period stretching and shear keep the directional cirrus tile
    // seamless, including when wind carries a filament through an edge.
    const cu=u,cv=v+(n1(u+.13,v+.37)-.5)*.027;
    const fiber=n1(cu*2,cv*7)*.57+n3(cu*2,cv*11)*.28+n4(cu,cv*12)*.15;
    const cirrus=clamp(fiber*.73+n0(u+.17,v+.49)*.27);
    const edge=clamp(n3(wx,wy)*.51+n4(wx,wy)*.32+n5(wx,wy)*.17);
    const k=(y*size+x)*4;data[k]=byte(body);data[k+1]=byte(column);data[k+2]=byte(cirrus);data[k+3]=byte(edge);
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.name='Seamless layered cumulus and cirrus weather';
  texture.colorSpace=THREE.NoColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.anisotropy=4;texture.needsUpdate=true;return texture;
}
export function createWeatherUniforms(texture=null){
  return {uWeatherMap:{value:texture},uWeatherTime:{value:0},uWeatherQuality:{value:2},uWeatherEnabled:{value:texture?1:0},
    uWeatherFront:{value:0},uWeatherWind:{value:0},uWeatherFlash:{value:0},uWeatherNight:{value:0}};
}
export function weatherQuality(quality){return quality==='low'?0:quality==='balanced'||quality==='medium'?1:2;}

// CPU reference for the two world-anchored cloud projections. The ray
// origin can be the reflected water hit as well as the ordinary camera.
// Units are metres, with different projected altitudes and wind vectors.
export function cloudCoordinates(dir,eye,time,layer='cumulus'){
  const high=layer==='cirrus',altitude=high?3200:1250,scale=high?13200:8200;
  const t=Math.max(0,altitude-eye[1])/Math.max(.055,dir[1]+.025);
  return [(eye[0]+dir[0]*t)/scale-time*(high?.00013:.00036)+(high?.41:.17),
    (eye[2]+dir[2]*t)/scale+time*(high?.00008:.00019)+(high?.26:.63)];
}
export const weatherGLSL=/* glsl */`
uniform sampler2D uWeatherMap;
uniform float uWeatherTime;
uniform float uWeatherQuality;
uniform float uWeatherEnabled;
uniform float uWeatherFront;
uniform float uWeatherWind;
uniform float uWeatherFlash;
uniform float uWeatherNight;
vec2 weatherCoordinates(vec3 dir,vec3 origin,bool highLayer){
  float altitude=highLayer?3200.0:1250.0,scale=highLayer?13200.0:8200.0;
  float t=max(0.0,altitude-origin.y)/max(.055,dir.y+.025);
  vec2 wind=highLayer?vec2(-.00013,.00008):vec2(-.00036,.00019);
  vec2 shift=highLayer?vec2(.41,.26):vec2(.17,.63);
  return (origin.xz+dir.xz*t)/scale+uWeatherTime*wind+shift+vec2(uWeatherWind*uWeatherTime*.00008,0.0);
}
float weatherBody(vec4 field){
  return field.r*.89+field.a*.11;
}
float weatherOpacity(float body){
  return smoothstep(.365-uWeatherFront*.18,.625-uWeatherFront*.14,body);
}
// Cheap approximation for the analytic water reflection when a planar
// capture is unavailable. Same cloud field, projection and time as sky.
vec3 weatherReflection(vec3 dir,vec3 origin,vec3 sky,vec3 sunDir){
  if(uWeatherEnabled<.5||dir.y<=.005)return sky;
  float mu=max(dot(dir,sunDir),0.0),alt=dir.y;
  vec4 cloud=texture2D(uWeatherMap,weatherCoordinates(dir,origin,false));
  float mask=weatherOpacity(weatherBody(cloud))*smoothstep(.008,.11,alt)*(1.0-mix(.50,.08,uWeatherNight)*smoothstep(.96,.999,mu));
  vec3 shade=mix(vec3(.39,.47,.55),vec3(1.04,1.01,.92),smoothstep(.35,.72,cloud.g));
  shade+=mix(vec3(.21,.13,.045),vec3(.18,.30,.51),uWeatherNight)*pow(mu,14.0);
  shade=mix(shade,vec3(.22,.31,.36)+shade*.15,uWeatherFront*.85);
  shade=mix(shade,shade*vec3(.05,.088,.16),uWeatherNight)+uWeatherFlash*vec3(.26,.31,.34);
  return mix(sky,shade,mask*mix(.68,.94,uWeatherNight));
}
// Two independently advected layers. Directional density sampling gives
// cumulus bodies shaded undersides and soft, sunlit silver edges. It is
// a bounded texture-based volume approximation, not a costly raymarch.
vec3 weatherSky(vec3 dir,vec3 origin,vec3 sky,vec3 sunDir){
  if(uWeatherEnabled<.5||dir.y<=.005)return sky;
  float alt=dir.y,mu=max(dot(dir,sunDir),0.0);
  float nearHorizon=smoothstep(.007,.105,alt);
  vec2 highUV=weatherCoordinates(dir,origin,true);
  vec4 high=texture2D(uWeatherMap,highUV);
  float wisps=smoothstep(.53,.75,high.b)*smoothstep(.04,.26,alt);
  vec3 cirrusColor=mix(vec3(.62,.72,.80),vec3(1.06,1.01,.91),pow(mu,8.0)*.63+.25);
  cirrusColor=mix(cirrusColor,cirrusColor*vec3(.08,.13,.23),uWeatherNight);
  sky=mix(sky,cirrusColor,wisps*.47);
  vec2 p=weatherCoordinates(dir,origin,false);
  vec4 field=texture2D(uWeatherMap,p);
  float body=weatherBody(field);
  float mask=weatherOpacity(body)*nearHorizon;
  // Keep the sun readable for the game's lighting and photographic lens.
  mask*=1.0-mix(.72-uWeatherFront*.65,.12*(1.0-uWeatherFront),uWeatherNight)*smoothstep(.973,.9995,mu);
  float column=field.g;
  float edge=1.0-smoothstep(.45,.65,body);
  float illumination=smoothstep(.30,.72,column);
  if(uWeatherQuality>.5){
    vec2 towardSun=normalize(sunDir.xz+vec2(.0001))*.018;
    vec4 lightField=texture2D(uWeatherMap,p+towardSun);
    float light=clamp(.5+(body-weatherBody(lightField))*3.3,0.0,1.0);
    illumination=mix(illumination,light,.55);
    if(uWeatherQuality>1.5){
      vec4 upper=texture2D(uWeatherMap,p+towardSun*2.1+vec2(.004,-.003));
      illumination=mix(illumination,clamp(.52+(body-weatherBody(upper))*2.2,0.0,1.0),.24);
    }
  }
  vec3 bottom=vec3(.31,.39,.49),top=vec3(1.06,1.04,.98);
  vec3 color=mix(bottom,top,clamp(illumination*.76+smoothstep(.38,.70,body)*.24,0.0,1.0));
  color+=mix(vec3(.53,.37,.18),vec3(.25,.48,.90),uWeatherNight)*edge*pow(mu,9.0);
  color=mix(vec3(.40,.54,.61),color,smoothstep(.02,.26,alt));
  color=mix(color,vec3(.18,.25,.30)+color*.20,uWeatherFront*.90);
  color=mix(color,color*vec3(.048,.083,.15),uWeatherNight)+uWeatherFlash*vec3(.24,.30,.34);
  return mix(sky,color,mask*mix(.88,.97,uWeatherNight));
}
`;
