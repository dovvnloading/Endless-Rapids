import * as THREE from 'three';
import { random, riverCenter } from '../game/river.js';
import { aerialGLSL, createAerialUniforms, attachAerialPerspective } from './aerial-perspective.js';
import { createWeatherTexture, createWeatherUniforms, weatherQuality, weatherGLSL } from './sky-weather.js';
import { weatherVisualState } from './weather-effects.js';
import { AERIAL_DEFAULTS } from './aerial-perspective.js';

const skyFragment = /* glsl */`
varying vec3 vDirection;
uniform vec3 sunDirection;
uniform float time;
#include <common>
${aerialGLSL}
${weatherGLSL}
void main() {
  vec3 dir = normalize(vDirection);
  vec3 sky = skyAirlight(dir);
  float sun = max(dot(dir,sunDirection),0.0);
  if(uAerialNight>.5){
    sky+=starRadiance(dir,sunDirection)*(1.0-uWeatherFront*.88);
    sky+=moonRadiance(dir,sunDirection)*(1.0-uWeatherFront*.86);
  }else{
    sky += vec3(1.0,.76,.42)*pow(sun,180.0)*.58*(1.0-uWeatherFront*.92);
    sky += vec3(3.5,2.8,1.7)*smoothstep(.99935,.99975,sun)*(1.0-uWeatherFront*.96);
  }
  sky = weatherSky(dir,cameraPosition,sky,sunDirection);
  if(uAerialMode==1)sky=vec3(1.0);
  if(uAerialMode==2)sky=vec3(0.0);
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
  constructor(scene, sunDirection, aerialUniforms=createAerialUniforms(sunDirection)) {
    this.scene=scene;this.aerialUniforms=aerialUniforms;
    this.cloudTexture=createWeatherTexture();this.weatherUniforms=createWeatherUniforms(this.cloudTexture);
    this.weatherUniforms.uWeatherNight=aerialUniforms.uAerialNight;
    this.sky=new THREE.Mesh(new THREE.SphereGeometry(1800,48,24),new THREE.ShaderMaterial({
      uniforms:{...aerialUniforms,...this.weatherUniforms,sunDirection:{value:sunDirection},time:{value:0}},
      vertexShader:'varying vec3 vDirection; void main(){ vDirection=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0); gl_Position=p.xyww; }',
      fragmentShader:skyFragment,side:THREE.BackSide,depthWrite:false,fog:false,
    }));
    this.sky.renderOrder=1000;
    this.sky.frustumCulled=false;
    scene.add(this.sky);
    const rng=random(611);
    this.mistTexture=mistTexture();
    this.mist=new THREE.Group();
    for(let i=0;i<12;i++) {
      const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:this.mistTexture,color:new THREE.Color().setRGB(.28,.43,.50),transparent:true,opacity:.035,depthWrite:false,blending:THREE.NormalBlending}));
      sprite.userData={offset:rng()*370,lateral:(rng()-.5)*46,height:.6+rng()*3.8,size:22+rng()*36};
      sprite.scale.set(sprite.userData.size,sprite.userData.size*.31,1);this.mist.add(sprite);
    }
    scene.add(this.mist);
    // Distant swifts: recognizable organic life without an external asset.
    const birdGeometry=new THREE.BufferGeometry();
    birdGeometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,0,-.2,.13,0,0,0,0,.2,.13,0,1,0,0],3));
    this.birds=Array.from({length:7},(_,i)=>{
      const bird=new THREE.Line(birdGeometry,new THREE.LineBasicMaterial({color:0x334c4c,transparent:true,opacity:.65}));
      attachAerialPerspective(bird.material,this.aerialUniforms);
      bird.userData={index:i};scene.add(bird);return bird;
    });
  }
  update(z,time,camera,weather=null,motion=true) {
    this.sky.material.uniforms.time.value=time;this.weatherUniforms.uWeatherTime.value=time;
    const conditions=weatherVisualState(weather,motion);
    const front=Math.min(1,conditions.storm*.82+conditions.rain*.34+conditions.fog*.20);
    this.weatherUniforms.uWeatherFront.value=front;
    this.weatherUniforms.uWeatherWind.value=conditions.wind;
    this.weatherUniforms.uWeatherFlash.value=conditions.lightning;
    this.aerialUniforms.uAerialWeather.value.set(front,conditions.lightning);
    // Keep the first 22 metres clear in every front. Fog reduces scouting range
    // while the immediate dodge window and near water remain readable.
    this.aerialUniforms.uAerialDensity.value.set(AERIAL_DEFAULTS.air+conditions.fog*.0015+conditions.rain*.00055,
      AERIAL_DEFAULTS.valley+conditions.fog*.016+conditions.rain*.003,AERIAL_DEFAULTS.falloff);
    const night=this.aerialUniforms.uAerialNight.value>.5;
    for(const sprite of this.mist.children) {
      sprite.material.color.setRGB(night?.055:.28,night?.092:.43,night?.16:.50);
      const d=sprite.userData;
      const dz=((d.offset-time*.5)%370+370)%370+100;
      sprite.position.set(riverCenter(z+dz)+d.lateral+Math.sin(time*.07+d.offset)*3+conditions.wind*3,d.height,z+dz);
      const fade=Math.min(1,(dz-100)/55,(470-dz)/65);
      sprite.material.opacity=this.aerialUniforms.uAerialMode.value===0?(.035+conditions.fog*.070+conditions.rain*.022)*Math.max(0,fade)*(night?1.30:1):0;
    }
    this.birds.forEach((b,i)=>{
      b.visible=(this.aerialUniforms.uAerialMode.value===0||this.aerialUniforms.uAerialMode.value===3)&&conditions.storm<.6&&!night;
      b.position.set(riverCenter(z+220)+Math.sin(time*.08+i*.5)*40+i*3,49+i*2+Math.sin(time*.5+i),z+220+i*4);
      b.rotation.z=Math.sin(time*2.5+i)*.15;b.scale.setScalar(.55+i*.04);
    });
  }
  setQuality(quality) {this.mist.visible=quality!=='low';this.weatherUniforms.uWeatherQuality.value=weatherQuality(quality);}
  dispose(){ this.scene.remove(this.sky,this.mist,...this.birds);this.sky.geometry.dispose();this.sky.material.dispose();this.cloudTexture.dispose();this.mistTexture.dispose(); for(const s of this.mist.children)s.material.dispose();for(const b of this.birds)b.material.dispose();this.birds[0]?.geometry.dispose(); }
}
