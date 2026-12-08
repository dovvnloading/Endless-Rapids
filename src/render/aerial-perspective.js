import * as THREE from 'three';
import { WATER_LEVEL } from './water-field.js';
import { nightGLSL } from './night-lighting.js';
import { createLocalLightUniforms, localLightGLSL } from './night-local-lights.js';

// Metres and linear HDR; shared by visible sky, material shading, reflections.
export const HORIZON_DISTANCE=1440;
export const AERIAL_DEFAULTS=Object.freeze({air:.00065,valley:.0030,falloff:.067,clearRange:22});
export const AERIAL_MODES=Object.freeze({beauty:0,depth:1,transmittance:2,clear:3});
export function createAerialUniforms(sunDirection=new THREE.Vector3(-.4,.38,.835).normalize()){
  return {uAerialSun:{value:sunDirection},
    uAerialDensity:{value:new THREE.Vector3(AERIAL_DEFAULTS.air,AERIAL_DEFAULTS.valley,AERIAL_DEFAULTS.falloff)},
    uAerialWeather:{value:new THREE.Vector2(0,0)},
    uAerialMode:{value:0},uAerialNight:{value:0},...createLocalLightUniforms()};
}

// CPU reference of the height-fog integral for regression tests.
export function aerialTransmittance(origin,target,settings=AERIAL_DEFAULTS){
  let [x,y,z]=origin;
  const [tx,ty,tz]=target;
  if(y<WATER_LEVEL&&ty>WATER_LEVEL){
    const u=(WATER_LEVEL-y)/(ty-y);
    x+=(tx-x)*u;z+=(tz-z)*u;y=WATER_LEVEL;
  }
  const d=Math.hypot(tx-x,ty-y,tz-z);
  if(d<=settings.clearRange)return 1;
  const y0=Math.max(-1,y+(ty-y)*settings.clearRange/d),y1=Math.max(-1,ty);
  // Integrate from the lower endpoint to avoid overflow on steep descending rays.
  const q=Math.abs(y1-y0)*settings.falloff;
  const average=q<.001?1-q*.5+q*q/6:-Math.expm1(-q)/q;
  const tau=(d-settings.clearRange)*(settings.air+settings.valley*Math.exp(-Math.min(y0,y1)*settings.falloff)*average);
  const t=Math.max(0,Math.min(1,(d-1000)/(HORIZON_DISTANCE-1000)));
  return Math.exp(-Math.max(0,tau))*(1-t*t*(3-2*t)*Math.exp(-Math.max(0,ty)*.09));
}

