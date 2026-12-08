import * as THREE from 'three';
import { createFlowTexture, createBedTexture } from './water-textures.js';
import { createHydraulicTexture } from './hydraulics-texture.js';
import { WhitewaterCrests } from './whitewater-crests.js';
import { FoamRibbons } from './foam-ribbons.js';
import { riverCenter } from '../game/river.js';
import { aerialGLSL, createAerialUniforms, HORIZON_DISTANCE } from './aerial-perspective.js';
import { WATER_LEVEL, SHORE_OVERLAP, waterFieldGLSL, surfaceHeight } from './water-field.js';
import { createWeatherUniforms, weatherGLSL } from './sky-weather.js';

export { surfaceHeight };
const MAX_OBSTACLES=24,MAX_WAKE=19;

// Bounded, current-advected history of the actual craft trajectory.
export class WakeTrail{
  constructor(){this.samples=[];this.last=null;}
  update(time,state,out){
    const x=state.x,z=state.z,speed=state.speed||0;
    if(this.last&&(time<this.last.time||time-this.last.time>.75||
      Math.hypot(x-this.last.x,z-this.last.z)>18||z<this.last.z-1.5))this.samples.length=0;
    const sample=this.samples.at(-1);
    if(!sample||(time-sample.time>=.105&&Math.hypot(x-sample.x,z-sample.z)>.25)){
      this.samples.push({x,z,time,speed});
      if(this.samples.length>MAX_WAKE)this.samples.shift();
    }
    while(this.samples.length&&time-this.samples[0].time>2.25)this.samples.shift();
    this.last={x,z,time};
    out[0].set(x,z,0,speed);
    let count=1;
    for(let i=this.samples.length-1;i>=0&&count<MAX_WAKE;i--){
      const a=this.samples[i],age=time-a.time;
      if(age<.04||age>2.25)continue;
      const zz=a.z+age*4.5;
      if(zz>z-.12)continue;
      const xx=a.x+riverCenter(zz)-riverCenter(a.z),prev=out[count-1];
      if(Math.hypot(xx-prev.x,zz-prev.y)<.14)continue;
      out[count++].set(xx,zz,age,a.speed);
    }
    for(let i=count;i<MAX_WAKE;i++)out[i].set(0,0,0,0);
    return count;
  }
}

