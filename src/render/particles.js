import * as THREE from 'three';
import { aerialGLSL, createAerialUniforms } from './aerial-perspective.js';
import { riverCenter, riverWidth, random } from '../game/river.js';
import { surfaceHeight, rapidStrength } from './water-field.js';
import { rapidSurfaceOffset } from './rapid-water.js';

const COUNT = 960;
const WATER = 0;
const SPARK = 1;
const MIST = 2;
const MOTES = 3;

/** A single bounded point-sprite draw for spray, a soft wake, mist and sun motes. */
export class RiverParticles {
  constructor(scene,aerialUniforms=createAerialUniforms()) {
    this.scene = scene;
    this.random = random(127541);
    this.cursor = 0;
    this.sprayAccumulator = 0;
    this.ambientAccumulator = 0;
    this.breakerAccumulator = 0;
    this.time = 0;
    this.positions = new Float32Array(COUNT * 3);
    this.colors = new Float32Array(COUNT * 3);
    this.sizes = new Float32Array(COUNT);
    this.alphas = new Float32Array(COUNT);
    this.velocity = new Float32Array(COUNT * 3);
    this.life = new Float32Array(COUNT);
    this.age = new Float32Array(COUNT);
    this.opacity = new Float32Array(COUNT);
    this.kind = new Uint8Array(COUNT);
    this.baseSize = new Float32Array(COUNT);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('particleKind', new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...aerialUniforms, pixelRatio: { value: 1 } },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      vertexColors: true,
      blending: THREE.NormalBlending,
      vertexShader: `
        attribute float size;
        attribute float alpha;
        attribute float particleKind;
        uniform float pixelRatio;
        varying vec3 vTint;
        varying float vAlpha;
        varying float vKind;
        varying vec3 vAerialWorld;
        void main() {
          vAerialWorld=(modelMatrix*vec4(position,1.0)).xyz;
          vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewPosition;
          gl_PointSize = clamp(size * pixelRatio * 580.0 / max(1.0, -viewPosition.z), 1.0, 100.0);
          vTint = color;
          vAlpha = alpha;
          vKind = particleKind;
        }
      `,
      fragmentShader: `
        varying vec3 vTint;
        varying float vAlpha;
        varying float vKind;
        varying vec3 vAerialWorld;
        ${aerialGLSL}
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          bool drop=vKind<0.5;
          vec2 shape=drop?uv*vec2(1.40,.96):uv;
          float r=length(shape)*2.0;
          if(r>1.0||vAlpha<.005)discard;
          // Tiny sharp droplets and a bright offset specular point, not glowing
          // round sprites that linger on top of the water after landing.
          float soft=drop?1.0-smoothstep(.64,1.0,r):pow(max(0.0,1.0-r*r),2.5);
          float highlight=exp(-dot(uv-vec2(-.10,-.16),uv-vec2(-.10,-.16))*80.0);
          vec3 tint=drop?vTint*(.66+.43*highlight):vTint*(.88+.17*highlight);
          if(uAerialMode==1||uAerialMode==2)discard;
          gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(tint,vec3(.40,.57,.82),vAerialWorld),cameraPosition,vAerialWorld),soft*vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'River spray, mist and sun motes';
    // Positions move every frame; one bounded particle draw is cheaper than rebuilding its sphere.
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, life, size, opacity, kind = WATER) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % COUNT;
    const p = i * 3;
    this.positions[p] = x;
    this.positions[p + 1] = y;
    this.positions[p + 2] = z;
    this.velocity[p] = vx;
    this.velocity[p + 1] = vy;
    this.velocity[p + 2] = vz;
    this.life[i] = life;
    this.age[i] = 0;
    this.baseSize[i] = size;
    this.sizes[i] = size;
    this.opacity[i] = opacity;
    this.alphas[i] = kind === WATER || kind === SPARK ? opacity : 0;
    this.kind[i] = kind;
    if (kind === SPARK) {
      this.colors[p] = 0.79; this.colors[p + 1] = 0.94; this.colors[p + 2] = 0.50;
    } else if (kind === MOTES) {
      this.colors[p] = 1.0; this.colors[p + 1] = 0.84; this.colors[p + 2] = 0.55;
    } else {
      this.colors[p] = 0.76; this.colors[p + 1] = 0.88; this.colors[p + 2] = 0.94;
    }
  }

  burst(x, z, type = 'hit') {
    const rng = this.random;
    const gate = type === 'gate';
    const count = gate ? 32 : type==='brace' ? 42 : 72;
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const strength = gate ? 1.2 + rng() * 2.2 : 1.5 + rng() * 4.2;
      this.emit(
        x + Math.sin(angle) * 0.4,
        surfaceHeight(x,z,this.time)+.10 + rng() * (gate ? 0.8 : 0.25),
        z + Math.cos(angle) * 0.5,
        Math.sin(angle) * strength,
        1.5 + rng() * (gate ? 1.7 : 4.2),
        Math.cos(angle) * strength,
        0.7 + rng() * 0.9,
        0.028 + rng() * (gate ? 0.10 : 0.075),
        0.7 + rng() * 0.25,
        gate ? SPARK : WATER,
      );
    }
  }

  update(dt, time, state, playing = true, objects = [], crestSites = []) {
    this.time=time;
    dt = Math.min(0.1, Math.max(0, dt));
    const rng = this.random;
    const x = state.x ?? riverCenter(state.z || 0);
    const z = state.z || 0;
    const speed = state.speed || 0;
    const rapid = Math.min(1,state.rapid?.intensity||0);
    const activeSpeed = playing ? speed : Math.min(speed, 4);
    this.sprayAccumulator += dt * (playing ? 35 + activeSpeed * 3.5 + (state.boosting ? 30 : 0) + rapid*48 : 10);
    while (this.sprayAccumulator >= 1) {
      this.sprayAccumulator -= 1;
      const side = rng() < 0.5 ? -1 : 1;
      const bow = rng() < 0.45;
      const sx=x+side*(bow?.20+rng()*.22:.39+rng()*.22),sz=z+(bow?1.25+rng()*.35:-1.05-rng()*.8);
      this.emit(
        sx,surfaceHeight(sx,sz,time)+rapidSurfaceOffset(sx,sz,time,state.rapids||[])+.055+rng()*.075,sz,
        side*(.60+rng()*1.1+activeSpeed*.04),
        .65+rng()*((state.boosting?2.3:1.55)+rapid*.6),
        3.4-activeSpeed*.16-rng()*1.2,
        .65+rng()*.50,
        .022+rng()*.065,
        .55+rng()*.34,
      );
    }

    // Small breakers throw spray at actual wave crests and the upstream face
    // of nearby obstructions. Particle positions are anchored in world space.
    this.breakerAccumulator+=dt*(playing?30+rapid*35:9);
    const blockers=objects.filter(o=>['rock','log','strainer','sweeper','wave'].includes(o.type)&&o.z>z-12&&o.z<z+48);
    while(this.breakerAccumulator>=1){
      this.breakerAccumulator-=1;
      let zz=z+3+rng()*43,xx=riverCenter(zz)+(rng()-.5)*riverWidth(zz)*1.45;
      const choice=rng();
      let strength=1;
      let siteHeight=null;
      if(crestSites.length&&choice<.59){
        const site=crestSites[Math.floor(rng()*crestSites.length)];
        xx=site.x+(rng()-.5)*.42;
        zz=site.z+(rng()-.5)*.65;
        strength=.85+site.intensity*.65;
        siteHeight=site.height??null;
      }else if(blockers.length&&choice<.88){
        const o=blockers[Math.floor(rng()*blockers.length)],angle=(rng()-.5)*2.45;
        const r=o.radius||.85;
        xx=o.x+Math.sin(angle)*(r+(o.type!=='rock'?(o.length||3.5)*.35:0));zz=o.z-Math.cos(angle)*(r+.19);
        if(o.type==='wave'){siteHeight=.55;strength=1.4;}
      }else if(rapidStrength(zz)<.55||surfaceHeight(xx,zz,time)<.135)continue;
      const y=siteHeight??surfaceHeight(xx,zz,time)+rapidSurfaceOffset(xx,zz,time,state.rapids||[]);
      this.emit(xx,y+.04+rng()*.11,zz,(rng()-.5)*1.65,.75+rng()*1.6*strength,2.4+rng()*2.6,.45+rng()*.65,.025+rng()*.067,.53+rng()*.35);
      // A few short-lived, semi-translucent aeration puffs lift from real
      // breakers. Subtle depth-softened spray, not persistent screen-space fog.
      if(strength>1.04&&rng()<.26){
        this.emit(xx+(rng()-.5)*.22,y+.06,zz+(rng()-.5)*.32,
          (rng()-.5)*.55,.16+rng()*.38,1.1+rng()*1.5,
          .34+rng()*.32,.12+rng()*.23,.11+rng()*.10,MIST);
      }
    }

    // Sparse ambient particles catch the sun over nearby bank and riffles.
    this.ambientAccumulator += dt * 4 * (1-(state.weather?.rain||0)*.85);
    while (this.ambientAccumulator >= 1) {
      this.ambientAccumulator -= 1;
      const zz = z + 4 + rng() * 65;
      const center = riverCenter(zz);
      const mote = rng() < 0.35;
      const xx = center + (rng() - 0.5) * riverWidth(zz) * 1.9;
      this.emit(
        xx, mote ? 0.9 + rng() * 3.7 : 0.25 + rng() * 0.9, zz,
        -0.12 + rng() * 0.3, mote ? 0.06 : 0.08, 0.18 + rng() * 0.35,
        4 + rng() * 4,
        mote ? 0.025 + rng() * 0.025 : 0.55 + rng() * 1.0,
        mote ? 0.38 : 0.022,
        mote ? MOTES : MIST,
      );
    }

    for (let i = 0; i < COUNT; i++) {
      if (this.life[i] <= 0) continue;
      this.age[i] += dt;
      const age = this.age[i], life = this.life[i];
      const p = i * 3;
      if (age >= life || Math.abs(this.positions[p + 2] - z) > 110) {
        this.life[i] = 0;
        this.alphas[i] = 0;
        continue;
      }
      const kind = this.kind[i];
      this.positions[p] += this.velocity[p] * dt;
      this.positions[p + 1] += this.velocity[p + 1] * dt;
      this.positions[p + 2] += this.velocity[p + 2] * dt;
      if (kind === WATER || kind === SPARK) {
        this.velocity[p + 1] -= dt * (kind === WATER ? 7.8 : 3.0);
        this.velocity[p] *= Math.max(0, 1 - dt * 1.5);
        const floor=kind===WATER?surfaceHeight(this.positions[p],this.positions[p+2],time):.025;
        if(this.velocity[p+1]<0&&this.positions[p+1]<floor){
          this.life[i]=0;this.alphas[i]=0;continue;
        }
        this.alphas[i] = this.opacity[i] * Math.pow(1 - age / life, 1.2);
      } else {
        this.positions[p] += Math.sin(time * 0.9 + i * 0.5) * dt * 0.06;
        this.sizes[i] = this.baseSize[i] * (kind === MIST ? 1 + age * 0.16 : 1);
        this.alphas[i] = this.opacity[i] * Math.sin(Math.PI * age / life);
      }
    }
    for (const key of ['position', 'color', 'size', 'alpha', 'particleKind']) this.geometry.attributes[key].needsUpdate = true;
  }

  reset() {
    this.life.fill(0);this.alphas.fill(0);this.age.fill(0);this.cursor=0;
    this.sprayAccumulator=this.ambientAccumulator=this.breakerAccumulator=0;
    this.geometry.attributes.alpha.needsUpdate=true;
  }

  dispose() {
    this.scene.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}
