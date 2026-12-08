import * as THREE from 'three';
import { aerialGLSL, createAerialUniforms } from './aerial-perspective.js';
import { riverCenter, riverWidth } from '../game/river.js';
import { waterFieldGLSL } from './water-field.js';

const MAX_RIBBONS=112;
const TAU=Math.PI*2;
const hash=(a,b)=>{
  const h=Math.sin(a*127.1+b*311.7)*43758.5453;
  return h-Math.floor(h);
};
const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),scale=new THREE.Vector3(),
  rotation=new THREE.Quaternion(),axis=new THREE.Vector3(0,1,0);

function ribbonGeometry(){
  const p=[],uv=[],idx=[],across=4,along=16;
  for(let i=0;i<=along;i++)for(let j=0;j<=across;j++){
    const u=j/across,v=i/along;
    p.push((u-.5)*2,0,v);
    uv.push(u,v);
    if(i<along&&j<across){
      const k=i*(across+1)+j;
      idx.push(k,k+across+1,k+1,k+1,k+across+1,k+across+2);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.name='World-adhering turbulent foam ribbons';
  geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(idx);
  geo.setAttribute('ribbonData',new THREE.InstancedBufferAttribute(new Float32Array(MAX_RIBBONS*4),4).setUsage(THREE.DynamicDrawUsage));
  return geo;
}
const vertexShader=/* glsl */`
attribute vec4 ribbonData;
uniform float time;
varying vec2 vUv;
varying vec2 vWorld;
varying float vOpacity;
varying float vBank;
varying float vSeed;
#include <common>
varying vec3 vAerialWorld;
${waterFieldGLSL}
void main(){
  float bank=step(abs(ribbonData.x),1.5);
  float signSide=sign(ribbonData.x);
  float v=uv.y;
  vec3 p=(modelMatrix*instanceMatrix*vec4(position,1.0)).xyz;
  float phase=ribbonData.w*6.2831853;
  // Shoreline streaks follow the actual curved bank geometry, while the
  // downstream lee of an obstruction rolls and wanders laterally.
  if(bank>.5){
    float dz=p.z-ribbonData.y;
    p.x+=riverCenterAt(p.z)-riverCenterAt(ribbonData.y);
    p.x+=signSide*(riverWidthAt(p.z)-riverWidthAt(ribbonData.y));
    p.x+=signSide*.14*sin(v*8.6+phase+time*.25)*v;
    p.x+=.16*sin(v*4.5+phase)*v;
  }else{
    float turn=v*(.25+1.55*v);
    p.x+=signSide*turn*(.65+.35*sin(v*5.7+phase-time*.32));
    p.z+=.15*sin(v*5.5+phase)*v;
  }
  vBank=bank;
  vUv=uv;
  vWorld=p.xz;
  vSeed=phase;
  // All ribbons rise and fall with the same displaced world-space surface.
  p.y=waveHeight(p.xz,time)+.018+.008*sin(v*15.0+phase+time*2.1);
  float ends=smoothstep(.02,.16,v)*(1.0-smoothstep(.74,1.0,v));
  float edges=smoothstep(0.0,.28,uv.x)*(1.0-smoothstep(.72,1.0,uv.x));
  vOpacity=ribbonData.z*ends*edges;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
  vec4 mvPosition=viewMatrix*vec4(p,1.0);
  vAerialWorld=p;
}`;

const fragmentShader=/* glsl */`
uniform float time;
uniform sampler2D flowSampler;
varying vec2 vUv;
varying vec2 vWorld;
varying float vOpacity;
varying float vBank;
varying float vSeed;
#include <common>
varying vec3 vAerialWorld;
${aerialGLSL}
void main(){
  vec2 warped=vWorld*vec2(.29,.36)+vec2(vSeed*.23,-time*.72);
  vec4 a=texture2D(flowSampler,warped);
  vec4 b=texture2D(flowSampler,warped*2.07+vec2(.31,-time*.93));
  float bubbles=smoothstep(.29,.70,a.b*.52+b.b*.48);
  float breakup=smoothstep(.37,.74,a.a*.47+b.a*.53);
  float strand=smoothstep(.28,.73,bubbles*.66+breakup*.34);
  // Fractured whitewater interior, leaving dark water visible through gaps.
  float perforation=smoothstep(.23,.82,bubbles*.62+breakup*.38);
  float fringe=1.0-smoothstep(.11,.40,abs(vUv.x-.5));
  // Preserve perforations but keep enough optical density to register from
  // the moving kayak; the original two hard multiplications made it vanish.
  float alpha=vOpacity*(.22+.78*strand)*(.34+.66*perforation);
  alpha*=mix(.96,.75,vBank);
  if(alpha<.035)discard;
  vec3 cold=vec3(.42,.56,.61),white=vec3(.81,.89,.89);
  vec3 tint=mix(cold,white,clamp(.31+.42*breakup+.25*fringe,0.0,1.0));
  if(uAerialMode==1||uAerialMode==2)discard;
  gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(tint,vec3(.40,.57,.82),vAerialWorld),cameraPosition,vAerialWorld),alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

}`;

export class FoamRibbons {
  constructor(scene,flow,hydraulic,quality='high',aerialUniforms=createAerialUniforms()){
    this.scene=scene;
    this.material=new THREE.ShaderMaterial({
      name:'Turbulent shoreline swash and rock recirculation',
      uniforms:{
        ...aerialUniforms,
        time:{value:0},flowSampler:{value:flow},hydraulicSampler:{value:hydraulic},

      },
      vertexShader,fragmentShader,
      fog:false,transparent:true,side:THREE.DoubleSide,depthWrite:false,depthTest:true
    });
    this.geometry=ribbonGeometry();
    this.mesh=new THREE.InstancedMesh(this.geometry,this.material,MAX_RIBBONS);
    this.mesh.name='Curled eddy tails and shoreline foam';
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=1;
    this.mesh.castShadow=false;
    this.mesh.receiveShadow=false;
    this.quality=quality;
    this.bankCount=0;
    this.eddyCount=0;
    scene.add(this.mesh);
  }
  update(z,time,obstacles=[],quality=this.quality){
    this.quality=quality==='medium'?'balanced':quality;
    this.material.uniforms.time.value=time;
    const cap=this.quality==='high'?MAX_RIBBONS:this.quality==='balanced'?66:27;
    const data=this.geometry.attributes.ribbonData;
    let count=0,bank=0,eddy=0;
    const append=(x,zz,width,length,angle,kind,origin,opacity,phase)=>{
      if(count>=cap)return;
      position.set(x,0,zz);
      rotation.setFromAxisAngle(axis,angle);
      scale.set(width,1,length);
      matrix.compose(position,rotation,scale);
      this.mesh.setMatrixAt(count,matrix);
      data.setXYZW(count,kind,origin,opacity,phase);
      count++;
    };
    // Short, sparse foam streaks rooted in the channel's two curved banks,
    // not one unbroken, uniformly white ring around the river.
    const cellLength=this.quality==='low'?13:9.5;
    const start=Math.floor((z-12)/cellLength),end=Math.ceil((z+120)/cellLength);
    for(let cell=start;cell<=end&&count<cap;cell++){
      for(const side of [-1,1]){
        const seed=cell*2+side;
        if(hash(seed,17)>.72)continue;
        const zz=cell*cellLength+hash(seed,23)*cellLength;
        const x=riverCenter(zz)+side*(riverWidth(zz)-.55-hash(seed,13)*.54);
        const opacity=.43+hash(seed,19)*.29;
        const dx=(riverCenter(zz+2)-riverCenter(zz-2))/4;
        append(x,zz,.55+hash(seed,11)*.83,2.8+hash(seed,37)*3.9,
          -Math.atan(dx),side,zz,opacity,hash(seed,41));
        bank++;
      }
    }
    // Paired lee eddies trail exposed boulders and logs. Their asymmetry is
    // stable for a given obstacle, but interior foam advects continuously.
    for(const o of obstacles){
      if(count>=cap)break;
      if((o.type!=='rock'&&o.type!=='log')||o.z<z-13||o.z>z+125)continue;
      const radius=Math.max(.34,o.radius||.85),length=o.type==='log'?(o.length||3.5)*.32:0;
      const baseId=(o.id??Math.floor(o.z*14));
      for(const side of [-1,1]){
        if(count>=cap)break;
        const zz=o.z+radius*.66+(hash(baseId,51)+.30)*.55;
        const x=o.x+side*(radius*.61+length*.48);
        const scaleWidth=(radius*.43+.22)*(side<0?.91:1.10);
        append(x,zz,scaleWidth,3.8+radius*3.1+hash(baseId,53)*2.6,
          (hash(baseId,34)-.5)*.34,side*2,zz,.55+hash(baseId,61)*.30,hash(baseId,31+side));
        eddy++;
      }
    }
    this.mesh.count=count;
    this.mesh.visible=count>0;
    this.bankCount=bank;
    this.eddyCount=eddy;
    if(count){this.mesh.instanceMatrix.needsUpdate=true;data.needsUpdate=true;}
    return count;
  }
  setQuality(quality){this.quality=quality==='medium'?'balanced':quality;}
  dispose(){this.scene.remove(this.mesh);this.mesh.dispose();this.geometry.dispose();this.material.dispose();}
}
