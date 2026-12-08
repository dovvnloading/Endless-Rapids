// Linear HDR lighting, not a screen-space dark filter. Keep the original
// daylight look; night uses a cool moon key, blue skylight and camera-side fill.
export const LIGHTING_PROFILES = Object.freeze({
  day: Object.freeze({direction:Object.freeze([-.4,.38,.835]),sun:0xffdda9,key:3.2,sky:0xd5eeeb,ground:0x606647,hemi:1.65,fillColor:0xc7e1ed,fill:1.35,ambientColor:0xbcd7d0,ambient:.2,environment:.45,exposure:1.03,bloom:.16,threshold:1.15}),
  night: Object.freeze({direction:Object.freeze([-.30,.28,.91]),sun:0xb6d5ff,key:1.05,sky:0x8fb8ed,ground:0x41485d,hemi:1.05,fillColor:0xaac8f2,fill:.74,ambientColor:0x8ca9cc,ambient:.18,environment:.48,exposure:1.06,bloom:.21,threshold:1.02}),
});
export const normalizeLighting=value=>value==='night'?'night':'day';
export const lightingProfile=value=>LIGHTING_PROFILES[normalizeLighting(value)];

// Shared by sky and analytic reflection; directions are celestial, not tied
// to the streaming river origin. Bright disc, halo and lunar surface relief.
export const nightGLSL=/* glsl */`
vec3 moonRadiance(vec3 dir,vec3 moonDir){
  float mu=dot(dir,moonDir);
  if(mu<.94)return vec3(0.0);
  vec3 right=normalize(cross(vec3(0.0,1.0,0.0),moonDir));
  vec3 up=cross(moonDir,right);
  vec2 p=vec2(dot(dir,right),dot(dir,up))/.012;
  float r=length(p),disc=1.0-smoothstep(.90,1.04,r);
  float maria=.29*(1.0-smoothstep(.20,.53,length(p-vec2(-.30,.19))));
  maria+=.20*(1.0-smoothstep(.13,.38,length(p-vec2(.33,.32))));
  maria+=.18*(1.0-smoothstep(.10,.27,length(p-vec2(.06,-.35))));
  float detail=.035*sin(p.x*32.0+sin(p.y*19.0))*sin(p.y*37.0);
  float crater=.12*(1.0-smoothstep(.045,.11,abs(length(p-vec2(-.39,-.35))-.12)));
  float surface=clamp(.88-maria+detail+crater-.16*r,.25,1.0);
  float halo=pow(max(mu,0.0),110.0)*.044+pow(max(mu,0.0),1150.0)*.20;
  return vec3(.36,.56,.91)*halo+vec3(2.05,2.36,2.85)*disc*surface;
}
float celestialHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 starRadiance(vec3 dir,vec3 moonDir){
  // Periodic longitude, stable subcell placement and derivative-filtered cores.
  vec2 uv=vec2(atan(dir.z,dir.x)/6.2831853+.5,asin(clamp(dir.y,-1.0,1.0))/3.14159265+.5);
  vec2 p=uv*vec2(768.0,384.0),cell=floor(p);
  cell.x=mod(cell.x,768.0);
  float h=celestialHash(cell);
  vec2 offset=.24+.52*vec2(celestialHash(cell+vec2(13.7,3.1)),celestialHash(cell+vec2(4.8,27.4)));
  float size=.045+.11*pow(celestialHash(cell+17.3),3.0);
  float aa=clamp(length(fwidth(p))*.48,.025,.26);
  float core=1.0-smoothstep(size,size+aa,length(fract(p)-offset));
  float horizon=smoothstep(.035,.24,dir.y);
  float moonMask=1.0-smoothstep(.975,.999,dot(dir,moonDir))*.94;
  float star=step(.981,h)*core*horizon*moonMask*(.24+1.30*pow(celestialHash(cell+5.1),4.0));
  vec3 tint=mix(vec3(.55,.73,1.0),vec3(1.0,.83,.62),celestialHash(cell+9.9));
  float plane=dot(dir,normalize(vec3(.65,.34,-.68)))*8.5;
  float dust=exp(-plane*plane)*(.56+.44*sin(dir.x*37.0+sin(dir.z*25.0)))*horizon*moonMask;
  return tint*star+vec3(.016,.020,.036)*dust;
}
`;
