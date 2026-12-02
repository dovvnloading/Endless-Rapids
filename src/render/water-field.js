import { riverCenter, riverWidth } from '../game/river.js';

// The water surface, boat and spray use the same world-space wave field.
// Radian frequencies, amplitudes in meters and advection in meters/second.
// Several non-harmonic directions prevent the tiled sine-grid appearance.
export const WATER_LEVEL=.025;
export const SHORE_OVERLAP=1.9;
const waves=[
  [.075,.43,1.05,4.8,.32,1.7],
  [.058,-.79,.72,5.6,.52,3.1],
  [.036,1.16,1.59,4.3,.44,.9],
  [.023,-1.73,2.46,6.2,.32,4.4],
  [.015,2.38,3.19,5.1,.38,2.0],
];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
export function rapidStrength(z){
  const n=.52+.29*Math.sin(z*.059+1.2)+.19*Math.sin(z*.137-1.4)+.10*Math.cos(z*.021+2.1);
  return smooth(.32,.84,n);
}
export function channelDepth(x,z){
  const u=Math.min(1,Math.abs(x-riverCenter(z))/(riverWidth(z)+.20));
  // Broad gravel shelves; a deeper irregular thalweg rather than a flat blue slab.
  const shelf=Math.pow(Math.max(0,1-u),1.48);
  const variation=.91+.09*Math.sin(z*.11)+.075*Math.sin(z*.24+x*.44);
  return .065+3.4*shelf*variation;
}
export function surfaceHeight(x,z,t){
  const u=x-riverCenter(z),edge=Math.abs(u)/(riverWidth(z)+.30);
  const rapid=rapidStrength(z),bank=1-smooth(.78,1.10,edge);
  let h=0;
  for(const [a,kx,kz,v,boost,phase] of waves){
    h+=a*(.54+boost+rapid*.73)*Math.sin(u*kx+z*kz-t*kz*v+phase);
  }
  // Standing hydraulic features remain anchored in the river while individual
  // turbulent waves and foam travel downstream through them.
  const phase=z*1.49+Math.sin(u*.77+z*.045)*1.24+.32*Math.sin(t*1.7+z*.13);
  const core=(1-smooth(.49,.96,edge))*(.62+.38*Math.sin(u*.37+z*.061)**2);
  h+=rapid*core*(.25*Math.cos(phase)+.055*Math.cos(2*phase));
  return WATER_LEVEL+h*bank;
}
export function surfaceSlope(x,z,t){
  const e=.055;
  return [(surfaceHeight(x+e,z,t)-surfaceHeight(x-e,z,t))/(2*e),
    (surfaceHeight(x,z+e,t)-surfaceHeight(x,z-e,t))/(2*e)];
}
// Generate the shader from the same traveling-wave coefficients, so changing
// art direction cannot silently desynchronize the craft and rendered waves.
const gl=n=>Number.isInteger(n)?n.toFixed(1):String(n);
const terms=waves.map(([a,kx,kz,v,boost,phase])=>
  `  h+=${gl(a)}*(.54+${gl(boost)}+rapid*.73)*sin(u*${gl(kx)}+z*${gl(kz)}-t*${gl(kz)}*${gl(v)}+${gl(phase)});`).join('\n');
export const waterFieldGLSL=`
float riverCenterAt(float z){return sin(z*.012)*8.0+sin(z*.0035+1.2)*11.0;}
float riverWidthAt(float z){return 13.5+sin(z*.007+.9)*1.8;}
float rapidStrength(float z){
  float n=.52+.29*sin(z*.059+1.2)+.19*sin(z*.137-1.4)+.10*cos(z*.021+2.1);
  return smoothstep(.32,.84,n);
}
float channelDepth(vec2 p){
  float u=min(1.0,abs(p.x-riverCenterAt(p.y))/(riverWidthAt(p.y)+.20));
  float shelf=pow(max(0.0,1.0-u),1.48);
  float variation=.91+.09*sin(p.y*.11)+.075*sin(p.y*.24+p.x*.44);
  return .065+3.4*shelf*variation;
}
float waveHeight(vec2 p,float t){
  float z=p.y,u=p.x-riverCenterAt(z),edge=abs(u)/(riverWidthAt(z)+.30);
  float rapid=rapidStrength(z),bank=1.0-smoothstep(.78,1.10,edge),h=0.0;
${terms}
  float phase=z*1.49+sin(u*.77+z*.045)*1.24+.32*sin(t*1.7+z*.13);
  float coreWave=sin(u*.37+z*.061);
  float core=(1.0-smoothstep(.49,.96,edge))*(.62+.38*coreWave*coreWave);
  h+=rapid*core*(.25*cos(phase)+.055*cos(2.0*phase));
  return ${gl(WATER_LEVEL)}+h*bank;
}
vec2 waveSlope(vec2 p,float t){
  const float e=.055;
  return vec2(waveHeight(p+vec2(e,0.0),t)-waveHeight(p-vec2(e,0.0),t),
    waveHeight(p+vec2(0.0,e),t)-waveHeight(p-vec2(0.0,e),t))/(2.0*e);
}
`;
