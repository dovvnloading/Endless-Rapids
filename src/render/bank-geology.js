import * as THREE from 'three';
import { random } from '../game/river.js';

export const BOULDER_VARIANTS=4;
const TAU=Math.PI*2;
const profiles=[
  [[-.32,.66],[-.12,.94],[.09,1],[.18,.91],[.35,.88],[.43,.75],[.58,.69],[.65,.49],[.72,.29]],
  [[-.33,.67],[-.13,.91],[.10,.99],[.20,.93],[.34,.81],[.42,.77],[.61,.59],[.70,.49],[.81,.24]],
  [[-.34,.70],[-.10,.96],[.08,1],[.15,.94],[.26,.89],[.32,.78],[.44,.68],[.51,.48],[.58,.30]],
  [[-.32,.63],[-.11,.91],[.10,.98],[.19,.91],[.36,.87],[.44,.78],[.62,.64],[.74,.45],[.82,.20]],
];

// Closed glacial boulders with fracture benches, bevels and asymmetric profiles.
// The normalized mesh is shared by every instance of its variant.
export function buildBoulderGeometry(variant=0){
  const type=((variant%BOULDER_VARIANTS)+BOULDER_VARIANTS)%BOULDER_VARIANTS;
  const rng=random(31981+type*9619),sides=14,profile=profiles[type];
  const angular=Array.from({length:sides},(_,i)=>i*TAU/sides+(rng()-.5)*.12);
  const outline=angular.map(a=>.92+.09*Math.sin(a*3+type)+.065*Math.cos(a*5-type)+(rng()-.5)*.11);
  const shiftX=(rng()-.5)*.36,shiftZ=(rng()-.5)*.36;
  const rings=profile.map(([height,radius],j)=>angular.map((a,i)=>{
    const t=j/(profile.length-1),r=radius*outline[i]*(1+(rng()-.5)*.075);
    const tilt=(Math.cos(a+type*.9)*.055+Math.sin(a*2-type)*.028)*radius;
    return [Math.cos(a)*r+shiftX*t,height+tilt+(rng()-.5)*.030,Math.sin(a)*r+shiftZ*t];
  }));
  const positions=[],colors=[];
  const tint=(height,sector,layer,ledge)=>{
    const a=angular[sector],patch=Math.sin(a*3+type*1.4+layer*.69)+.55*Math.cos(a*5-layer*.44);
    const moss=Math.max(0,Math.min(1,(patch-.38)*.8))*Math.max(0,Math.min(1,(height-.18)*2.3))*(ledge?1:.42);
    const base=Math.max(.52,Math.min(1.13,.66+.34*Math.max(0,height)+.10*Math.sin(layer*2.5+type)+.12*Math.cos(a*2+type)+rng()*.13));
    return [base*(1-.40*moss),base*(1+.02*moss),base*(1-.52*moss)];
  };
  function triangle(a,b,c,col){
    positions.push(...a,...b,...c);
    for(const p of [a,b,c]){
      const buried=.70+.30*THREE.MathUtils.smoothstep(p[1],-.30,.20);
      colors.push(col[0]*buried,col[1]*buried,col[2]*buried);
    }
  }
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
    const k=(i+1)%sides,lo=rings[j],hi=rings[j+1],col=tint(profile[j+1][0],i,j,j%2===1);
    if((j+i)%2){
      triangle(lo[i],hi[i],lo[k],col);
      triangle(lo[k],hi[i],hi[k],col.map(v=>v*.96));
    }else{
      triangle(lo[i],hi[i],hi[k],col);
      triangle(lo[i],hi[k],lo[k],col.map(v=>v*1.03));
    }
  }
  const last=rings.at(-1),top=[shiftX,profile.at(-1)[0]+.04,shiftZ],bottom=[0,-.35,0];
  for(let i=0;i<sides;i++){
    const k=(i+1)%sides;
    triangle(top,last[k],last[i],tint(top[1],i,profile.length,true));
    triangle(bottom,rings[0][i],rings[0][k],[.54,.55,.52]);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.name='Fractured glacial boulder '+(type+1);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

// Tri-planar mineral aggregate in world metres; no stretched UVs or seams.
export function attachLithicDetail(material,texture,bump={value:1}){
  if(material.userData.lithicDetail)return material;
  const original=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.uniforms.uLithicMap={value:texture};
    shader.uniforms.uLithicBump=bump;
    shader.vertexShader='varying vec3 vLithicWorld;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',[
      '#include <project_vertex>',
      'vec4 lithicPosition=vec4(transformed,1.0);',
      '#ifdef USE_INSTANCING',
      'lithicPosition=instanceMatrix*lithicPosition;',
      '#endif',
      'vLithicWorld=(modelMatrix*lithicPosition).xyz;'
    ].join('\n'));
    shader.fragmentShader='uniform sampler2D uLithicMap;\nuniform float uLithicBump;\nvarying vec3 vLithicWorld;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',[
      '#include <color_fragment>',
      'vec3 lithicDx=dFdx(vLithicWorld),lithicDy=dFdy(vLithicWorld);',
      'vec3 lithicW=max(abs(cross(lithicDx,lithicDy)),vec3(1e-8));',
      'lithicW/=lithicW.x+lithicW.y+lithicW.z;',
      'vec3 lithicP=vLithicWorld*1.75;',
      'vec4 lithicGrain=texture2D(uLithicMap,lithicP.yz)*lithicW.x+texture2D(uLithicMap,lithicP.xz)*lithicW.y+texture2D(uLithicMap,lithicP.xy)*lithicW.z;',
      'float lithicBed=sin(vLithicWorld.y*36.0+vLithicWorld.x*2.7+vLithicWorld.z*1.1+4.0*lithicGrain.b);',
      'float lithicVein=smoothstep(.91,.995,lithicBed)*smoothstep(.38,.66,lithicGrain.b);',
      'vec3 lithicMacroP=vLithicWorld*.31+vec3(.29,.61,.17);',
      'float lithicMottle=texture2D(uLithicMap,lithicMacroP.yz).b*lithicW.x+texture2D(uLithicMap,lithicMacroP.xz).b*lithicW.y+texture2D(uLithicMap,lithicMacroP.xy).b*lithicW.z;',
      'float lithicSpeck=clamp(.66+.38*lithicMottle+.13*lithicGrain.b+.12*lithicGrain.a,.65,1.22);',
      'vec3 lithicTint=mix(vec3(.82,.91,1.02),vec3(1.13,1.05,.89),smoothstep(.27,.72,lithicMottle));',
      'diffuseColor.rgb*=lithicSpeck*lithicTint*mix(vec3(1.0),vec3(1.42,1.31,1.13),lithicVein*.52);'
    ].join('\n'));
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(.83,.96,lithicMottle);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',[
      '#include <normal_fragment_maps>',
      'float lithicHeight=(lithicGrain.b*.55+lithicGrain.a*.25+lithicVein*.20)*.0055*uLithicBump;',
      'vec3 lithicQx=dFdx(-vViewPosition),lithicQy=dFdy(-vViewPosition);',
      'vec3 lithicR1=cross(lithicQy,normal),lithicR2=cross(normal,lithicQx);',
      'float lithicDet=dot(lithicQx,lithicR1);',
      'vec3 lithicGrad=sign(lithicDet)*(dFdx(lithicHeight)*lithicR1+dFdy(lithicHeight)*lithicR2);',
      'if(abs(lithicDet)>1e-10)normal=normalize(abs(lithicDet)*normal-lithicGrad);'
    ].join('\n'));
  };
  material.customProgramCacheKey=()=>key+'|lithic-v2';
  material.userData.lithicDetail=true;material.needsUpdate=true;
  return material;
}
