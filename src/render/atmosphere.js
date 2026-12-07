import * as THREE from 'three';
import { random, riverCenter } from '../game/river.js';
import { aerialGLSL, createAerialUniforms, attachAerialPerspective } from './aerial-perspective.js';

const skyFragment = /* glsl */`
varying vec3 vDirection;
uniform vec3 sunDirection;
uniform float time;
uniform sampler2D cloudSampler;
#include <common>
${aerialGLSL}
void main() {
  vec3 dir = normalize(vDirection);
  float altitude = max(0.0,dir.y);
  vec3 sky = skyAirlight(dir);
  float sun = max(dot(dir,sunDirection),0.0);
  sky += vec3(1.0,.76,.42)*pow(sun,180.0)*.58;
  sky += vec3(3.5,2.8,1.7)*smoothstep(.99935,.99975,sun);
  vec2 p = dir.xz / max(dir.y+.09,.05)*1.3 + vec2(time*.001,0.0);
  float cloud = texture2D(cloudSampler, p * .10625).r;
  float clouds = smoothstep(.56,.77,cloud)*smoothstep(.02,.25,altitude);
  sky = mix(sky,vec3(.90,.90,.79),clouds*.63);
  if(uAerialMode==1)sky=vec3(1.0);
  if(uAerialMode==2)sky=vec3(0.0);
  gl_FragColor=vec4(sky,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A periodic cloud field is baked once; the sky costs one filtered lookup. */
function cloudTexture() {
  const size=256, rng=random(76182), data=new Uint8Array(size*size);
  const lattices=[4,8,16,32,64].map(period=>({period,values:Float32Array.from({length:period*period},()=>rng())}));
  const sample=(field,u,v)=>{
    const {period,values}=field,x=u*period,y=v*period,ix=Math.floor(x),iy=Math.floor(y);
    let fx=x-ix,fy=y-iy;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);
    const x0=((ix%period)+period)%period,y0=((iy%period)+period)%period,x1=(x0+1)%period,y1=(y0+1)%period;
    const a=values[y0*period+x0]*(1-fx)+values[y0*period+x1]*fx;
    const b=values[y1*period+x0]*(1-fx)+values[y1*period+x1]*fx;
    return a*(1-fy)+b*fy;
  };
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size;
    const warpX=(sample(lattices[0],u,v)-.5)*.09,warpY=(sample(lattices[0],u+.31,v+.67)-.5)*.09;
    const field=sample(lattices[1],u+warpX,v+warpY)*.52+sample(lattices[2],u+warpX,v+warpY)*.26+sample(lattices[3],u+warpX,v+warpY)*.13+sample(lattices[4],u+warpX,v+warpY)*.065;
    data[y*size+x]=Math.round(Math.max(0,Math.min(1,field))*255);
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RedFormat,THREE.UnsignedByteType);
  texture.name='Precomputed seamless alpine cloud field';texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.needsUpdate=true;return texture;
}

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
    this.cloudTexture=cloudTexture();
    this.sky=new THREE.Mesh(new THREE.SphereGeometry(1800,32,16),new THREE.ShaderMaterial({
      uniforms:{...aerialUniforms,sunDirection:{value:sunDirection},time:{value:0},cloudSampler:{value:this.cloudTexture}},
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
  update(z,time,camera) {
    this.sky.material.uniforms.time.value=time;
    for(const sprite of this.mist.children) {
      const d=sprite.userData;
      const dz=((d.offset-time*.5)%370+370)%370+100;
      sprite.position.set(riverCenter(z+dz)+d.lateral+Math.sin(time*.07+d.offset)*3,d.height,z+dz);
      const fade=Math.min(1,(dz-100)/55,(470-dz)/65);
      sprite.material.opacity=this.aerialUniforms.uAerialMode.value===0?.035*Math.max(0,fade):0;
    }
    this.birds.forEach((b,i)=>{
      b.visible=this.aerialUniforms.uAerialMode.value===0||this.aerialUniforms.uAerialMode.value===3;
      b.position.set(riverCenter(z+220)+Math.sin(time*.08+i*.5)*40+i*3,49+i*2+Math.sin(time*.5+i),z+220+i*4);
      b.rotation.z=Math.sin(time*2.5+i)*.15;b.scale.setScalar(.55+i*.04);
    });
  }
  setQuality(quality) {this.mist.visible=quality!=='low';}
  dispose(){ this.scene.remove(this.sky,this.mist,...this.birds);this.sky.geometry.dispose();this.sky.material.dispose();this.cloudTexture.dispose();this.mistTexture.dispose(); for(const s of this.mist.children)s.material.dispose();for(const b of this.birds)b.material.dispose();this.birds[0]?.geometry.dispose(); }
}
