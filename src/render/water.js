import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';

// A seamless, analytically differentiated wave spectrum. Generated once locally.
function normalTexture() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const waves = [[3, 5, .55], [7, -3, .32], [13, 8, .17], [-11, 17, .13], [29, 19, .06], [41, -31, .035]];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let dx = 0, dy = 0;
    for (const [a, b, strength] of waves) {
      const c = Math.cos((x * a + y * b) / size * Math.PI * 2 + a);
      dx += c * strength * a / Math.hypot(a, b);
      dy += c * strength * b / Math.hypot(a, b);
    }
    const length = Math.hypot(dx, dy, 1.7);
    const i = (y * size + x) * 4;
    data[i] = (dx / length * .5 + .5) * 255;
    data[i + 1] = (dy / length * .5 + .5) * 255;
    data[i + 2] = (1.7 / length * .5 + .5) * 255;
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = /* glsl */`
uniform mat4 textureMatrix;
uniform float time;
varying vec4 mirrorCoord;
varying vec4 worldPosition;
varying float vCrest;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 p = position;
  vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
  float rapid = .35 + .65 * pow(.5 + .5 * sin(wp.z * .067), 3.0);
  float h = sin(wp.z * 1.17 - time * 5.0 + sin(wp.x * .8)) * .145;
  h += sin(wp.x * 1.35 + wp.z * .62 - time * 3.9) * .085;
  h += sin(wp.z * 2.7 - time * 8.0 + wp.x * 1.1) * .035;
  p.z += h * rapid;
  vCrest = h;
  worldPosition = modelMatrix * vec4(p, 1.0);
  mirrorCoord = textureMatrix * worldPosition;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
  #include <shadowmap_vertex>
}`;

