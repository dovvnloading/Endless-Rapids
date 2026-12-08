import * as THREE from 'three';
import { random } from '../game/river.js';
import { landHeight, shoreline } from './world.js';

const CELL=24, PER_BANK=5, CHUNKS=8;
export const FIREFLY_CAPACITY=CHUNKS*2*PER_BANK;
export function fireflyCount(quality){return quality==='high'?PER_BANK:quality==='balanced'?3:0;}
/** Stable world-space anchors: crossing a streaming boundary never reseeds
 * remaining insects. Quality tiers retain the same first anchors. */
export function fireflyAnchor(cell,side,index){
  const rng=random(Math.imul(cell,73856093)^Math.imul(side,19349663)^Math.imul(index+1,83492791));
  const z=cell*CELL+2+rng()*(CELL-4),offset=1.3+rng()*5.0;
  return {x:shoreline(z,side)+side*offset,y:landHeight(offset,z,side)+.85+rng()*1.6,z,phase:rng()*Math.PI*2,rate:.48+rng()*.73};
}

/** A single bounded draw of amber motes. No extra scene lights, allocations
 * per particle per frame, collisions, or independent simulation clock. */
export class NightLife {
  constructor(scene){
    this.position=new THREE.BufferAttribute(new Float32Array(FIREFLY_CAPACITY*3),3).setUsage(THREE.DynamicDrawUsage);
    this.pulse=new THREE.BufferAttribute(new Float32Array(FIREFLY_CAPACITY),1).setUsage(THREE.DynamicDrawUsage);
    this.geometry=new THREE.BufferGeometry();this.geometry.setAttribute('position',this.position);this.geometry.setAttribute('pulse',this.pulse);
    this.material=new THREE.ShaderMaterial({
      uniforms:{pixelRatio:{value:1},playerZ:{value:0}},
      vertexShader:`
        attribute float pulse;
        uniform float pixelRatio,playerZ;
        varying float vGlow;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.0);
          float depth=max(1.0,-mv.z);
          float delta=position.z-playerZ;
          vGlow=pulse*smoothstep(2.0,12.0,depth)*(1.0-smoothstep(68.0,118.0,depth))
            *smoothstep(-32.0,-15.0,delta)*(1.0-smoothstep(105.0,142.0,delta));
          gl_PointSize=clamp(76.0/depth,1.5,8.5)*pixelRatio;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader:`
        varying float vGlow;
        void main(){
          float r=length(gl_PointCoord-.5)*2.0;
          float core=exp(-r*r*14.0),halo=exp(-r*r*4.0)*(1.0-smoothstep(.75,1.0,r));
          if(vGlow<.015||r>1.0)discard;
          gl_FragColor=vec4(vec3(1.0,.76,.29)*(core*1.6+halo*.25),vGlow);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent:true,depthWrite:false,depthTest:true,blending:THREE.AdditiveBlending
    });
    this.points=new THREE.Points(this.geometry,this.material);this.points.name='Moonlit banks: fireflies';this.points.frustumCulled=false;this.points.visible=false;scene.add(this.points);
    this.cell=null;this.anchors=[];
  }
  update(z,time,{night,quality,weather,pixelRatio,motion,beauty}){
    const count=fireflyCount(quality),visibility=(1-weather.rain)*(1-weather.storm)*(1-weather.fog*.65);
    this.points.visible=Boolean(night&&beauty&&count&&visibility>.10);
    if(!this.points.visible)return;
    const cell=Math.floor(z/CELL)-1;
    if(cell!==this.cell||count!==this.count){
      this.cell=cell;this.count=count;this.anchors=[];
      for(let i=0;i<CHUNKS;i++)for(const side of [-1,1])for(let n=0;n<count;n++)this.anchors.push(fireflyAnchor(cell+i,side,n));
      this.geometry.setDrawRange(0,this.anchors.length);
    }
    this.material.uniforms.pixelRatio.value=pixelRatio;this.material.uniforms.playerZ.value=z;
    const t=motion?time:0;
    for(let i=0;i<this.anchors.length;i++){
      const a=this.anchors[i],p=a.phase+t*a.rate;
      this.position.setXYZ(i,a.x+Math.sin(p)*.48,a.y+Math.sin(p*.73+a.phase)*.28,a.z+Math.cos(p*.82)*.62);
      this.pulse.setX(i,(motion?.13+.87*Math.pow(.5+.5*Math.sin(p*1.6),4):.46)*visibility);
    }
    this.position.needsUpdate=this.pulse.needsUpdate=true;
  }
  dispose(){this.points.removeFromParent();this.geometry.dispose();this.material.dispose();}
}
