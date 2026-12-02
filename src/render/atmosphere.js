import * as THREE from 'three';
import { random, riverCenter } from '../game/river.js';

const skyFragment = /* glsl */`
varying vec3 vDirection;
uniform vec3 sunDirection;
uniform float time;
#include <common>
float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p) { vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y); }
float fbm(vec2 p) { return noise(p)*.52+noise(p*2.01)*.26+noise(p*4.02)*.13+noise(p*8.04)*.065; }
void main() {
  vec3 dir = normalize(vDirection);
  float altitude = max(0.0,dir.y);
  vec3 horizon = vec3(.68,.78,.81);
  vec3 zenith = vec3(.10,.30,.49);
  vec3 sky = mix(horizon,zenith,pow(altitude,.48));
  float sun = max(dot(dir,sunDirection),0.0);
  sky += vec3(.95,.69,.34)*pow(sun,16.0)*.34;
  sky += vec3(1.0,.76,.42)*pow(sun,180.0)*.58;
  sky += vec3(3.5,2.8,1.7)*smoothstep(.99935,.99975,sun);
  vec2 p = dir.xz / max(dir.y+.09,.05)*1.3 + vec2(time*.001,0.0);
  float cloud = fbm(p*.85+fbm(p*1.4)*.7);
  float clouds = smoothstep(.56,.77,cloud)*smoothstep(.02,.25,altitude);
  sky = mix(sky,vec3(.90,.90,.79),clouds*.63);
  gl_FragColor=vec4(sky,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function mistTexture() {
  const size = 128, data = new Uint8Array(size*size*4);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const dx=(x-size/2)/(size/2),dy=(y-size/2)/(size/2);
    const a=Math.pow(Math.max(0,1-Math.sqrt(dx*dx+dy*dy)),2.5);
    const i=(y*size+x)*4; data[i]=data[i+1]=data[i+2]=255;data[i+3]=a*255;
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.needsUpdate=true;texture.magFilter=THREE.LinearFilter;return texture;
}

export class Atmosphere {
  constructor(scene, sunDirection) {
    this.scene=scene;
    this.sky=new THREE.Mesh(new THREE.SphereGeometry(1800,32,16),new THREE.ShaderMaterial({
      uniforms:{sunDirection:{value:sunDirection},time:{value:0}},
      vertexShader:'varying vec3 vDirection; void main(){ vDirection=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position=p.xyww; }',
      fragmentShader:skyFragment,side:THREE.BackSide,depthWrite:false,fog:false,
    }));
    this.sky.renderOrder=-100;
    this.sky.frustumCulled=false;
    scene.add(this.sky);
    const rng=random(611);
    this.mistTexture=mistTexture();
    this.mist=new THREE.Group();
    for(let i=0;i<23;i++) {
      const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:this.mistTexture,color:0xc4ddd0,transparent:true,opacity:.10,depthWrite:false,blending:THREE.NormalBlending}));
      sprite.userData={offset:rng()*480,lateral:(rng()-.5)*40,height:2+rng()*9,size:24+rng()*42};
      sprite.scale.set(sprite.userData.size,sprite.userData.size*.31,1);this.mist.add(sprite);
    }
    scene.add(this.mist);
    // Distant swifts: recognizable organic life without an external asset.
    const birdGeometry=new THREE.BufferGeometry();
    birdGeometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,0,-.2,.13,0,0,0,0,.2,.13,0,1,0,0],3));
    this.birds=Array.from({length:7},(_,i)=>{
      const bird=new THREE.Line(birdGeometry,new THREE.LineBasicMaterial({color:0x334c4c,transparent:true,opacity:.65}));
      bird.userData={index:i};scene.add(bird);return bird;
    });
  }
  update(z,time,camera) {
    this.sky.position.copy(camera.position);this.sky.material.uniforms.time.value=time;
    for(const sprite of this.mist.children) {
      const d=sprite.userData;
      const dz=((d.offset-time*.7)%470+470)%470+30;
      sprite.position.set(riverCenter(z+dz)+d.lateral+Math.sin(time*.07+d.offset)*3,d.height,z+dz);
      sprite.material.opacity=.065*Math.min(1,dz/45);
    }
    this.birds.forEach((b,i)=>{
      b.position.set(riverCenter(z+220)+Math.sin(time*.08+i*.5)*40+i*3,49+i*2+Math.sin(time*.5+i),z+220+i*4);
      b.rotation.z=Math.sin(time*2.5+i)*.15;b.scale.setScalar(.55+i*.04);
    });
  }
  setQuality(quality) {this.mist.visible=quality!=='low';}
  dispose(){ this.sky.geometry.dispose();this.sky.material.dispose();this.mistTexture.dispose(); for(const s of this.mist.children)s.material.dispose();for(const b of this.birds)b.material.dispose();this.birds[0]?.geometry.dispose(); }
}
