import * as THREE from 'three';
import { aerialGLSL, createAerialUniforms } from './aerial-perspective.js';

/** Shared bounded materials for hydraulic hazards. Their horizontal footprint
 * is the simulation collision footprint; their foam never independently drifts.
 */
export function createHazardSurfaces(aerialUniforms = createAerialUniforms()) {
  const geometry = new THREE.PlaneGeometry(2, 2, 24, 18); geometry.rotateX(-Math.PI / 2);
  const materials = [0, 1].map(kind => new THREE.ShaderMaterial({
    name: kind ? 'Breaking standing-wave hazard' : 'Recirculating whirlpool hazard',
    uniforms: { ...aerialUniforms, time: { value: 0 }, kind: { value: kind } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: `
      uniform float time, kind;
      varying vec2 vUv;
      varying vec3 vAerialWorld;
      void main() {
        vUv=uv;
        vec3 p=position;
        if(kind>.5) {
          float edge=1.0-smoothstep(.72,1.0,abs(uv.x-.5)*2.0);
          p.y=.08+pow(max(0.0,sin(uv.y*3.14159)),3.0)*(.77+.11*sin(uv.x*17.0+time*2.1))*edge;
          p.z+=sin(uv.y*3.14159)*.15;
        } else {
          p.y=.10-.055*(1.0-smoothstep(.0,.9,length(uv-.5)*2.0));
        }
        vec4 world=modelMatrix*vec4(p,1.0);
        vAerialWorld=world.xyz;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader: `
      uniform float time, kind;
      varying vec2 vUv;
      varying vec3 vAerialWorld;
      ${aerialGLSL}
      void main() {
        vec2 p=(vUv-.5)*2.0;
        float alpha;vec3 tint;
        if(kind<.5) {
          float r=length(p),theta=atan(p.y,p.x);
          float outer=1.0-smoothstep(.79,1.0,r);
          float spiral=sin(theta*3.0+r*25.0-time*4.3+sin(theta*5.0-r*7.0)*.4);
          float strands=smoothstep(.54,.92,spiral)*smoothstep(.17,.80,r);
          float bubbles=smoothstep(.0,.7,sin(theta*19.0+r*41.0+time*2.0));
          float foam=strands*(.58+bubbles*.42);
          tint=mix(vec3(.025,.11,.12),vec3(.73,.89,.84),foam);
          alpha=outer*(.72+foam*.25);
        } else {
          float edge=smoothstep(.0,.08,vUv.x)*(1.0-smoothstep(.92,1.0,vUv.x));
          float lengthFade=smoothstep(.0,.16,vUv.y)*(1.0-smoothstep(.81,1.0,vUv.y));
          float crest=exp(-pow((vUv.y-.50)*5.5,2.0));
          float lace=sin(p.x*29.0+p.y*13.0-time*9.0)*sin(p.x*13.0-p.y*31.0+time*5.0);
          float foam=smoothstep(-.24,.48,lace)*.5+crest*.65;
          tint=mix(vec3(.09,.38,.37),vec3(.89,.96,.94),clamp(foam,0.0,1.0));
          alpha=edge*lengthFade*(.65+crest*.30);
        }
        if(alpha<.02||uAerialMode==1||uAerialMode==2)discard;
        gl_FragColor=vec4(applyAerial(moonlitSurfaceAt(tint,vec3(.40,.57,.82),vAerialWorld),cameraPosition,vAerialWorld),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  return { geometry, materials,
    update(time) { for (const material of materials) material.uniforms.time.value = time; },
    dispose() { geometry.dispose(); materials.forEach(material => material.dispose()); } };
}
