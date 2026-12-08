import * as THREE from 'three';
import { clamp, riverCenter, riverWidth } from '../game/river.js';
import { rapidLineAt } from '../game/whitewater.js';
import { aerialGLSL, createAerialUniforms, attachAerialToObject } from './aerial-perspective.js';
import { surfaceHeight, waterFieldGLSL } from './water-field.js';

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gradeIntensity = rapid => clamp((rapid.grade - 1) / 4, .2, 1);

/** Shared physical-looking wave packet for the rapid mesh and live hull. */
export function rapidSurfaceOffset(x, z, time, rapids = []) {
  const rapid = rapids.find(r => z >= r.start && z <= r.end);
  if (!rapid) return 0;
  const envelope = smooth(rapid.start, rapid.start + 7, z) * (1 - smooth(rapid.end - 9, rapid.end, z));
  const line = rapidLineAt(rapid, z);
  const side = smooth(rapid.lineWidth * .35, rapid.lineWidth * 1.15, Math.abs(x - line));
  const bank = 1 - smooth(.77, 1, Math.abs(x - riverCenter(z)) / riverWidth(z));
  const phase = (z - rapid.start) * .72 + Math.sin(x * .34) * .72 - time * 2.4;
  return envelope * bank * (.11 + gradeIntensity(rapid) * .38) * (.48 + side * .52) *
    (Math.sin(phase) * .58 + Math.pow(Math.max(0, Math.sin(phase + .5)), 3) * .70);
}

export function rapidHullPose(x, z, time, rapids) {
  const height = (xx, zz) => rapidSurfaceOffset(xx, zz, time, rapids);
  const bow = height(x, z + 1.2), stern = height(x, z - 1.2);
  const port = height(x - .52, z), starboard = height(x + .52, z);
  return { height: (bow + stern + port + starboard) * .25,
    pitch: clamp(-(bow - stern) / 2.4, -.16, .16),
    roll: clamp((starboard - port) * .48, -.11, .11) };
}