const fragmentShader = /* glsl */`
uniform sampler2D mirrorSampler;
uniform sampler2D normalSampler;
uniform float time;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform vec3 eye;
uniform vec3 boatPosition;
uniform float boatSpeed;
uniform float liveReflection;
uniform vec4 obstacles[24];
varying vec4 mirrorCoord;
varying vec4 worldPosition;
varying float vCrest;
#include <common>
#include <packing>
#include <bsdfs>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);
}
float fbm(vec2 p) { return noise(p)*.57 + noise(p*2.03)*.28 + noise(p*4.07)*.15; }
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = worldPosition.xz;
  float center = sin(p.y*.012)*8.0 + sin(p.y*.0035+1.2)*11.0;
  float width = 13.5 + sin(p.y*.007+.9)*1.8;
  float edge = abs(p.x-center)/width;
  vec2 uv = p * .043 + vec2(0.0, -time * .072);
  vec3 n1 = texture2D(normalSampler, uv).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(normalSampler, uv * 2.17 + vec2(time*.017, -time*.024)).xyz * 2.0 - 1.0;
  vec3 n3 = texture2D(normalSampler, uv * .39 + vec2(.3, time*.019)).xyz * 2.0 - 1.0;
  vec3 n4 = texture2D(normalSampler, uv * 5.7 - vec2(time*.021,time*.037)).xyz * 2.0 - 1.0;
  vec3 normal = normalize(vec3(n1.x*.38+n2.x*.21+n3.x*.22+n4.x*.10, 1.0, n1.y*.38+n2.y*.21+n3.y*.22+n4.y*.10));
  vec3 toEye = eye - worldPosition.xyz;
  float dist = length(toEye);
  vec3 view = normalize(toEye);
  float fresnel = .035 + .90 * pow(1.0-max(0.0,dot(view,normal)), 4.2);
  vec2 distortion = normal.xz * min(.023, .35 / max(dist, 1.0));
  vec2 reflectionUV = mirrorCoord.xy / mirrorCoord.w + distortion;
  vec3 reflection = vec3(.19,.36,.39);
  if (liveReflection > .5) reflection = texture2D(mirrorSampler, clamp(reflectionUV, .002, .998)).rgb;
  float shallow = smoothstep(.48,1.12,edge);
  float caustic = pow(.5+.5*sin(p.x*3.7 + sin(p.y*3.1-time*1.3)*1.5 + time),8.0);
  caustic *= pow(.5+.5*sin(p.y*3.3+sin(p.x*2.6+time)*1.8),3.0);
  vec3 deep = vec3(.014,.205,.180);
  vec3 shore = vec3(.12,.36,.26);
  vec3 water = mix(deep, shore, shallow*.70);
  water += vec3(.06,.12,.08)*caustic*shallow;
  water += vec3(.018,.065,.058) * n3.z;
  float shadow = getShadowMask();
  water *= .72 + .28*shadow;
  vec3 color = mix(water, reflection*.84 + vec3(.008,.016,.017), fresnel);
  vec3 halfAngle = normalize(sunDirection + view);
  float spec = pow(max(dot(normal,halfAngle),0.0),220.0);
  float sheen = pow(max(dot(normal,halfAngle),0.0),24.0)*.045;
  color += sunColor * (spec*1.8 + sheen) * shadow;

  // Coherent current lanes and broken wave caps, never a screen-space texture.
  vec2 flow = vec2((p.x-center)*1.25, p.y*.42 - time*2.7);
  float foamNoise = fbm(flow + vec2(sin(p.y*.25)*.5,0.0));
  float rapids = pow(.5+.5*sin(p.y*.067), 5.0);
  float ripple = sin(p.y*2.4-time*9.5 + sin(p.x*.9)*2.5 + foamNoise*5.0);
  float foam = smoothstep(.77,.99,foamNoise) * .45;
  foam += smoothstep(.79,.99,ripple)*smoothstep(.45,.82,foamNoise)*rapids*.47;
  foam += smoothstep(.86,1.03,edge)*smoothstep(.35,.84,foamNoise)*.44;
  vec2 delta = p - boatPosition.xz;
  float behind = -delta.y;
  float wakeWidth = .45 + max(behind,0.0)*.16;
  float wake = exp(-pow((abs(delta.x)-wakeWidth)*3.3,2.0));
  wake *= smoothstep(0.0,1.3,behind)*(1.0-smoothstep(2.0,17.0,behind));
  foam += wake * (.25+.6*foamNoise) * min(1.0,boatSpeed/12.0);
  float stern = exp(-delta.x*delta.x*2.0) * smoothstep(1.0,2.0,behind) * (1.0-smoothstep(2.0,9.0,behind));
  foam += stern*foamNoise*.6*min(1.0,boatSpeed/12.0);
  for (int i=0;i<24;i++) {
    vec4 obstacle = obstacles[i];
    if (obstacle.w > .0) {
      vec2 d = p-obstacle.xy;
      float radius = obstacle.z;
      float trailWidth = radius + .25 + max(d.y,0.0)*.12;
      if (d.y < -radius-2.0 || d.y > radius+9.0 || abs(d.x) > max(radius+2.0,trailWidth*3.0)) continue;
      float ring = exp(-pow((length(d*vec2(1.0,.85))-radius)*3.5,2.0));
      float trail = exp(-pow(d.x/(radius+.25+max(d.y,0.0)*.12),2.0)) * smoothstep(0.0,.8,d.y) * (1.0-smoothstep(radius, radius+9.0,d.y));
      foam += (ring*.5+trail*.48)*foamNoise;
    }
  }
  foam *= 1.0 - smoothstep(95.0,300.0,dist)*.7;
  color = mix(color,vec3(.79,.91,.85),clamp(foam,0.0,.88));
  gl_FragColor = vec4(color,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class RiverWater {
  constructor(scene, sunDirection, quality = 'high') {
    this.normals = normalTexture();
    this.mesh = new Water(waterGeometry(quality), {
      textureWidth: quality === 'low' ? 256 : 768,
      textureHeight: quality === 'low' ? 256 : 768,
      waterNormals: this.normals,
      sunDirection,
      sunColor: 0xffedc9,
      waterColor: 0x188e83,
      distortionScale: 2.0,
      fog: true,
    });
    this.mesh.name = 'Reflective flowing alpine river';
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = .025;
    this.mesh.material.vertexShader = vertexShader;
    this.mesh.material.fragmentShader = fragmentShader;
    this.mesh.material.uniforms.boatPosition = { value: new THREE.Vector3() };
    this.mesh.material.uniforms.boatSpeed = { value: 0 };
    this.mesh.material.uniforms.liveReflection = { value: quality === 'low' ? 0 : 1 };
    this.mesh.material.uniforms.obstacles = { value: Array.from({length:24},()=>new THREE.Vector4()) };
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this._reflect = this.mesh.onBeforeRender;
    this.geometryQuality = quality;
    this.frame = 0;
    this.setQuality(quality);
    scene.add(this.mesh);
  }
  setQuality(quality) {
    this.quality = quality;
    if (this.geometryQuality !== quality) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = waterGeometry(quality);
      this.geometryQuality = quality;
    }
    this.mesh.material.uniforms.liveReflection.value = quality === 'low' ? 0 : 1;
    const size = quality === 'high' ? 768 : quality === 'balanced' ? 512 : 256;
    this.mesh.material.uniforms.mirrorSampler.value.renderTarget?.setSize(size, size);
    this.mesh.onBeforeRender = (...args) => {
      if (this.quality !== 'low' && this.frame++ % (this.quality === 'high' ? 2 : 3) === 0) this._reflect(...args);
    };
  }
  update(time, state, objects, camera) {
    this.mesh.position.z = Math.floor(state.z / 20) * 20 + 220;
    const u = this.mesh.material.uniforms;
    u.time.value = time;
    if (camera) u.eye.value.copy(camera.position);
    u.boatPosition.value.set(state.x, 0, state.z);
    u.boatSpeed.value = state.speed;
    let i = 0;
    for (const o of objects) {
      if ((o.type === 'rock' || o.type === 'log') && o.z > state.z-25 && o.z < state.z+180 && i < 24) {
        u.obstacles.value[i++].set(o.x,o.z,o.radius,1);
      }
    }
    while (i < 24) u.obstacles.value[i++].set(0,0,0,0);
  }
  dispose() {
    const reflection = this.mesh.material.uniforms.mirrorSampler.value;
    if (reflection?.renderTarget) reflection.renderTarget.dispose();
    else reflection?.dispose();
    this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.normals.dispose();
  }
}

function waterGeometry(quality) {
  const segments = quality === 'high' ? [100, 440] : quality === 'balanced' ? [80, 300] : [48, 160];
  return new THREE.PlaneGeometry(200, 680, ...segments);
}

export function surfaceHeight(x, z, time) {
  const rapid = .35 + .65 * Math.pow(.5 + .5 * Math.sin(z * .067), 3);
  return (Math.sin(z * 1.17 - time * 5 + Math.sin(x * .8)) * .145
    + Math.sin(x * 1.35 + z * .62 - time * 3.9) * .085
    + Math.sin(z * 2.7 - time * 8 + x * 1.1) * .035) * rapid;
}