export const aerialGLSL=/* glsl */`
uniform vec3 uAerialSun;
uniform vec3 uAerialDensity;
uniform vec2 uAerialWeather;
uniform int uAerialMode;
uniform float uAerialNight;
${nightGLSL}
${localLightGLSL}
// Custom unlit water and particles only; standard meshes use real lights.
vec3 moonlitSurface(vec3 radiance,vec3 tint){
  return mix(radiance,radiance*(tint+vec3(.75,.85,1.0)*uAerialWeather.y),uAerialNight);
}
vec3 moonlitSurfaceAt(vec3 radiance,vec3 tint,vec3 p){
  vec3 lit=moonlitSurface(radiance,tint);
  if(uAerialNight>.5)lit+=radiance*localNightLight(p)*.44;
  return lit;
}
vec3 skyAirlight(vec3 dir){
  float altitude=max(0.0,dir.y);
  vec3 sky=mix(vec3(.28,.43,.50),vec3(.060,.18,.34),pow(altitude,.53));
  float sun=max(dot(dir,uAerialSun),0.0);
  sky+=vec3(.95,.69,.34)*pow(sun,16.0)*.24+vec3(.027,.019,.009)*pow(sun,3.0)*(1.0-altitude);
  vec3 overcast=mix(vec3(.23,.32,.36),vec3(.095,.14,.19),pow(altitude,.57));
  sky=mix(sky,overcast,uAerialWeather.x*.84);
  vec3 night=mix(vec3(.040,.067,.115),vec3(.0035,.009,.027),pow(altitude,.53));
  night+=vec3(.035,.065,.115)*pow(sun,16.0);
  vec3 nightOvercast=mix(vec3(.025,.038,.063),vec3(.012,.020,.040),pow(altitude,.57));
  night=mix(night,nightOvercast,uAerialWeather.x*.78);
  return mix(sky,night,uAerialNight)+vec3(.30,.36,.40)*uAerialWeather.y;
}
vec3 aerialRayOrigin(vec3 eye,vec3 target){
  const float level=${WATER_LEVEL};
  // Reflected rays start at the water intersection, not below the river.
  if(eye.y<level&&target.y>level)return mix(eye,target,(level-eye.y)/(target.y-eye.y));
  return eye;
}
float aerialTransmission(vec3 eye,vec3 target){
  vec3 origin=aerialRayOrigin(eye,target);
  float d=length(target-origin);
  if(d<=${AERIAL_DEFAULTS.clearRange.toFixed(1)})return 1.0;
  float start=${AERIAL_DEFAULTS.clearRange.toFixed(1)}/d;
  float y0=max(-1.0,mix(origin.y,target.y,start));
  float y1=max(-1.0,target.y);
  float falloff=uAerialDensity.z;
  float q=abs(y1-y0)*falloff;
  float average=q<.001?1.0-q*.5+q*q/6.0:(1.0-exp(-q))/q;
  float tau=(d-${AERIAL_DEFAULTS.clearRange.toFixed(1)})*(uAerialDensity.x+uAerialDensity.y*exp(-min(y0,y1)*falloff)*average);
  // The last subpixel-height valley floor converges into the sky, while
  // high ridgelines remain visible; no alpha fade or flat screen-space strip.
  float terminal=smoothstep(1000.0,${HORIZON_DISTANCE.toFixed(1)},d)*exp(-max(0.0,target.y)*.09);
  return exp(-max(0.0,tau))*(1.0-terminal);
}
uniform vec2 uNightFog;
// Bounded single scattering: integrate only the finite illuminated segment
// between the eye and the opaque surface. No visible cone mesh or overlay;
// nearer rocks and banks naturally terminate the integration.
vec3 nightFogLight(vec3 eye,vec3 target){
  if(uAerialNight<.5||uNightLamp.w<=0.0||uNightFog.x<=.001)return vec3(0.0);
  vec3 origin=aerialRayOrigin(eye,target),delta=target-origin;
  float extent=length(delta);if(extent<.001)return vec3(0.0);
  vec3 ray=delta/extent,offset=origin-uNightLamp.xyz;
  float b=dot(offset,ray),c=dot(offset,offset)-1936.0,discriminant=b*b-c;
  if(discriminant<=0.0)return vec3(0.0);
  float root=sqrt(discriminant),lo=max(0.0,-b-root),hi=min(extent,-b+root);
  if(hi<=lo)return vec3(0.0);
  float count=uNightFog.y,stepLength=(hi-lo)/max(count,1.0);
  vec3 scatter=vec3(0.0);
  for(int i=0;i<6;i++){
    if(float(i)>=count)break;
    float along=lo+(float(i)+.5)*stepLength;
    vec3 p=origin+ray*along;
    float heightFog=exp(-max(0.0,p.y)*.16);
    float phase=.48+.52*pow(max(0.0,dot(ray,uNightAim)),2.0);
    scatter+=min(vec3(2.0),localLamp(p))*heightFog*phase*exp(-uNightFog.x*along);
  }
  return min(vec3(.18,.21,.26),scatter*(stepLength*uNightFog.x*.31));
}
vec3 applyAerial(vec3 radiance,vec3 eye,vec3 target){
  if(uAerialMode==3)return radiance;
  float transmission=aerialTransmission(eye,target);
  if(uAerialMode==1)return vec3(clamp(-(viewMatrix*vec4(target,1.0)).z/${HORIZON_DISTANCE.toFixed(1)},0.0,1.0));
  if(uAerialMode==2)return vec3(transmission);
  vec3 ray=target-eye;
  ray/=max(length(ray),.0001);
  return mix(skyAirlight(ray),radiance,transmission)+nightFogLight(eye,target);
}
`;

const aerialMaterials=new WeakSet();

// Compose with tree wind and other shader hooks; never modify depth materials.
export function attachAerialPerspective(material,uniforms){
  if(aerialMaterials.has(material))return material;
  aerialMaterials.add(material);
  const original=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.fog=false;
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec3 vAerialWorld;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
      // Includes instancing, skinning and vertex deformation.
      vAerialWorld=cameraPosition+vec3(dot(mvPosition.xyz,viewMatrix[0].xyz),
        dot(mvPosition.xyz,viewMatrix[1].xyz),dot(mvPosition.xyz,viewMatrix[2].xyz));`);
    shader.fragmentShader='varying vec3 vAerialWorld;\n'+aerialGLSL+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <tonemapping_fragment>',`gl_FragColor.rgb=applyAerial(gl_FragColor.rgb,cameraPosition,vAerialWorld);
      #include <tonemapping_fragment>`);
  };
  material.customProgramCacheKey=()=>key+'|aerial-v1';
  material.userData.aerialPerspective=true;material.needsUpdate=true;return material;
}

/** Attach once to supported visible materials, including multi-material meshes. */
export function attachAerialToObject(root,uniforms){
  if(!uniforms)return root;
  root.traverse(node=>{
    for(const material of Array.isArray(node.material)?node.material:[node.material]){
      if(material&&(material.isMeshStandardMaterial||material.isMeshBasicMaterial||material.isLineBasicMaterial))attachAerialPerspective(material,uniforms);
    }
  });
  return root;
}
