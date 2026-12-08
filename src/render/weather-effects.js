import * as THREE from 'three';
import { random, clamp, riverCenter } from '../game/river.js';
import { aerialGLSL, createAerialUniforms } from './aerial-perspective.js';

const RAIN_CAPACITY = 1100;
const RIPPLE_CAPACITY = 180;

/** Keep a malformed or legacy state from contaminating render uniforms. */
export function weatherVisualState(weather, motion = true) {
  const unit = key => clamp(Number.isFinite(weather?.[key]) ? weather[key] : 0, 0, 1);
  return { rain: unit('rain'), fog: unit('fog'), storm: unit('storm'),
    wind: clamp(Number.isFinite(weather?.wind) ? weather.wind : 0, -1, 1),
    lightning: motion ? unit('lightning') * .22 : 0 };
}

/** Two fixed GPU pools: wind-driven rain and short-lived impact rings.
 * Positions are evaluated from simulation time, so a pause, photo slow motion,
 * or retry never advances a second, independent weather clock.
 */
export class WeatherEffects {
  constructor(scene, aerialUniforms = createAerialUniforms(), quality = 'high') {
    this.scene = scene;
    const rng = random(714429);
    const positions = new Float32Array(RAIN_CAPACITY * 6);
    const seeds = new Float32Array(RAIN_CAPACITY * 8);
    for (let i = 0; i < RAIN_CAPACITY; i++) {
      const x = rng(), y = rng(), z = rng(), speed = .7 + rng() * .6;
      for (let end = 0; end < 2; end++) {
        positions[i * 6 + end * 3 + 1] = end;
        seeds.set([x, y, z, speed], i * 8 + end * 4);
      }
    }
    this.uniforms = { ...aerialUniforms, clock: { value: 0 }, rain: { value: 0 },
      wind: { value: 0 }, anchor: { value: new THREE.Vector3() } };
    this.rainGeometry = new THREE.BufferGeometry();
    this.rainGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rainGeometry.setAttribute('rainSeed', new THREE.BufferAttribute(seeds, 4));
    this.rainMaterial = new THREE.ShaderMaterial({
      name: 'Wind-driven expedition rain', uniforms: this.uniforms,
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      vertexShader: `
        attribute vec4 rainSeed;
        uniform float clock, rain, wind;
        uniform vec3 anchor;
        varying float vAlpha;
        varying vec3 vAerialWorld;
        void main() {
          float fall=fract(rainSeed.y-clock*(.54+rainSeed.w*.35));
          float end=position.y;
          vec3 p=anchor+vec3((rainSeed.x-.5)*52.0,fall*24.0, rainSeed.z*92.0-13.0);
          float streak=.45+rain*.70;
          p.x+=wind*(24.0-p.y)*.26-end*wind*streak*.26;
          p.y+=end*streak;
          p.z+=end*.22;
          vAerialWorld=p;
          vAlpha=(.15+.16*rain)*mix(.45,1.0,end)*smoothstep(.0,.08,fall)*(1.0-smoothstep(.91,1.0,fall));
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
        }`,
      fragmentShader: `
        varying float vAlpha;
        varying vec3 vAerialWorld;
        ${aerialGLSL}
        void main() {
          if(uAerialMode==1||uAerialMode==2)discard;
          gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(vec3(.61,.75,.80),vec3(.28,.45,.68),vAerialWorld),cameraPosition,vAerialWorld),vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.rain = new THREE.LineSegments(this.rainGeometry, this.rainMaterial);
    this.rain.name = 'Pooled rain streaks'; this.rain.frustumCulled = false; this.rain.renderOrder = 4;
    this.rippleGeometry = new THREE.BufferGeometry();
    const ripples = new Float32Array(RIPPLE_CAPACITY * 3);
    for (let i = 0; i < RIPPLE_CAPACITY; i++) ripples.set([rng(), rng(), rng()], i * 3);
    this.rippleGeometry.setAttribute('position', new THREE.BufferAttribute(ripples, 3));
    this.rippleMaterial = new THREE.ShaderMaterial({
      name: 'Rain impact rings', uniforms: { ...this.uniforms, pixelRatio: { value: 1 } },
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      vertexShader: `
        uniform float clock, rain, pixelRatio;
        uniform vec3 anchor;
        varying float vAge, vAlpha;
        varying vec3 vAerialWorld;
        void main() {
          vAge=fract(position.y+clock*(1.3+position.z*.8));
          float z=anchor.z+position.z*58.0-5.0;
          float center=sin(z*.012)*8.0+sin(z*.0035+1.2)*11.0;
          float x=center+(position.x-.5)*24.0;
          vec3 p=vec3(x,.10+sin(z*.72-clock*4.0)*.04,z);
          vec4 view=viewMatrix*vec4(p,1.0);
          vAerialWorld=p;vAlpha=rain*(1.0-vAge)*.30;
          gl_PointSize=clamp((.13+vAge*.26)*pixelRatio*540.0/max(1.0,-view.z),1.0,22.0);
          gl_Position=projectionMatrix*view;
        }`,
      fragmentShader: `
        varying float vAge, vAlpha;
        varying vec3 vAerialWorld;
        ${aerialGLSL}
        void main() {
          vec2 p=(gl_PointCoord-.5)*vec2(1.0,2.1);
          float radius=length(p)*2.0;
          float ring=1.0-smoothstep(.09,.24,abs(radius-.68));
          if(ring<.02||uAerialMode==1||uAerialMode==2)discard;
          gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(vec3(.62,.78,.80),vec3(.32,.49,.72),vAerialWorld),cameraPosition,vAerialWorld),ring*vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.ripples = new THREE.Points(this.rippleGeometry, this.rippleMaterial);
    this.ripples.name = 'Pooled raindrop impacts'; this.ripples.frustumCulled = false; this.ripples.renderOrder = 3;
    scene.add(this.rain, this.ripples); this.setQuality(quality); this.reset();
  }
  setQuality(quality) { this.quality = quality; this.capacity = quality === 'low' ? 280 : quality === 'balanced' ? 650 : RAIN_CAPACITY; }
  update(state, motion = true, pixelRatio = 1) {
    const weather = weatherVisualState(state.weather, motion);
    this.uniforms.clock.value = Number.isFinite(state.elapsed) ? state.elapsed : 0;
    this.uniforms.rain.value = weather.rain; this.uniforms.wind.value = weather.wind;
    const z = Math.floor((state.z || 0) / 8) * 8;
    this.uniforms.anchor.value.set(riverCenter(z), 0, z);
    this.rippleMaterial.uniforms.pixelRatio.value = pixelRatio;
    this.rainGeometry.setDrawRange(0, Math.floor(this.capacity * weather.rain) * 2);
    this.rippleGeometry.setDrawRange(0, Math.floor((this.quality === 'low' ? 45 : RIPPLE_CAPACITY) * weather.rain));
    this.rain.visible = this.ripples.visible = weather.rain > .015;
    return weather;
  }
  reset() { this.uniforms.clock.value = 0; this.uniforms.rain.value = 0; this.rain.visible = this.ripples.visible = false; }
  dispose() {
    this.scene.remove(this.rain, this.ripples);
    this.rainGeometry.dispose(); this.rainMaterial.dispose(); this.rippleGeometry.dispose(); this.rippleMaterial.dispose();
  }
}