function reachGeometry(rapid) {
  const across = 16, along = Math.max(28, Math.ceil((rapid.end - rapid.start) / 1.35));
  const positions = [], coordinate = [], indices = [];
  for (let row = 0; row <= along; row++) {
    const z = rapid.start + (rapid.end - rapid.start) * row / along;
    const center = riverCenter(z), width = riverWidth(z);
    const line = rapidLineAt(rapid, z);
    for (let col = 0; col <= across; col++) {
      const x = center + (col / across * 2 - 1) * width;
      positions.push(x, 0, z); coordinate.push(x - line, col / across * 2 - 1);
      if (row < along && col < across) {
        const a = row * (across + 1) + col, b = a + across + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('rapidCoordinate', new THREE.Float32BufferAttribute(coordinate, 2));
  geometry.setIndex(indices); geometry.computeBoundingSphere();
  return geometry;
}

const vertexShader = /* glsl */`
  attribute vec2 rapidCoordinate;
  uniform float time;
  uniform vec4 reach;
  varying vec3 vAerialWorld;
  varying vec2 vRapid;
  varying float vEnergy, vLift;
  ${waterFieldGLSL}
  void main() {
    vec3 p=position;
    float envelope=smoothstep(reach.x,reach.x+7.0,p.z)*(1.0-smoothstep(reach.y-9.0,reach.y,p.z));
    float side=smoothstep(reach.w*.35,reach.w*1.15,abs(rapidCoordinate.x));
    float bank=1.0-smoothstep(.77,1.0,abs(rapidCoordinate.y));
    float phase=(p.z-reach.x)*.72+sin(p.x*.34)*.72-time*2.4;
    float lift=envelope*bank*(.11+reach.z*.38)*(.48+side*.52)*(sin(phase)*.58+pow(max(0.0,sin(phase+.5)),3.0)*.70);
    p.y=waveHeight(p.xz,time)+.045+lift;
    vAerialWorld=p; vRapid=rapidCoordinate;
    vEnergy=envelope*bank;vLift=lift;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
  }`;
const fragmentShader = /* glsl */`
  uniform float time;
  uniform vec4 reach;
  uniform sampler2D flowSampler;
  varying vec3 vAerialWorld;
  varying vec2 vRapid;
  varying float vEnergy, vLift;
  ${aerialGLSL}
  void main() {
    vec2 p=vAerialWorld.xz;
    vec4 field=texture2D(flowSampler,p*vec2(.22,.17)+vec2(time*.018,-time*.63));
    vec4 fine=texture2D(flowSampler,p*vec2(.61,.43)+vec2(-time*.04,-time*1.10));
    float side=smoothstep(reach.w*.35,reach.w*1.15,abs(vRapid.x));
    float broken=smoothstep(.19,.58,field.b*.48+fine.b*.28+fine.a*.24);
    float crest=smoothstep(-.01,.19,vLift);
    float pocket=smoothstep(.26,.72,field.a*.68+fine.a*.32);
    float foam=(broken*(.16+.48*side)+crest*(.22+.39*broken+.18*pocket))*vEnergy;
    foam*=.66+.34*pocket;
    float alpha=clamp(foam*(.62+reach.z*.27),0.0,.90);
    if(alpha<.025||uAerialMode==1||uAerialMode==2)discard;
    vec3 color=mix(vec3(.20,.45,.44),vec3(.86,.94,.91),clamp(.42+crest*.30+field.a*.28,0.0,1.0));
    gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(color,vec3(.40,.57,.82),vAerialWorld),cameraPosition,vAerialWorld),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function gradeTexture(grade) {
  const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128); ctx.fillStyle = grade >= 4 ? '#d9693d' : '#d9aa57';
  ctx.beginPath(); ctx.moveTo(64, 5); ctx.lineTo(123, 64); ctx.lineTo(64, 123); ctx.lineTo(5, 64); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#f3d7a0'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#23342c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 15px system-ui'; ctx.fillText('RAPID', 64, 39);
  ctx.font = '800 38px system-ui'; ctx.fillText(['', 'I', 'II', 'III', 'IV', 'V'][grade] || 'V', 64, 70);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}

/** Streamed rapid surfaces and real bank warning signs. Every preset keeps
 * exactly the same readable line, hazard locations, and grade markers. */
export class RapidWater {
  constructor(scene, flow, hydraulic, aerialUniforms = createAerialUniforms()) {
    this.scene = scene; this.flow = flow; this.hydraulic = hydraulic; this.aerialUniforms = aerialUniforms;
    this.items = new Map(); this.emissionSites = [];
    this.root = new THREE.Group(); this.root.name = 'Rapid water surfaces'; scene.add(this.root);
    this.postGeometry = new THREE.CylinderGeometry(.075, .095, 3.7, 6);
    this.signGeometry = new THREE.PlaneGeometry(1.8, 1.8);
    this.postMaterial = new THREE.MeshStandardMaterial({ color: 0x6d6250, roughness: .88 });
    this.signMaterials = new Map();
  }
  create(rapid) {
    const uniforms = { ...this.aerialUniforms, time: { value: 0 }, flowSampler: { value: this.flow },
      hydraulicSampler: { value: this.hydraulic }, reach: { value: new THREE.Vector4(rapid.start, rapid.end, gradeIntensity(rapid), rapid.lineWidth) } };
    const material = new THREE.ShaderMaterial({ name: 'Readable class ' + rapid.grade + ' whitewater', uniforms,
      vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const mesh = new THREE.Mesh(reachGeometry(rapid), material); mesh.name = rapid.name + ' foam tongues'; mesh.renderOrder = 2;
    const signs = new THREE.Group(); signs.name = rapid.name + ' warning markers';
    if (!this.signMaterials.has(rapid.grade)) {
      const map = gradeTexture(rapid.grade);
      this.signMaterials.set(rapid.grade, new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: .1, side: THREE.DoubleSide }));
    }
    const z = rapid.start - 10;
    for (const side of [-1, 1]) {
      const x = riverCenter(z) + side * (riverWidth(z) + 1.2);
      const post = new THREE.Mesh(this.postGeometry, this.postMaterial); post.position.set(x, 1.7, z); signs.add(post);
      const sign = new THREE.Mesh(this.signGeometry, this.signMaterials.get(rapid.grade));
      sign.position.set(x, 3.05, z - .12); sign.rotation.y = Math.PI; signs.add(sign);
    }
    attachAerialToObject(signs, this.aerialUniforms); this.root.add(mesh); this.scene.add(signs);
    const item = { mesh, signs, rapid }; this.items.set(rapid.id, item); return item;
  }
  update(state, time) {
    const rapids = state.rapids || [], active = new Set(); this.emissionSites.length = 0;
    for (const rapid of rapids) {
      if (rapid.end < state.z - 25 || rapid.start > state.z + 420) continue;
      active.add(rapid.id);
      const item = this.items.get(rapid.id) || this.create(rapid);
      item.mesh.material.uniforms.time.value = time;
      item.signs.visible = rapid.start > state.z - 15;
      // Bounded spray sites are rooted in the same packet as the foam mesh.
      for (let z = Math.max(rapid.start + 8, state.z + 3); z < Math.min(rapid.end - 7, state.z + 62); z += 8) {
        const line = rapidLineAt(rapid, z), side = Math.sin(z * .8) < 0 ? -1 : 1;
        const x = clamp(line + side * rapid.lineWidth * 1.1, riverCenter(z) - riverWidth(z) * .76, riverCenter(z) + riverWidth(z) * .76);
        this.emissionSites.push({ x, z, intensity: .8 + gradeIntensity(rapid) * .7,
          height: surfaceHeight(x, z, time) + rapidSurfaceOffset(x, z, time, rapids) });
      }
    }
    for (const [id, item] of this.items) if (!active.has(id)) {
      this.root.remove(item.mesh); this.scene.remove(item.signs); item.mesh.geometry.dispose(); item.mesh.material.dispose(); this.items.delete(id);
    }
  }
  reset() {
    for (const item of this.items.values()) { this.root.remove(item.mesh); this.scene.remove(item.signs); item.mesh.geometry.dispose(); item.mesh.material.dispose(); }
    this.items.clear(); this.emissionSites.length = 0;
  }
  dispose() {
    this.reset(); this.scene.remove(this.root); this.postGeometry.dispose(); this.signGeometry.dispose(); this.postMaterial.dispose();
    for (const material of this.signMaterials.values()) { material.map.dispose(); material.dispose(); }
    this.signMaterials.clear();
  }
}
