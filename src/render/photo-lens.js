import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// A full-screen, linear-HDR photographic lens pass. It runs before bloom and
// OutputPass; nothing is added to the world or to planar reflection renders.
const shader = {
  name: 'RiverPhotoLens',
  uniforms: {
    tDiffuse: { value: null },
    sunUV: { value: new THREE.Vector2(.5, .5) },
    sunVisible: { value: 0 },
    aspect: { value: 1 },
    glare: { value: 1 },
    texel: { value: new THREE.Vector2(1 / 960, 1 / 540) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 sunUV;
    uniform float sunVisible, aspect, glare;
    uniform vec2 texel;
    varying vec2 vUv;
    // Prefix helper names: Three.js injects its own luminance() into GLSL.
    float photoLuminance(vec3 c) { return dot(c, vec3(.2126,.7152,.0722)); }
    float photoHighlight(vec2 uv) {
      return smoothstep(1.15, 2.25, photoLuminance(texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb));
    }
    vec3 photoGhost(vec2 uv, vec2 center, float radius, vec3 tint) {
      vec2 p = uv-center;
      float r = length(p);
      float angle = r > .000001 ? atan(p.y, p.x) : 0.0;
      float shape = r*(1.0 + .07*cos(angle*6.0));
      float disc = 1.0-smoothstep(radius*.65, radius, shape);
      float rimDistance = (shape-radius*.88)/(radius*.12);
      float rim = exp(-rimDistance*rimDistance);
      return tint*(disc*.17+rim*.28);
    }
    void main() {
      vec3 color = texture2D(tDiffuse,vUv).rgb;
      vec2 uv = (vUv-.5)*vec2(aspect,1.0);
      vec2 sun = (sunUV-.5)*vec2(aspect,1.0);
      vec2 d = uv-sun;
      float r = length(d);
      // Sample the un-bloomed HDR solar disc. A hidden sun does not paint
      // a fake flare through opaque mountains, trees or the riverbank.
      float bright = photoHighlight(sunUV)*.52;
      bright += .12*(photoHighlight(sunUV+vec2(texel.x,0.0))+photoHighlight(sunUV-vec2(texel.x,0.0))
                    +photoHighlight(sunUV+vec2(0.0,texel.y))+photoHighlight(sunUV-vec2(0.0,texel.y)));
      float visible = bright*sunVisible*glare;
      vec3 warm = vec3(1.0,.67,.32);
      float halo = exp(-r*r*17.0)*.36 + exp(-r*r*180.0)*.45;
      float streak = exp(-abs(d.y)*210.0)*exp(-abs(d.x)*3.1)*.72;
      float core = exp(-r*r*1200.0)*1.15;
      float angle = r > .000001 ? atan(d.y,d.x) : 0.0;
      float rays = pow(abs(cos(angle*4.0)),38.0)*exp(-r*11.0)*smoothstep(.0,.025,r)*.18;
      vec3 flare = warm*(halo+core+rays)+vec3(.68,.82,1.0)*streak;
      flare += photoGhost(uv,sun*.55,.055,vec3(.35,.68,.48));
      flare += photoGhost(uv,-sun*.31,.035,vec3(.38,.58,1.0));
      flare += photoGhost(uv,-sun*.73,.085,vec3(.93,.42,.28));
      flare += photoGhost(uv,-sun*1.24,.14,vec3(.36,.65,.72));
      // A restrained filmic grade leaves the river palette intact while
      // letting the bright lens artifacts and stronger bloom do the work.
      color = mix(color,color*vec3(1.035,1.008,.965),.65);
      float vignette = 1.0-.14*smoothstep(.22,.76,length(uv/vec2(max(aspect,1.0),1.0)));
      gl_FragColor = vec4(max(vec3(0.0),color*vignette+flare*visible),1.0);
    }
  `,
};

export function createPhotoLens() {
  const pass = new ShaderPass(shader);
  pass.enabled = false;
  pass.material.depthTest = false;
  pass.material.depthWrite = false;
  return pass;
}

const projected = new THREE.Vector3(), forward = new THREE.Vector3();
export function updatePhotoLens(pass, camera, sunDirection, photo, width, height) {
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(forward);
  projected.copy(camera.position).addScaledVector(sunDirection, 1000).project(camera);
  const u = pass.uniforms;
  const x = projected.x, y = projected.y;
  const valid = Number.isFinite(x) && Number.isFinite(y) && forward.dot(sunDirection) > .02;
  u.sunUV.value.set(valid ? x*.5+.5 : .5, valid ? y*.5+.5 : .5);
  // Fade near the frame edge; don't generate artifacts for a sun behind us.
  u.sunVisible.value = valid ? 1-THREE.MathUtils.smoothstep(Math.max(Math.abs(x),Math.abs(y)),.91,1.0) : 0;
  u.aspect.value = camera.aspect;
  u.glare.value = photo.glow;
  u.texel.value.set(1/Math.max(1,width),1/Math.max(1,height));
}
