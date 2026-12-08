import * as THREE from 'three';

// One real shadowless spot and one warm point light per bank. Fixed pools,
// no per-encounter light allocation or changing light counts while paddling.
export const LAMP = Object.freeze({range:44,angle:.48,penumbra:.62,power:155,color:0xdcecff});
export const BANK = Object.freeze({range:23,color:0xffad63,camp:65,cabin:85});
const clamp01=v=>Math.max(0,Math.min(1,v));
export function distanceAttenuation(distance,range){
  const f=clamp01(1-(distance/range)**4);
  return f*f/Math.max(1,distance*distance);
}
export function spotAttenuation(cosine){
  const outer=Math.cos(LAMP.angle),inner=Math.cos(LAMP.angle*(1-LAMP.penumbra));
  const t=clamp01((cosine-outer)/(inner-outer));return t*t*(3-2*t);
}
export function bankLightStrength(kind,distance,time,motion=true){
  const t=clamp01((72-Math.abs(distance))/24),fade=t*t*(3-2*t);
  const flicker=motion&&kind==='camp'?.88+.075*Math.sin(time*5.2)+.045*Math.sin(time*11.3):1;
  return (kind==='camp'?BANK.camp:kind==='cabin'?BANK.cabin:0)*fade*flicker;
}
// CPU reference for clipping the view ray to the finite lamp volume.
// Distances are measured along the normalized ray, and never beyond a surface.
export function lampRayInterval(eye,target,origin,radius=LAMP.range){
  const direction=target.map((v,i)=>v-eye[i]),length=Math.hypot(...direction);
  if(length<1e-6)return null;
  const ray=direction.map(v=>v/length),offset=eye.map((v,i)=>v-origin[i]);
  const b=offset.reduce((n,v,i)=>n+v*ray[i],0),c=offset.reduce((n,v)=>n+v*v,0)-radius*radius;
  const discriminant=b*b-c;if(discriminant<=0)return null;
  const root=Math.sqrt(discriminant),lo=Math.max(0,-b-root),hi=Math.min(length,-b+root);
  return hi>lo?[lo,hi]:null;
}
export function lampFogDensity(weather){
  const unit=v=>Number.isFinite(v)?clamp01(v):0;
  // The clear weather profile carries a small background haze (0.02).
  // Treat that as the baseline, not as a visible headlamp beam.
  return Math.min(.023,Math.max(0,unit(weather?.fog)-.02)*.020+unit(weather?.rain)*.009+unit(weather?.storm)*.003);
}
export function createLocalLightUniforms(){
  return {uNightLamp:{value:new THREE.Vector4()},uNightAim:{value:new THREE.Vector3(0,-.11,1).normalize()},
    uNightBanks:{value:[new THREE.Vector4(),new THREE.Vector4()]},uNightFog:{value:new THREE.Vector2(0,0)}};
}
// Generated constants keep the surface approximation synchronized with the
// actual spot/point lights. Linear radiance, world space, no screen overlay.
const lampColor=new THREE.Color(LAMP.color),bankColor=new THREE.Color(BANK.color);
const glColor=c=>'vec3('+[c.r,c.g,c.b].map(v=>v.toFixed(6)).join(',')+')';
export const localLightGLSL=/* glsl */`
uniform vec4 uNightLamp;
uniform vec3 uNightAim;
uniform vec4 uNightBanks[2];
float localDistanceFalloff(float d,float radius){
  float f=clamp(1.0-pow(d/radius,4.0),0.0,1.0);
  return f*f/max(1.0,d*d);
}
vec3 localLamp(vec3 p){
  if(uNightLamp.w<=0.0)return vec3(0.0);
  vec3 delta=p-uNightLamp.xyz;
  float d=length(delta);
  if(d>=${LAMP.range.toFixed(1)})return vec3(0.0);
  float cone=smoothstep(${Math.cos(LAMP.angle).toFixed(6)},${Math.cos(LAMP.angle*(1-LAMP.penumbra)).toFixed(6)},dot(delta/max(d,.001),uNightAim));
  return ${glColor(lampColor)}*cone*localDistanceFalloff(d,${LAMP.range.toFixed(1)})*uNightLamp.w;
}
vec3 localBank(vec3 p,int i){
  vec4 source=uNightBanks[i];
  if(source.w<=0.0)return vec3(0.0);
  return ${glColor(bankColor)}*source.w*localDistanceFalloff(length(p-source.xyz),${BANK.range.toFixed(1)});
}
vec3 localNightLight(vec3 p){
  return min(vec3(1.5),localLamp(p)+localBank(p,0)+localBank(p,1));
}
`;

