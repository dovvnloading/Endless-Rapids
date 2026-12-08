import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createPhotoLens, updatePhotoLens } from './photo-lens.js';
import { RiverWorld } from './world.js';
import { createKayak } from './kayak.js';
import { GhostKayak } from './ghost-kayak.js';
import { TrialFinish } from './trial-finish.js';
import { RiverWater } from './water.js';
import { kayakSurfacePose } from './water-field.js';
import { Atmosphere } from './atmosphere.js';
import { createAerialUniforms, AERIAL_MODES, attachAerialToObject } from './aerial-perspective.js';
import { RiverProps } from './props.js';
import { RiverParticles } from './particles.js';
import { RiverLife } from './river-life.js';
import { WeatherEffects } from './weather-effects.js';
import { RapidWater, rapidHullPose } from './rapid-water.js';
import { riverCenter, damp } from '../game/river.js';
import { lightingProfile, normalizeLighting } from './night-lighting.js';
import { NightLife } from './night-life.js';
import { NightLocalLights, lampFogDensity } from './night-local-lights.js';

export class GameRenderer {
  constructor(canvas,{quality='high',shake=true,lighting='day',headlamp=true}={}) {
    this.canvas=canvas;this.quality=quality;this.shakeEnabled=shake;this.hitShake=0;this.time=0;this.transition=0;this.pointer={x:0,y:0};this.lowFrames=0;this.needsRender=true;
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false});
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.03;
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;this.renderer.info.autoReset=false;
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color().setRGB(.28,.43,.50);
    this.camera=new THREE.PerspectiveCamera(55,1,.35,2400);
    this.camera.position.set(riverCenter(0)+9,6.4,-12);this.camera.lookAt(riverCenter(30),1.4,30);
    this.cameraTarget=new THREE.Vector3();this.targetPosition=new THREE.Vector3();this.lookTarget=new THREE.Vector3(riverCenter(30),1.4,30);
    this.sunDirection=new THREE.Vector3(-.4,.38,.835).normalize();
    this.hemisphere=new THREE.HemisphereLight(0xd5eeeb,0x606647,1.65);this.scene.add(this.hemisphere);
    this.sun=new THREE.DirectionalLight(0xffdda9,3.2);this.sun.castShadow=true;
    this.sun.shadow.mapSize.set(2048,2048);Object.assign(this.sun.shadow.camera,{left:-55,right:55,top:65,bottom:-45,near:1,far:250});
    this.sun.shadow.bias=-.00035;this.sun.shadow.normalBias=.12;this.sun.shadow.radius=2;
    this.scene.add(this.sun);this.scene.add(this.sun.target);
    this.fill=new THREE.DirectionalLight(0xc7e1ed,1.35);this.scene.add(this.fill);this.scene.add(this.fill.target);
    this.ambient=new THREE.AmbientLight(0xbcd7d0,.2);this.scene.add(this.ambient);
    this.aerialUniforms=createAerialUniforms(this.sunDirection);
    this.atmosphere=new Atmosphere(this.scene,this.sunDirection,this.aerialUniforms);this.environment=this.createEnvironment();this.scene.environment=this.environment.texture;this.scene.environmentIntensity=.45;
    this.water=new RiverWater(this.scene,this.sunDirection,quality,this.aerialUniforms,this.atmosphere.weatherUniforms);this.world=new RiverWorld(this.scene,{quality,aerialUniforms:this.aerialUniforms,bedTexture:this.water.bed,weatherUniforms:this.atmosphere.weatherUniforms});
    this.rapids=new RapidWater(this.scene,this.water.flow,this.water.hydraulic,this.aerialUniforms);
    this.weather=new WeatherEffects(this.scene,this.aerialUniforms,quality);
    this.nightLife=new NightLife(this.scene);
    this.water.reflectionExclusions=[this.rapids.root,this.weather.ripples,this.nightLife.points];
    this.props=new RiverProps(this.scene,this.aerialUniforms);this.kayak=createKayak();attachAerialToObject(this.kayak.group,this.aerialUniforms);this.scene.add(this.kayak.group);
    this.localLights=new NightLocalLights(this.scene,this.kayak.group,this.aerialUniforms);
    this.headlampEnabled=headlamp!==false;
    this.particles=new RiverParticles(this.scene,this.aerialUniforms);
    this.riverLife=new RiverLife(this.scene,{quality,aerialUniforms:this.aerialUniforms});
    this.composer=new EffectComposer(this.renderer);this.renderPass=new RenderPass(this.scene,this.camera);this.composer.addPass(this.renderPass);
    this.photoMode=null;this.photoLens=createPhotoLens();this.composer.addPass(this.photoLens);
    this.bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.16,.45,1.15);this.composer.addPass(this.bloom);
    this.output=new OutputPass();this.composer.addPass(this.output);
    this.setLighting(lighting);this.setQuality(quality);this.resize();this._resize=()=>this.resize();window.addEventListener('resize',this._resize);
  }
  createEnvironment(night=false) {
    const width=256,height=128,data=new Uint8Array(width*height*4);
    const horizon=night?new THREE.Color().setRGB(.040,.067,.115):new THREE.Color().setRGB(.28,.43,.50),zenith=night?new THREE.Color().setRGB(.0035,.009,.027):new THREE.Color().setRGB(.060,.18,.34),ground=new THREE.Color(night?0x131b2c:0x28372b),forest=new THREE.Color(night?0x30465e:0x7e9e7c),c=new THREE.Color();
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const h=1-y/height,sky=h>.5,t=sky?(h-.5)*2:h*2;
      c.lerpColors(sky?horizon:ground,sky?zenith:forest,t);
      const i=(y*width+x)*4;data[i]=c.r*255;data[i+1]=c.g*255;data[i+2]=c.b*255;data[i+3]=255;
    }
    const texture=new THREE.DataTexture(data,width,height,THREE.RGBAFormat);texture.mapping=THREE.EquirectangularReflectionMapping;texture.needsUpdate=true;
    const pmrem=new THREE.PMREMGenerator(this.renderer),environment=pmrem.fromEquirectangular(texture);
    texture.dispose();pmrem.dispose();return environment;
  }
  setLighting(value) {
    const lighting=normalizeLighting(value);
    if(this.lighting===lighting)return;
    this.lighting=lighting;const night=lighting==='night',profile=lightingProfile(lighting);
    this.lightProfile=profile;this.aerialUniforms.uAerialNight.value=night?1:0;
    this.sunDirection.fromArray(profile.direction).normalize();
    this.sun.color.setHex(profile.sun);this.hemisphere.color.setHex(profile.sky);
    this.hemisphere.groundColor.setHex(profile.ground);this.fill.color.setHex(profile.fillColor);
    this.ambient.color.setHex(profile.ambientColor);this.ambient.intensity=profile.ambient;
    // Lazy second PMREM; no extra texture allocation in daylight-only sessions.
    if(night&&!this.nightEnvironment)this.nightEnvironment=this.createEnvironment(true);
    this.scene.environment=(night?this.nightEnvironment:this.environment).texture;
    const water=this.water.mesh.material.uniforms;
    water.sunDirection.value.copy(this.sunDirection);water.sunColor.value.setHex(night?0xaecaff:0xffecd2).multiplyScalar(night?.66:1);
    this.props.setNight(night);this.riverLife.setNight(night);
    this.water.reflectionBudget.invalidate();this.syncPhotoEffects();this.needsRender=true;
  }
  setQuality(quality) {
    this.quality=quality;this.dynamicScale=1;this.renderer.shadowMap.enabled=quality!=='low';this.sun.castShadow=quality!=='low';
    this.syncPhotoEffects();
    this.world?.setQuality(quality);this.water?.setQuality(quality);this.weather?.setQuality(quality);this.atmosphere?.setQuality(quality);this.riverLife?.setQuality(quality);this.resize();
  }
  resize() {
    this.needsRender=true;
    const w=window.innerWidth,h=window.innerHeight,cap=this.quality==='high'?1.55:this.quality==='balanced'?1.15:.8;
    this.pixelRatio=Math.min(window.devicePixelRatio||1,cap)*(this.dynamicScale||1);
    this.renderer.setPixelRatio(this.pixelRatio);this.renderer.setSize(w,h,false);
    this.composer?.setPixelRatio(this.pixelRatio);this.composer?.setSize(w,h);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    if(this.particles)this.particles.material.uniforms.pixelRatio.value=this.pixelRatio;
  }
  setAtmosphereMode(mode='beauty'){
    const next=Object.hasOwn(AERIAL_MODES,mode)?AERIAL_MODES[mode]:AERIAL_MODES.beauty;
    if(next!==this.aerialUniforms.uAerialMode.value)this.water.reflectionBudget.invalidate();
    this.aerialUniforms.uAerialMode.value=next;
    const diagnostic=next===AERIAL_MODES.depth||next===AERIAL_MODES.transmittance;
    this.renderer.toneMapping=diagnostic?THREE.NoToneMapping:THREE.ACESFilmicToneMapping;
    this.particles.points.visible=!diagnostic;
    this.syncPhotoEffects();
    this.needsRender=true;
  }
  syncPhotoEffects(){
    const beauty=this.aerialUniforms.uAerialMode.value===AERIAL_MODES.beauty;
    const enabled=Boolean(this.photoMode)&&beauty,glow=enabled?this.photoMode.glow:0;
    this.photoLens.enabled=enabled;
    this.bloom.enabled=beauty&&(enabled||this.quality!=='low');
    const profile=this.lightProfile||lightingProfile('day');
    this.bloom.strength=profile.bloom+(this.lighting==='night'?.40:.74)*glow;
    this.bloom.radius=.45+.20*Math.min(1,glow);
    this.bloom.threshold=enabled?profile.threshold-.42*Math.min(1,glow):profile.threshold;
    this.renderer.toneMappingExposure=profile.exposure*(enabled?2**this.photoMode.exposure:1);
  }
  setPhotoMode(photo){
    if(this.photoMode===photo)return;
    this.photoMode=photo;
    this.syncPhotoEffects();
    this.water.reflectionBudget.invalidate();
    if(!photo){
      // Restore the normal chase framing immediately, even when pausing or
      // finishing during photography (the next render may have zero dt).
      this.camera.position.copy(this.targetPosition);
      this.camera.lookAt(this.lookTarget);
      this.camera.fov=59;this.camera.updateProjectionMatrix();
    }
    this.needsRender=true;
  }
  applyPhotoCamera(state,center){
    const photo=this.photoMode;
    this.camera.position.set(state.x*.72+center*.28,photo.height,state.z-10.5);
    const c=Math.cos(photo.pitch);
    this.cameraTarget.set(-Math.sin(photo.yaw)*c,Math.sin(photo.pitch),Math.cos(photo.yaw)*c).add(this.camera.position);
    this.camera.lookAt(this.cameraTarget);
    this.camera.fov=photo.fov;this.camera.updateProjectionMatrix();
    this.syncPhotoEffects();
    updatePhotoLens(this.photoLens,this.camera,this.sunDirection,photo,this.canvas.width,this.canvas.height);
    if(this.lighting==='night')this.photoLens.uniforms.glare.value=0;
  }
  capturePhoto(){
    if(!this.photoMode||!this.photoLens.enabled)return Promise.reject(Error('Photography is not active'));
    // Render and read the drawing buffer in the same task. No
    // preserveDrawingBuffer performance penalty during ordinary gameplay.
    return new Promise((resolve,reject)=>{
      try{
        this.syncPhotoEffects();
        updatePhotoLens(this.photoLens,this.camera,this.sunDirection,this.photoMode,this.canvas.width,this.canvas.height);
        if(this.lighting==='night')this.photoLens.uniforms.glare.value=0;
        this.composer.render();
        this.canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Canvas capture failed')),'image/png');
      }catch(error){reject(error);}
    });
  }
  setShake(enabled){if(this.shakeEnabled!==enabled)this.needsRender=true;this.shakeEnabled=enabled;}
  setHeadlamp(enabled){
    enabled=enabled!==false;if(enabled===this.headlampEnabled)return;
    this.headlampEnabled=enabled;this.water.reflectionBudget.invalidate();this.needsRender=true;
  }
  setPointer(x,y){this.pointer.x=x;this.pointer.y=y;}
  event(event) {
    if(event.type==='hit'){this.hitShake=.4;this.particles.burst(event.x??this.kayak.group.position.x,event.z??this.kayak.group.position.z,'hit');}
    if(event.type==='gate'||event.type==='pickup')this.particles.burst(event.x??this.kayak.group.position.x,event.z??this.kayak.group.position.z,'gate');
    if(event.type==='perfect-brace'||event.type==='brace')this.particles.burst(event.x??this.kayak.group.position.x,event.z??this.kayak.group.position.z,'brace');
  }
  invalidate(){this.needsRender=true;}
  reset(){this.transition=0;this.hitShake=0;this.water?.reset();this.props?.reset();this.rapids?.reset();this.weather?.reset();this.particles?.reset();this.riverLife?.reset();if(this.ghost)this.ghost.group.visible=false;if(this.trialFinish)this.trialFinish.group.visible=false;this.needsRender=true;}
  update(dt,state,objects,screen='playing',frameDt=dt,encounters=[],ghostPose=null,finishDistance=null) {
    // Results, like pause, freeze the scene. Render once on entry or invalidation.
    if((screen==='paused'||screen==='results')&&this.lastScreen===screen&&!this.needsRender)return;
    const frameStart=performance.now();
    const menu=screen==='menu',paused=screen==='paused'||screen==='results',animate=paused?0:dt;
    this.time+=animate;this.transition=damp(this.transition,menu?0:1,2,dt);const t=this.time;
    const weather=this.weather.update(state,this.shakeEnabled,this.pixelRatio);
    const overcast=Math.min(1,weather.storm*.80+weather.rain*.36+weather.fog*.18);
    const profile=this.lightProfile;
    this.sun.intensity=profile.key*(1-overcast*.79)+weather.lightning*.9;
    this.hemisphere.intensity=profile.hemi-overcast*.26+weather.lightning*.25;
    this.fill.intensity=profile.fill-overcast*.36+weather.lightning*.3;
    this.scene.environmentIntensity=profile.environment-overcast*.17;
    this.atmosphere.update(state.z,t,this.camera,state.weather,this.shakeEnabled);
    this.rapids.update(state,t);
    this.world.setEncounters(encounters);this.world.update(state.z,t,state.biomeIndex||0);this.props.update(objects,t);this.riverLife.update(encounters,t,state);
    const hull=kayakSurfacePose(state.x,state.z,t,state.steer||0);
    const whitewater=rapidHullPose(state.x,state.z,t,state.rapids||[]),brace=state.bracing?.54:1;
    hull.height+=whitewater.height;hull.pitch+=whitewater.pitch*brace;hull.roll+=whitewater.roll*brace;
    this.kayak.group.position.set(state.x,damp(this.kayak.group.position.y,hull.height,9,dt),state.z);
    this.kayak.group.rotation.y=damp(this.kayak.group.rotation.y,(state.steer||0)*.19,5,dt);
    this.kayak.group.rotation.z=damp(this.kayak.group.rotation.z,hull.roll,6,dt);
    this.kayak.group.rotation.x=damp(this.kayak.group.rotation.x,hull.pitch,7,dt);
    this.kayak.update(t,state.steer||0,paused?0:state.speed,state.boosting);
    if(ghostPose&&!this.ghost){this.ghost=new GhostKayak(this.scene);attachAerialToObject(this.ghost.group,this.aerialUniforms);}
    this.ghost?.update(t,ghostPose,state);
    if(Number.isFinite(finishDistance)&&!this.trialFinish){this.trialFinish=new TrialFinish(this.scene);attachAerialToObject(this.trialFinish.group,this.aerialUniforms);}
    this.trialFinish?.update(finishDistance,state.z);
    const center=riverCenter(state.z),aspect=this.camera.aspect,menuX=state.x+(aspect<.8?2.5:9.8)+(this.shakeEnabled?this.pointer.x*.45:0),gameX=state.x*.72+center*.28,a=this.transition;
    this.targetPosition.set(THREE.MathUtils.lerp(menuX,gameX,a),THREE.MathUtils.lerp(aspect<.8?7.3:6.1,5.2,a),state.z-THREE.MathUtils.lerp(12.0,10.5,a));
    const spring=menu?2:5;
    this.camera.position.x=damp(this.camera.position.x,this.targetPosition.x,spring,dt);this.camera.position.y=damp(this.camera.position.y,this.targetPosition.y,spring,dt);
    if(Math.abs(this.camera.position.z-this.targetPosition.z)>40)this.camera.position.z=this.targetPosition.z;
    else this.camera.position.z=damp(this.camera.position.z,this.targetPosition.z,10,dt);
    this.cameraTarget.set(THREE.MathUtils.lerp(state.x-.2,riverCenter(state.z+25)*.65+state.x*.35,a),THREE.MathUtils.lerp(1.4,.4,a),state.z+THREE.MathUtils.lerp(26,20,a));
    this.lookTarget.lerp(this.cameraTarget,1-Math.exp(-3.5*dt));if(Math.abs(this.lookTarget.z-this.cameraTarget.z)>45)this.lookTarget.copy(this.cameraTarget);
    this.camera.lookAt(this.lookTarget);this.hitShake=Math.max(0,this.hitShake-dt*1.2);
    if(this.shakeEnabled&&!paused&&!this.photoMode){const strength=this.hitShake+(state.boosting?.02:0);this.camera.position.x+=Math.sin(t*83)*strength*.24;this.camera.position.y+=Math.cos(t*69)*strength*.18+whitewater.height*.10;this.camera.rotateZ((state.steer||0)*-.009*a);}
    this.camera.fov=damp(this.camera.fov,menu?55:state.boosting&&this.shakeEnabled?67:59,2.5,dt);this.camera.updateProjectionMatrix();
    if(this.photoMode)this.applyPhotoCamera(state,center);
    const night=this.lighting==='night',beauty=this.aerialUniforms.uAerialMode.value===AERIAL_MODES.beauty;
    this.nightLife.update(state.z,t,{night,quality:this.quality,weather,pixelRatio:this.pixelRatio,motion:this.shakeEnabled,beauty});
    this.localLights.update(state,t,this.riverLife,{night,enabled:this.headlampEnabled,quality:this.quality,motion:this.shakeEnabled,beauty});
    this.aerialUniforms.uNightFog.value.set(night&&beauty?lampFogDensity(weather):0,this.quality==='high'?6:this.quality==='balanced'?4:2);
    this.sun.position.set(center+this.sunDirection.x*110,110*this.sunDirection.y,state.z+40+this.sunDirection.z*110);this.sun.target.position.set(center,0,state.z+40);
    this.fill.position.set(center+30,75,state.z-95);this.fill.target.position.set(center,0,state.z+100);
    this.water.update(t,state,objects,this.camera);this.particles.update(animate,t,state,!menu&&!paused,objects,[...this.rapids.emissionSites,...this.water.crests.emissionSites]);this.renderer.info.reset();this.updateMs=performance.now()-frameStart;
    const drawStart=performance.now();this.composer.render();this.renderMs=performance.now()-drawStart;
    this.lastScreen=screen;this.needsRender=false;
    if(frameDt>.035&&screen==='playing')this.lowFrames+=Math.min(frameDt,.25);else this.lowFrames=Math.max(0,this.lowFrames-dt*.5);
    if(this.lowFrames>6&&this.dynamicScale>.72){this.dynamicScale=Math.max(.72,this.dynamicScale-.1);this.lowFrames=0;this.resize();}
  }
  getStats(){return {lighting:this.lighting,headlamp:this.localLights.activeLamp,lampFog:this.localLights.activeLamp?this.aerialUniforms.uNightFog.value.x:0,bankLights:this.localLights.activeBanks,nightMotes:this.nightLife.points.visible?this.nightLife.geometry.drawRange.count:0,photoLensEnabled:this.photoLens.enabled,drawCalls:this.renderer.info.render.calls,triangles:this.renderer.info.render.triangles,pixelRatio:this.pixelRatio,updateMs:this.updateMs||0,renderMs:this.renderMs||0,riverLife:this.riverLife.getStats(),ghostVisible:Boolean(this.ghost?.group.visible),trialFinishVisible:Boolean(this.trialFinish?.group.visible),rapidSurfaces:this.rapids.items.size,rainSegments:this.weather.rainGeometry.drawRange.count/2};}
  dispose(){
    window.removeEventListener('resize',this._resize);this.world.dispose();this.riverLife.dispose();this.localLights.dispose();this.kayak.dispose();this.ghost?.dispose();this.trialFinish?.dispose();this.rapids.dispose();this.weather.dispose();this.water.dispose();this.props.dispose();this.atmosphere.dispose();this.particles.dispose();this.environment.dispose();this.nightEnvironment?.dispose();this.nightLife.dispose();this.photoLens.dispose();this.bloom.dispose();this.output.dispose();this.composer.dispose();this.renderer.dispose();
  }
}