// The grid follows the river rather than covering an enormous rectangle.
// Dense rows near the player, gradually coarser rows toward the horizon.
export function waterGeometry(quality='high'){
  const columns=quality==='high'?80:quality==='balanced'?56:34;
  const step=quality==='high'?.45:quality==='balanced'?.65:1.05;
  const rows=[-76];
  while(rows.at(-1)<460){
    const z=rows.at(-1),spacing=z<110&&z>-36?step:z<190?step*2:step*5;
    rows.push(Math.min(460,z+spacing));
  }
  while(rows.at(-1)<HORIZON_DISTANCE){
    const z=rows.at(-1);rows.push(Math.min(HORIZON_DISTANCE,z+24));
  }
  const p=[],n=[],uv=[],indices=[],stride=columns+1;
  for(let j=0;j<rows.length;j++)for(let i=0;i<=columns;i++){
    const x=i/columns*2-1;
    p.push(x,0,rows[j]);n.push(0,1,0);uv.push(i/columns,(rows[j]+76)/(HORIZON_DISTANCE+76));
    if(j<rows.length-1&&i<columns){const k=j*stride+i;indices.push(k,k+stride,k+1,k+1,k+stride,k+stride+1);}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.name='Adaptive river-channel ribbon';
  return g;
}

const vertexShader=/* glsl */`
uniform mat4 textureMatrix;
uniform float time;
varying vec4 mirrorCoord;
varying vec4 worldPosition;
varying vec2 vSlope;
varying float vHeight;
#include <common>

#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
${waterFieldGLSL}
void main(){
  float z=(modelMatrix*vec4(position,1.0)).z;
  vec2 p=vec2(riverCenterAt(z)+position.x*(riverWidthAt(z)+${SHORE_OVERLAP.toFixed(1)}),z);
  float detail=1.0-smoothstep(175.0,345.0,length(p-cameraPosition.xz));
  vHeight=${WATER_LEVEL};vSlope=vec2(0.0);
  if(detail>0.0){vHeight=mix(${WATER_LEVEL},waveHeight(p,time),detail);vSlope=waveSlope(p,time)*detail;}
  worldPosition=vec4(p.x,vHeight,p.y,1.0);
  mirrorCoord=textureMatrix*vec4(p.x,${WATER_LEVEL},p.y,1.0);
  vec4 mvPosition=viewMatrix*worldPosition;
  gl_Position=projectionMatrix*mvPosition;
  #include <beginnormal_vertex>
  objectNormal=normalize(vec3(-vSlope.x,1.0,-vSlope.y));
  #include <defaultnormal_vertex>
  #include <logdepthbuf_vertex>
  
  #include <shadowmap_vertex>
}`;

const fragmentShader=/* glsl */`
uniform sampler2D mirrorSampler;
uniform sampler2D flowSampler;
uniform sampler2D bedSampler;
uniform float time;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform vec3 eye;
uniform vec3 boatPosition;
uniform float boatSpeed;
uniform float boatHeading;
uniform int wakeCount;
uniform vec4 wakeTrail[${MAX_WAKE}];
uniform float liveReflection;
uniform vec2 mirrorTexel;
uniform int obstacleCount;
uniform vec4 obstacles[${MAX_OBSTACLES}];
varying vec4 mirrorCoord;
varying vec4 worldPosition;
varying vec2 vSlope;
varying float vHeight;
#include <common>
#include <packing>
#include <bsdfs>

#include <logdepthbuf_pars_fragment>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${waterFieldGLSL}
${aerialGLSL}
${weatherGLSL}

// Schlick Fresnel at an air/water interface (IOR 1.333), not a fixed mirror tint.
float fresnelWater(float nv){
  float m=1.0-clamp(nv,0.0,1.0),m2=m*m;
  return .02037+.97963*m2*m2*m;
}
float ggxSun(vec3 n,vec3 v,vec3 l,float rough){
  vec3 h=normalize(l+v);
  float nv=max(dot(n,v),.035),nl=max(dot(n,l),0.0),nh=max(dot(n,h),0.0),vh=max(dot(v,h),0.0);
  float a=rough*rough,a2=a*a,d=nh*nh*(a2-1.0)+1.0;
  float D=a2/(PI*d*d);
  float k=(rough+1.0)*(rough+1.0)*.125;
  float Gv=nv/(nv*(1.0-k)+k),Gl=nl/(nl*(1.0-k)+k);
  return D*Gv*Gl*fresnelWater(vh)/(4.0*nv+.0001);
}
vec3 skyReflection(vec3 r){
  vec3 sky=skyAirlight(r);
  if(uAerialNight>.5)sky+=moonRadiance(r,sunDirection)*(1.0-uWeatherFront*.86);
  return weatherReflection(r,worldPosition.xyz,sky,sunDirection);
}
void main(){
  #include <logdepthbuf_fragment>
  vec2 p=worldPosition.xz;
  float center=riverCenterAt(p.y),width=riverWidthAt(p.y)+.20;
  float local=p.x-center,edge=abs(local)/width;
  vec3 toEye=eye-worldPosition.xyz,view=normalize(toEye);
  float dist=length(toEye);
  // Resolve far water as a subdued reflection, skipping subpixel foam and wakes.
  vec3 distant=mix(moonlitSurface(vec3(.038,.091,.102),vec3(.25,.42,.65)),skyAirlight(reflect(-view,vec3(0.0,1.0,0.0))),.55);
  if(dist>=350.0||uAerialMode==1||uAerialMode==2){
    gl_FragColor=vec4(applyAerial(distant,cameraPosition,worldPosition.xyz),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  float rapid=rapidEnergy(p);
  // Independent scales advect downstream, with local speed and lateral shear.
  // Their non-harmonic scales break the original repeating wave grid.
  vec2 flow=vec2(local+.24*sin(p.y*.15-time*.8),p.y);
  vec4 coarse=texture2D(flowSampler,flow*vec2(.105,.061)-vec2(.017,time*.30));
  vec2 drift=vec2((coarse.a-.5)*.17,(coarse.b-.5)*.075);
  vec4 mid=texture2D(flowSampler,flow*vec2(.275,.127)+drift-vec2(time*.014,time*.69));
  vec4 fine=texture2D(flowSampler,flow*vec2(.69,.49)+vec2(.28,.19)-vec2(time*.029,time*2.2));
  float detail=1.0-smoothstep(42.0,180.0,dist);
  // Stretch the smallest ridges downstream and decorrelate them
   // from the foam mask. Normal variance softens distant glitter.
   vec2 micro=(coarse.rg-.5)*.20+(mid.rg-.5)*.32+(fine.rg-.5)*.20*detail;
   micro+=vec2(fine.g-.5,mid.r-.5)*.065*detail;
  vec2 slope=vSlope+micro*(.37+rapid*.63);
  // Preserve the broad geometry while filtering tiny waves into the distance.
  vec3 n=normalize(vec3(-slope.x,1.0,-slope.y));
  float shadow=getShadowMask();
  float nv=max(dot(n,view),0.0),fresnel=fresnelWater(nv);
  vec3 reflectedRay=reflect(-view,n);
  vec3 reflected=skyReflection(reflectedRay);

  #ifndef LOW_WATER
    if(liveReflection>.5){
      vec2 baseUV=mirrorCoord.xy/max(.001,mirrorCoord.w);
      vec3 flatN=mat3(viewMatrix)*vec3(0.0,1.0,0.0),viewN=mat3(viewMatrix)*n;
      // Project normal perturbations in camera space, attenuating at distance.
      vec2 warp=(viewN.xy-flatN.xy)*(.067/(1.0+dist*.028));
      vec2 ruv=baseUV+warp;
      vec2 margin=min(ruv,1.0-ruv);
      float valid=smoothstep(.003,.042,min(margin.x,margin.y));
      vec2 uv=clamp(ruv,vec2(.004),vec2(.996));
      vec2 blur=mirrorTexel*(.75+rapid*1.65+length(micro)*1.3);
      vec3 mirror=texture2D(mirrorSampler,uv).rgb*.46;
      mirror+=texture2D(mirrorSampler,clamp(uv+vec2(blur.x,blur.y),.002,.998)).rgb*.18;
      mirror+=texture2D(mirrorSampler,clamp(uv+vec2(-blur.x,blur.y),.002,.998)).rgb*.18;
      mirror+=texture2D(mirrorSampler,clamp(uv-vec2(0.0,blur.y),.002,.998)).rgb*.18;
      // Keep bright reflected sky from turning entire wave bands into white glare.
      float luminance=dot(mirror,vec3(.2126,.7152,.0722));
      mirror*=1.0/(1.0+max(0.0,luminance-.82)*.47);
      reflected=mix(reflected,mirror,valid);
    }
  #endif

  // Refraction through the displaced surface to an analytic, sloped riverbed.
  // Iterate once to account for the changing depth as the ray moves laterally.
  vec3 ray=refract(-view,n,1.0/1.333);
  float depth=channelDepth(p),vertical=max(.21,-ray.y);
  float travel=max(.045,depth+vHeight)/vertical;
  vec2 hit=p+ray.xz*travel;
  travel=max(.045,channelDepth(hit)+vHeight)/vertical;
  hit=p+ray.xz*travel;
  float path=min(14.0,travel);
  vec3 attenuation=exp(-vec3(1.15,.63,.78)*path);
  vec3 sediment=texture2D(bedSampler,hit*.19).rgb;
  #ifndef LOW_WATER
    vec3 grit=texture2D(bedSampler,hit*.57+vec2(.41,.23)).rgb;
    sediment=mix(sediment,grit,.22);
  #endif
  // Small caustic filaments follow the refracted hit, fading by optical depth.
  float caustic=0.0;
  if(depth<2.7){
    float a=texture2D(flowSampler,hit*vec2(.17,.22)-vec2(.014,time*.44)).b;
    caustic=smoothstep(.37,.80,a)*exp(-depth*1.75)*(.40+.60*shadow);
  }
  vec3 bed=sediment*(.64+.36*shadow)*(1.0+caustic*.70);
  vec3 scatter=vec3(.014,.073,.066)*(.70+.30*shadow);
  scatter+=vec3(.008,.026,.022)*rapid;
  vec3 transmitted=bed*attenuation+scatter*(1.0-attenuation);
  // Turbulent water scatters a little more light at wave crests, without paint.
  float crest=smoothstep(.045,.24,vHeight-${WATER_LEVEL});
  transmitted+=vec3(.018,.036,.030)*crest*rapid*(.5+.5*shadow);
  transmitted=moonlitSurfaceAt(transmitted,vec3(.25,.39,.61),worldPosition.xyz);
  vec3 color=mix(transmitted,reflected,fresnel);
  float roughness=clamp(.16+rapid*.12+length(micro)*.10+(1.0-detail)*.035,.14,.39);
  float glint=min(.94,ggxSun(n,view,normalize(sunDirection),roughness)*2.0)*shadow;
  // Direct moonlight must recede when the moon is behind a weather front.
  float moonVisibility=mix(1.0,1.0-uWeatherFront*.72,uAerialNight);
  color+=sunColor*glint*moonVisibility;
  // The headlamp follows the boat, not the camera. Its broad moving
  // reflection uses the same perturbed normals as the moon glints.
  if(uAerialNight>.5&&uNightLamp.w>0.0){
    vec3 l=normalize(uNightLamp.xyz-worldPosition.xyz);
    color+=localLamp(worldPosition.xyz)*min(.75,ggxSun(n,view,l,max(.22,roughness))*2.2);
  }
  if(uAerialNight>.5){
    for(int i=0;i<2;i++){
      if(uNightBanks[i].w>0.0){
        vec3 l=normalize(uNightBanks[i].xyz-worldPosition.xyz);
        color+=localBank(worldPosition.xyz,i)*min(.85,ggxSun(n,view,l,max(.23,roughness))*2.4);
      }
    }
  }

  // Aerated water: layered bubble networks, broken crest caps, foam rafts,
  // riverbank eddies and narrow trails downstream of real obstacles.
  float lace=smoothstep(.16,.59,mid.b*.47+fine.b*.53);
  float aeration=smoothstep(.29,.68,mid.a*.64+coarse.a*.36);
  float raft=smoothstep(.49,.73,coarse.a*.62+mid.a*.38);
  float breakup=smoothstep(.32,.62,mid.a*.68+fine.a*.32);
  // Hydraulic breakup is anchored to individual, seeded 2D wave packets,
  // not to a repeating full-width sinusoidal elevation band.
  float fracture=breakerPotential(p);
  float steep=rapid*smoothstep(.18,.58,length(vSlope));
  float whitewater=fracture*.93+steep*.10;
  float foam=whitewater*(.26*aeration+.51*lace+.23*breakup)*(.42+.58*raft);
  foam+=fracture*crest*smoothstep(.38,.70,mid.a)*.37;
  // Short, advected downstream froth survives the stationary jump instead
  // of ending abruptly in a bright circular spot.
  #ifndef LOW_WATER
    float trailing=breakerPotential(p-vec2(0.0,2.1+coarse.a*1.2));
    foam+=trailing*(.19+.34*lace)*breakup;
  #endif
  foam+=rapid*raft*lace*.055;
  // Irregular shore swash appears in separated pockets where the current
  // meets gravel shelves, not as a continuous white outline.
  float bankFront=.86+.025*sin(p.y*.41-time*.93)+.025*sin(p.y*.81+time*.41);
  float swash=1.0-smoothstep(.012,.083,abs(edge-bankFront));
  swash*=smoothstep(.33,.68,coarse.a*.50+mid.a*.50);
  foam+=swash*(.09+.27*lace)*(.62+.38*breakup);
  foam+=smoothstep(.79,.95,edge)*(1.0-smoothstep(.97,1.055,edge))*raft*(.08+.32*lace);
  // Wakes are asymmetric: upstream bow wave, downstream turbulent V and
  // recirculation. Logs use their transverse extent rather than a huge ring.
  for(int i=0;i<${MAX_OBSTACLES};i++){
    if(i>=obstacleCount)break;
    vec4 o=obstacles[i];vec2 d=p-o.xy;
    float r=max(.25,o.z),wide=r+o.w;
    if(d.y < -r-2.1 || d.y > r+11.0 || abs(d.x)>wide+4.8)continue;
    vec2 q=d/vec2(wide,r);
    float radial=length(q),bow=1.0-smoothstep(.10,.34,abs(radial-1.12));
    bow*=1.0-smoothstep(-.20,.58,q.y);
    float down=max(0.0,d.y),spread=wide+down*.24;
    float wake=1.0-smoothstep(.14,.66,abs(abs(d.x)-spread*.64));
    wake*=smoothstep(.0,.75,d.y)*(1.0-smoothstep(r+3.0,r+10.0,d.y));
    float lee=exp(-d.x*d.x/(wide*wide+.2))*smoothstep(.0,r,d.y)*(1.0-smoothstep(r+1.2,r+7.0,d.y));
    // Paired rotating lees: thin, broken spiral filaments around an
    // obstruction's downstream shear layer rather than uniform halo rings.
    float whirl=0.0;
    if(d.y>r*.15&&d.y<r+8.0){
      for(int sideIndex=0;sideIndex<2;sideIndex++){
        float handed=sideIndex==0?-1.0:1.0;
        vec2 centre=vec2(handed*wide*.69,r+2.8+handed*.45);
        vec2 e=(d-centre)/vec2(wide*.85+.7,r+2.0);
        float rr=length(e),theta=atan(e.y,e.x);
        float band=exp(-pow((rr-.48)*3.0,2.0))*(1.0-smoothstep(.67,1.1,rr));
        float filament=.5+.5*sin(theta*3.0-handed*time*1.43-rr*8.0+coarse.a*3.1);
        whirl+=band*smoothstep(.45,.83,filament)*breakup;
      }
    }
    foam+=bow*(.34+.54*lace)+wake*breakup*.40+lee*raft*lace*.49+whirl*.61;
    color*=1.0-.055*whirl*(1.0-fresnel);
    // Darker optical depth immediately beside the submerged base.
    color*=1.0-.18*(1.0-smoothstep(.72,1.8,radial))*(1.0-fresnel);
  }
  vec2 boatDelta=p-boatPosition.xz;
  if(abs(boatDelta.x)<12.0&&abs(boatDelta.y)<25.0){
    vec2 forward=vec2(sin(boatHeading),cos(boatHeading)),side=vec2(forward.y,-forward.x);
    float behind=-dot(boatDelta,forward),across=dot(boatDelta,side),speed=clamp(boatSpeed/11.0,0.0,1.0);
    float wings=0.0,tail=0.0;
    // Follow the curved path; older foam widens, fades and drifts downstream.
    for(int i=0;i<${MAX_WAKE-1};i++){
      if(i>=wakeCount-1)break;
      vec4 a=wakeTrail[i],b=wakeTrail[i+1];
      vec2 line=b.xy-a.xy;
      float l2=dot(line,line);
      if(l2<.012)continue;
      float t=dot(p-a.xy,line)/l2;
      if(t<-.07||t>1.07)continue;
      float u=clamp(t,0.0,1.0),age=mix(a.z,b.z,u);
      float d=length(p-mix(a.xy,b.xy,u)),flowSpeed=clamp(mix(a.w,b.w,u)/11.0,0.0,1.0);
      float fade=smoothstep(.025,.14,age)*(1.0-smoothstep(1.2,2.25,age))*flowSpeed;
      float width=.36+age*1.52;
      float wing=1.0-smoothstep(.065,.23+age*.13,abs(d-width));
      wings=max(wings,wing*fade);
      tail=max(tail,exp(-d*d/(.20+age*.20))*fade*(1.0-smoothstep(.48,1.28,age)));
    }
    float prow=(1.0-smoothstep(.07,.32,abs(length(vec2(across*2.1,behind+1.4))-.66)))*(1.0-smoothstep(-.1,.2,behind));
    float stern=exp(-across*across/.18)*smoothstep(.52,1.16,behind)*(1.0-smoothstep(1.6,3.1,behind));
    foam+=wings*(.22+.58*lace)*breakup+tail*(.30+.55*lace)*raft+speed*(prow*.45*lace+stern*.38*lace);
  }
  foam=clamp(foam,0.0,.94);
  // Fine foam retains shadows and a blue-grey interior; sunlit bubble rims
  // remain white. Distance mips and fade suppress shimmering subpixel flecks.
  foam*=1.0-smoothstep(105.0,360.0,dist)*.50;
  // Fine foam has volumetric blue-grey body and brighter broken rims,
  // rather than a single emissive white lattice painted over the surface.
  vec3 foamColor=mix(vec3(.29,.41,.46),vec3(.86,.91,.92),clamp(.24+.44*lace+.22*aeration+.10*crest,0.0,1.0));
  foamColor*=.63+.37*shadow;
  foamColor=moonlitSurfaceAt(foamColor,vec3(.40,.57,.82),worldPosition.xyz);
  color=mix(color,foamColor,foam);
  color=mix(color,distant,smoothstep(200.0,350.0,dist));
  gl_FragColor=vec4(applyAerial(max(vec3(0.0),color),cameraPosition,worldPosition.xyz),1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Dedicated, owned planar reflection target. A floating-point linear target
// preserves highlight range; we restore all nested-render state even on error.
// The oblique clipping plane excludes below-water geometry.
// The cached reflection is reprojected in world space between captures.
 // Update cadence is adaptive to quality and camera motion; teleporting or
 // changing settings triggers a fresh capture immediately.
export class ReflectionBudget{
  constructor(){this.frame=0;this.captures=0;this.initialized=false;this.lastPos=new THREE.Vector3();this.lastQuat=new THREE.Quaternion();this.lastFov=0;this.lastAspect=0;this.lastNear=0;this.lastFar=0;}
  invalidate(){this.initialized=false;this.frame=0;this.captures=0;}
  shouldUpdate(quality,camera){
    if(quality==='low')return false;
    this.frame++;
    if(!this.initialized)return true;
    const interval=quality==='high'?2:3;
    if(this.frame%interval===0)return true;
    if(this.lastPos.distanceToSquared(camera.position)>1.75*1.75)return true;
    if(1-Math.abs(this.lastQuat.dot(camera.quaternion))>.005)return true;
    if(Math.abs(this.lastFov-camera.fov)>1||Math.abs(this.lastAspect-camera.aspect)>.005||this.lastNear!==camera.near||this.lastFar!==camera.far)return true;
    return false;
  }
  captured(camera){this.initialized=true;this.captures++;this.lastPos.copy(camera.position);this.lastQuat.copy(camera.quaternion);this.lastFov=camera.fov;this.lastAspect=camera.aspect;this.lastNear=camera.near;this.lastFar=camera.far;}
}

class PlanarReflection {
  constructor(){
    this.target=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:true,stencilBuffer:false});
    this.target.texture.name='HDR planar river reflection';
    this.target.texture.minFilter=THREE.LinearFilter;this.target.texture.magFilter=THREE.LinearFilter;
    this.camera=new THREE.PerspectiveCamera();
    this.matrix=new THREE.Matrix4();this.plane=new THREE.Plane();
    this.normal=new THREE.Vector3(0,1,0);this.point=new THREE.Vector3(0,WATER_LEVEL,0);
    this.position=new THREE.Vector3();this.direction=new THREE.Vector3();this.up=new THREE.Vector3();this.look=new THREE.Vector3();
    this.clip=new THREE.Vector4();this.q=new THREE.Vector4();this.rotation=new THREE.Matrix4();
    this.initialized=false;
  }
  render(renderer,scene,camera,mesh,quality,extras=[]){
    if(camera.position.y<WATER_LEVEL+.015)return false;
    if(!this.initialized){
      if(!renderer.extensions.has('EXT_color_buffer_float'))this.target.texture.type=THREE.UnsignedByteType;
      this.initialized=true;
    }
    const max=quality==='high'?960:640,aspect=Math.max(.2,camera.aspect||1);
    const w=Math.max(128,Math.round(max*Math.min(1,aspect))),h=Math.max(128,Math.round(max*Math.min(1,1/aspect)));
    if(this.target.width!==w||this.target.height!==h)this.target.setSize(w,h);
    const mirror=this.camera;
    this.position.setFromMatrixPosition(camera.matrixWorld);this.position.y=2*WATER_LEVEL-this.position.y;
    camera.getWorldDirection(this.direction);this.direction.y*=-1;
    this.rotation.extractRotation(camera.matrixWorld);this.up.set(0,1,0).applyMatrix4(this.rotation);this.up.y*=-1;
    mirror.position.copy(this.position);mirror.up.copy(this.up);this.look.copy(this.position).add(this.direction);mirror.lookAt(this.look);
    mirror.near=camera.near;mirror.far=camera.far;mirror.layers.mask=camera.layers.mask;
    mirror.updateMatrixWorld();mirror.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);
    this.matrix.multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    this.plane.setFromNormalAndCoplanarPoint(this.normal,this.point).applyMatrix4(mirror.matrixWorldInverse);
    this.clip.set(this.plane.normal.x,this.plane.normal.y,this.plane.normal.z,this.plane.constant);
    const e=mirror.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x)+e[8])/e[0],(Math.sign(this.clip.y)+e[9])/e[5],-1,(1+e[10])/e[14]);
    const dot=this.clip.dot(this.q);if(Math.abs(dot)<1e-6)return false;
    this.clip.multiplyScalar(2/dot);
    e[2]=this.clip.x;e[6]=this.clip.y;e[10]=this.clip.z+1-.001;e[14]=this.clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
    const xr=renderer.xr.enabled,autoShadow=renderer.shadowMap.autoUpdate,visible=mesh.visible;
    const extraVisibility=extras.map(o=>o.visible);
    mesh.visible=false;for(const o of extras)o.visible=false;
    renderer.xr.enabled=false;renderer.shadowMap.autoUpdate=false;
    try{
      renderer.setRenderTarget(this.target);
      renderer.state.buffers.depth.setMask(true);
      if(!renderer.autoClear)renderer.clear();
      renderer.render(scene,mirror);
    }finally{
      mesh.visible=visible;extras.forEach((o,i)=>{o.visible=extraVisibility[i];});
      renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=autoShadow;
      renderer.setRenderTarget(previous,face,mip);
      if(camera.viewport!==undefined)renderer.state.viewport(camera.viewport);
    }
    return true;
  }
  dispose(){this.target.dispose();}
}

export class RiverWater {
  constructor(scene,sunDirection,quality='high',aerialUniforms=createAerialUniforms(sunDirection),weatherUniforms=createWeatherUniforms()){
    this.scene=scene;this.flow=createFlowTexture();this.bed=createBedTexture();this.hydraulic=createHydraulicTexture();this.reflection=new PlanarReflection();this.wake=new WakeTrail();this.reflectionBudget=new ReflectionBudget();
    const uniforms=THREE.UniformsUtils.merge([THREE.UniformsLib.lights,{
      time:{value:0},textureMatrix:{value:new THREE.Matrix4()},mirrorSampler:{value:null},flowSampler:{value:null},bedSampler:{value:null},hydraulicSampler:{value:null},
      sunDirection:{value:sunDirection.clone()},sunColor:{value:new THREE.Color(0xffecd2)},eye:{value:new THREE.Vector3()},
      boatPosition:{value:new THREE.Vector3()},boatSpeed:{value:0},boatHeading:{value:0},liveReflection:{value:0},
      wakeCount:{value:0},wakeTrail:{value:Array.from({length:MAX_WAKE},()=>new THREE.Vector4())},
      mirrorTexel:{value:new THREE.Vector2(1,1)},obstacleCount:{value:0},obstacles:{value:Array.from({length:MAX_OBSTACLES},()=>new THREE.Vector4())}
    }]);
    Object.assign(uniforms,aerialUniforms,weatherUniforms);
    uniforms.flowSampler.value=this.flow;uniforms.bedSampler.value=this.bed;uniforms.hydraulicSampler.value=this.hydraulic;
    uniforms.mirrorSampler.value=this.reflection.target.texture;uniforms.textureMatrix.value=this.reflection.matrix;
    const material=new THREE.ShaderMaterial({name:'Refractive whitewater',uniforms,vertexShader,fragmentShader,lights:true,fog:false});
    this.mesh=new THREE.Mesh(waterGeometry(quality),material);
    this.mesh.name='Depth-aware alpine whitewater';this.mesh.receiveShadow=true;this.mesh.frustumCulled=false;
    this.mesh.onBeforeRender=(renderer,world,camera)=>{
      if(this.quality==='low'||uniforms.uAerialMode.value===1||uniforms.uAerialMode.value===2){uniforms.liveReflection.value=0;return;}
      if(!this.reflectionBudget.shouldUpdate(this.quality,camera))return;
      const ok=this.reflection.render(renderer,world,camera,this.mesh,this.quality,[this.crests.mesh,this.foamRibbons.mesh,...(this.reflectionExclusions||[])]);
      if(ok)this.reflectionBudget.captured(camera);
      else this.reflectionBudget.invalidate();
      uniforms.liveReflection.value=ok?1:0;
      uniforms.mirrorTexel.value.set(1/this.reflection.target.width,1/this.reflection.target.height);
    };
    this.geometryQuality=quality;scene.add(this.mesh);
    this.crests=new WhitewaterCrests(scene,this.flow,this.hydraulic,quality,aerialUniforms);
    this.foamRibbons=new FoamRibbons(scene,this.flow,this.hydraulic,quality,aerialUniforms);
    this.setQuality(quality);
  }
  setQuality(quality){
    const normalized=quality==='medium'?'balanced':quality;
    if(this.quality!==normalized)this.reflectionBudget.invalidate();
    this.quality=normalized;
    this.crests.setQuality(this.quality);
    this.foamRibbons.setQuality(this.quality);
    const material=this.mesh.material,low=this.quality==='low';
    if(Boolean(material.defines.LOW_WATER)!==low){
      if(low)material.defines.LOW_WATER=1;else delete material.defines.LOW_WATER;
      material.needsUpdate=true;
    }
    if(this.geometryQuality!==this.quality){
      this.mesh.geometry.dispose();this.mesh.geometry=waterGeometry(this.quality);this.geometryQuality=this.quality;
    }
    if(low){material.uniforms.liveReflection.value=0;this.reflection.target.setSize(1,1);}
  }
  update(time,state,objects,camera){
    // Grid movement changes tessellation only; all waves, bed and foam remain
    // in world space and cannot slide with the camera.
    this.mesh.position.z=Math.floor(state.z/4)*4;
    const u=this.mesh.material.uniforms;
    u.time.value=time;if(camera)u.eye.value.copy(camera.position);
    u.boatPosition.value.set(state.x,0,state.z);u.boatSpeed.value=state.speed||0;u.boatHeading.value=(state.steer||0)*.19;
    u.wakeCount.value=this.wake.update(time,state,u.wakeTrail.value);
    this.crests.update(state.z,time,objects,this.quality);
    this.foamRibbons.update(state.z,time,objects,this.quality);
    let i=0;
    for(const o of objects){
      if(['rock','log','strainer','sweeper'].includes(o.type)&&o.z>state.z-30&&o.z<state.z+180&&i<MAX_OBSTACLES)
        u.obstacles.value[i++].set(o.x,o.z,o.radius||.85,o.type!=='rock'?(o.length||3.5)*.45:0);
    }
    u.obstacleCount.value=i;
    while(i<MAX_OBSTACLES)u.obstacles.value[i++].set(0,0,0,0);
  }
  reset(){
    this.wake=new WakeTrail();
    this.reflectionBudget.invalidate();
    const u=this.mesh.material.uniforms;
    u.wakeCount.value=0;for(const v of u.wakeTrail.value)v.set(0,0,0,0);
  }
  dispose(){
    this.scene.remove(this.mesh);this.crests.dispose();this.foamRibbons.dispose();this.reflection.dispose();this.mesh.geometry.dispose();this.mesh.material.dispose();this.flow.dispose();this.bed.dispose();this.hydraulic.dispose();
  }
}