export class NightLocalLights {
  constructor(scene,kayak,uniforms){
    this.scene=scene;this.kayak=kayak;this.u=uniforms;
    this.spot=new THREE.SpotLight(LAMP.color,0,LAMP.range,LAMP.angle,LAMP.penumbra,2);
    this.spot.name='Paddler headlamp';this.spot.visible=false;
    this.banks=Array.from({length:2},()=>{const light=new THREE.PointLight(BANK.color,0,BANK.range,2);light.visible=false;light.name='Bank lantern spill';scene.add(light);return light;});
    scene.add(this.spot,this.spot.target);
    this.origin=new THREE.Vector3();this.aim=new THREE.Vector3();this.bankPosition=new THREE.Vector3();
    this.kit=new THREE.Group();this.kit.name='Expedition night kit';this.kit.visible=false;kayak.add(this.kit);
    this.materials=[new THREE.MeshStandardMaterial({color:0x182327,roughness:.78}),
      new THREE.MeshStandardMaterial({color:0xa9bbc8,roughness:.3,emissive:0xdcecff,emissiveIntensity:0}),
      new THREE.MeshStandardMaterial({color:0x69291e,roughness:.45,emissive:0xff4820,emissiveIntensity:1.4})];
    this.geometries=[];
    const box=(mat,w,h,d,x,y,z)=>{const geo=new THREE.BoxGeometry(w,h,d);this.geometries.push(geo);const mesh=new THREE.Mesh(geo,mat);mesh.position.set(x,y,z);this.kit.add(mesh);return mesh;};
    box(this.materials[0],.155,.08,.08,0,1.29,.035);
    this.lens=box(this.materials[1],.128,.055,.018,0,1.29,.084);
    box(this.materials[0],.115,.075,.12,0,.34,-1.67);
    box(this.materials[2],.084,.045,.025,0,.35,-1.741);
    this.activeBanks=0;this.activeLamp=false;
  }
  update(state,time,riverLife,{night,enabled,quality,motion,beauty}){
    const active=night&&beauty;
    this.kit.visible=active;this.spot.visible=active;
    this.activeLamp=active&&enabled;
    const power=this.activeLamp?LAMP.power:0;
    this.spot.intensity=power;this.materials[1].emissiveIntensity=this.activeLamp?2.8:0;
    if(active){
      this.lens.getWorldPosition(this.origin);
      const yaw=this.kayak.rotation.y,pitch=-.115+(motion?Math.max(-.035,Math.min(.035,-this.kayak.rotation.x*.18)):0);
      this.aim.set(Math.sin(yaw),pitch,Math.cos(yaw)).normalize();
      this.spot.position.copy(this.origin);this.spot.target.position.copy(this.origin).addScaledVector(this.aim,18);
      this.u.uNightAim.value.copy(this.aim);
    }
    this.u.uNightLamp.value.set(this.origin.x,this.origin.y,this.origin.z,power);
    this.activeBanks=0;
    for(let i=0;i<2;i++){
      const light=this.banks[i],u=this.u.uNightBanks.value[i];
      // Low quality retains the headlamp, but avoids both extra point lights.
      light.visible=active&&quality!=='low';light.intensity=0;u.w=0;
      if(!light.visible)continue;
      const side=i===0?-1:1;
      let chosen=null,nearest=72;
      for(const item of riverLife.items.values()){
        const site=item.site,d=Math.abs(site.z-state.z);
        if(site.side!==side||!item.group.visible||!['camp','cabin'].includes(site.kind)||d>=nearest)continue;
        chosen=item;nearest=d;
      }
      if(!chosen)continue;
      const site=chosen.site,anchor=chosen.parts[site.kind==='camp'?'camp-fire':'cabin-lantern'];
      if(!anchor)continue;
      anchor.getWorldPosition(this.bankPosition);this.bankPosition.y+=site.kind==='camp'?.55:.1;
      light.position.copy(this.bankPosition);
      light.intensity=bankLightStrength(site.kind,site.z-state.z,time+(site.seed>>>0)*.001,motion);
      u.set(light.position.x,light.position.y,light.position.z,light.intensity);
      if(light.intensity>0)this.activeBanks++;
    }
  }
  dispose(){
    this.kit.removeFromParent();this.spot.removeFromParent();this.spot.target.removeFromParent();
    for(const l of this.banks)l.removeFromParent();
    this.spot.dispose();for(const l of this.banks)l.dispose();
    for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();
    this.u.uNightLamp.value.w=0;for(const u of this.u.uNightBanks.value)u.w=0;
  }
}
