import * as THREE from 'three';
import { aerialGLSL, createAerialUniforms } from './aerial-perspective.js';
import { riverCenter, riverWidth } from '../game/river.js';
import { rapidEnergy, breakerPotential, surfaceSlope, waterFieldGLSL } from './water-field.js';

const MAX_PATCHES=120;
const CELL_LENGTH=3.7;
const TWO_PI=Math.PI*2;
const frac=x=>x-Math.floor(x);
// Deterministic, stateless seed: the same breaker returns to the same place
// when chunks stream and when the graphics quality changes.
const hash=(a,b)=>frac(Math.sin(a*127.1+b*311.7)*43758.5453123);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const matrix=new THREE.Matrix4(),pos=new THREE.Vector3(),quaternion=new THREE.Quaternion(),scale=new THREE.Vector3();
const axis=new THREE.Vector3(0,1,0);

function sheetGeometry(){
  const positions=[],uvs=[],indices=[],across=10,along=4;
  for(let j=0;j<=along;j++)for(let i=0;i<=across;i++){
    const u=i/across,v=j/along;
    // Uneven frayed hem instead of a perfect straight rectangular surface.
    const tear=(Math.sin(u*TWO_PI*3.9)*.07+Math.sin(u*TWO_PI*6.4+2.6)*.03)*(v<.5?1:-.65);
    positions.push((u-.5)*2,0,(v-.5)*2+tear);
    uvs.push(u,v);
    if(j<along&&i<across){
      const n=j*(across+1)+i;
      indices.push(n,n+across+1,n+1,n+1,n+across+1,n+across+2);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.name='Torn breaking-wave sheeting';
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.setAttribute('instanceData',new THREE.InstancedBufferAttribute(new Float32Array(MAX_PATCHES*4),4).setUsage(THREE.DynamicDrawUsage));
  return geometry;
}

const vertexShader=/* glsl */`
attribute vec4 instanceData;
uniform float time;
varying vec2 vUv;
varying vec2 vFlow;
varying float vFade;
varying float vLift;
#include <common>
varying vec3 vAerialWorld;
${waterFieldGLSL}
void main(){
  vec3 wp=(modelMatrix*instanceMatrix*vec4(position,1.0)).xyz;
  vec2 surface=wp.xz;
  float edge=1.0-smoothstep(.68,1.0,abs(uv.x-.5)*2.0);
  float phase=instanceData.y;
  float fold=sin(uv.y*3.14159265);
  float reach=(.65+.35*sin(phase+uv.x*5.7+time*.43));
  float curl=instanceData.x*fold*edge*reach;
  float torn=(.75+.25*sin(uv.x*22.0+instanceData.w*6.283+time*.32));
  wp.y=waveHeight(surface,time)+.025+curl*(.19+.23*uv.y)*torn;
  // Lip projects slightly into the downstream current at the high point.
  wp.z+=curl*.29*sin(uv.y*3.14159265);
  vFlow=wp.xz;
  vUv=uv;
  vLift=curl;
  float ends=smoothstep(.0,.11,uv.x)*(1.0-smoothstep(.88,1.0,uv.x));
  float nose=smoothstep(.0,.22,uv.y)*(1.0-smoothstep(.74,1.0,uv.y));
  vFade=instanceData.z*ends*nose*(.82+.18*sin(uv.x*16.3+instanceData.w*6.283));
  vec4 mvPosition=viewMatrix*vec4(wp,1.0);
  gl_Position=projectionMatrix*mvPosition;
  vAerialWorld=wp;
}`;

const fragmentShader=/* glsl */`
uniform float time;
uniform sampler2D flowSampler;
varying vec2 vUv;
varying vec2 vFlow;
varying float vFade;
varying float vLift;
#include <common>
varying vec3 vAerialWorld;
${aerialGLSL}
void main(){
  vec2 uv=vFlow*vec2(.39,.58)+vec2(time*.031,-time*.71);
  vec4 lace=texture2D(flowSampler,uv);
  vec4 fine=texture2D(flowSampler,uv*2.33+vec2(.71,-time*1.17));
  float ragged=lace.b*.64+fine.b*.36;
  float bubbles=lace.a*.56+fine.a*.44;
  float aerated=smoothstep(.26,.64,ragged)*(.58+.42*smoothstep(.31,.72,bubbles));
  // Worn, translucent foam sheets with a brighter, thinner forward rim.
  float lip=exp(-pow((vUv.y-.48)*4.3,2.0));
  float alpha=vFade*clamp(aerated*.79+lip*(.27+.39*aerated),0.0,1.0);
  alpha*=smoothstep(.035,.16,vLift+.045);
  if(alpha<.012)discard;
  vec3 shadowed=vec3(.36,.55,.58),sunlit=vec3(.75,.86,.88);
  vec3 tint=mix(shadowed,sunlit,clamp(.22+.60*lace.a+.18*lip,0.0,1.0));
  if(uAerialMode==1||uAerialMode==2)discard;
  gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(tint,vec3(.40,.57,.82),vAerialWorld),cameraPosition,vAerialWorld),alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

}`;

export class WhitewaterCrests {
  constructor(scene,flowTexture,hydraulicTexture,quality='high',aerialUniforms=createAerialUniforms()){
    this.scene=scene;
    this.material=new THREE.ShaderMaterial({
      name:'Animated breaking-wave foam lips',
      uniforms:{
        ...aerialUniforms,
        time:{value:0},
        flowSampler:{value:flowTexture},
        hydraulicSampler:{value:hydraulicTexture},

      },
      vertexShader,fragmentShader,fog:false,
      transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    });
    this.geometry=sheetGeometry();
    this.mesh=new THREE.InstancedMesh(this.geometry,this.material,MAX_PATCHES);
    this.mesh.name='Breaking crest films';
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=2;
    this.mesh.castShadow=false;
    this.mesh.receiveShadow=false;
    this.quality=quality;
    this.emissionSites=[];
    scene.add(this.mesh);
  }
  update(z,time,obstacles=[],quality=this.quality){
    this.material.uniforms.time.value=time;
    this.quality=quality==='medium'?'balanced':quality;
    const max=this.quality==='high'?MAX_PATCHES:this.quality==='balanced'?70:25;
    const start=Math.floor((z-9)/CELL_LENGTH),end=Math.ceil((z+135)/CELL_LENGTH);
    const data=this.geometry.attributes.instanceData;
    this.emissionSites.length=0;
    let count=0;
    for(let cell=start;cell<=end&&count<max;cell++){
      const zz=(cell+hash(cell,21)*.68)*CELL_LENGTH;
      const center=riverCenter(zz),width=riverWidth(zz);
      for(let lane=0;lane<3&&count<max;lane++){
        const seed=cell*3+lane;
        const offset=(hash(seed,91)*1.8-.9)*width;
        const x=center+offset;
        const energy=rapidEnergy(x,zz);
        // Lips occur only in localized rapid tongues, with genuinely broken gaps.
        const fracture=breakerPotential(x,zz);
        const probability=clamp((energy-.24)*(.25+fracture*1.95),0,.85);
        if(hash(seed,13)>probability)continue;
        const slope=surfaceSlope(x,zz,time)[1];
        // Selection never changes with time: soften instead of popping when
        // the underlying moving wave becomes less steep.
        const slopeFade=clamp((Math.abs(slope)-.055)/.27,0,1);
        const lipStrength=clamp(fracture*.80+.22,.18,.98);
        const xWidth=(1.05+hash(seed,43)*2.7)*(this.quality==='low'?.82:1);
        const longitudinal=.32+hash(seed,53)*.58;
        pos.set(x,0,zz);
        quaternion.setFromAxisAngle(axis,(hash(seed,12)-.5)*.48+Math.sin(zz*.052)*.10);
        scale.set(xWidth,1,longitudinal);
        matrix.compose(pos,quaternion,scale);
        this.mesh.setMatrixAt(count,matrix);
        data.setXYZW(count,
          .48+hash(seed,31)*.52,hash(seed,15)*TWO_PI,
          (.22+hash(seed,25)*.55)*(.12+.88*slopeFade)*lipStrength,hash(seed,18));
        if(zz>z+2&&zz<z+55&&fracture>.22&&slopeFade>.18&&this.emissionSites.length<32)
          this.emissionSites.push({x,z:zz,intensity:fracture*slopeFade});
        count++;
      }
    }
    // Localized lips at the leading face of exposed rocks reinforce the
    // simulated obstacle response without giving every rock a perfect ring.
    for(const o of obstacles){
      if(count>=max)break;
      if(o.type!=='rock'&&o.type!=='log')continue;
      const zz=o.z-(o.radius||.9)*.85;
      if(zz<z-10||zz>z+120)continue;
      const x=o.x,seed=(o.id??zz)*1.2;
      pos.set(x,0,zz);
      quaternion.setFromAxisAngle(axis,(hash(seed,75)-.5)*.35);
      scale.set(Math.max(.75,(o.radius||1)*.78),1,.44);
      matrix.compose(pos,quaternion,scale);
      this.mesh.setMatrixAt(count,matrix);
      data.setXYZW(count,.73,hash(seed,35)*TWO_PI,.60,hash(seed,12));
      if(zz>z+2&&zz<z+55&&this.emissionSites.length<32)
        this.emissionSites.push({x,z:zz,intensity:.83});
      count++;
    }
    this.mesh.count=count;
    this.mesh.visible=count>0;
    if(count){this.mesh.instanceMatrix.needsUpdate=true;data.needsUpdate=true;}
  }
  setQuality(quality){this.quality=quality==='medium'?'balanced':quality;}
  dispose(){this.scene.remove(this.mesh);this.mesh.dispose();this.geometry.dispose();this.material.dispose();}
}
