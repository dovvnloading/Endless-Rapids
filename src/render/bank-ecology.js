import * as THREE from 'three';
import { random } from '../game/river.js';
import { forestLayout } from './trees.js';
import { sampleBankSurface } from './ground-detail.js';

const TAU=Math.PI*2,clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
const biomeAt=z=>Math.floor(Math.max(0,z)/1500)%3;
function hash(x,z){
  let h=Math.imul(x|0,374761393)+Math.imul(z|0,668265263);
  h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;
}
function field(x,z){
  const i=Math.floor(x),j=Math.floor(z),u=smooth(0,1,x-i),v=smooth(0,1,z-j);
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}
export function meadowSignal(x,z){
  return field(x*.29+117,z*.29-84)*.68+field(x*.81-62,z*.81+31)*.32;
}

// A one-chunk halo covers every canopy influence and makes boundary rows
// bit-identical. This habitat describes the underlying forest even if an
// authored encounter temporarily clears a tree: terrain never reshapes.
export function forestFloorAnchors(index,side,shoreline,chunkSize=36){
  const anchors=[];
  for(let k=index-1;k<=index+1;k++){
    for(const tree of forestLayout(k,side,biomeAt(k*chunkSize))){
      const z=k*chunkSize+tree.zz,x=shoreline(z,side)+side*tree.offset;
      anchors.push({...tree,x,z,index:k,side,radius:clamp(tree.height*tree.width*.34,2.4,7.3),trunk:clamp(tree.height*.034,.20,.70)});
    }
  }
  return anchors;
}
// R canopy, G organic litter (especially deciduous trees), B root contact,
// A open-ground meadow suitability. All channels continuous in world space.
export function floorHabitat(anchors,x,z,offset){
  let open=1,litter=0,root=0;
  if(offset>2&&offset<85){
    for(const a of anchors){
      if(Math.abs(a.z-z)>a.radius||Math.abs(a.x-x)>a.radius)continue;
      const d=Math.hypot(a.x-x,a.z-z),cover=1-smooth(a.radius*.26,a.radius,d);
      if(cover<=0)continue;
      open*=1-cover*.82;
      litter=Math.max(litter,cover*(a.variant>=6?.96:.72));
      root=Math.max(root,1-smooth(a.trunk*.65,a.trunk+1.15,d));
    }
  }
  const canopy=1-open,moisture=smooth(1.35,3.6,offset)*(1-smooth(21,33,offset));
  const meadow=moisture*(1-canopy*.72)*(1-root*.95)*smooth(.20,.73,meadowSignal(x,z));
  return [canopy,litter,root,meadow];
}
export function meadowCandidates(index,side,shoreline,anchors,chunkSize=36){
  const rng=random(Math.imul(index+73119,17681)^Math.imul(side,87121)),result=[];
  const rows=30,cols=16;
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const zz=(j+.14+rng()*.72)*chunkSize/rows,z=index*chunkSize+zz,offset=2.45+(i+.14+rng()*.72)*1.12;
    const x=shoreline(z,side)+side*offset,[canopy,litter,root,meadow]=floorHabitat(anchors,x,z,offset);
    const chance=rng(),rank=rng(),rotation=rng()*TAU,size=.68+rng()*.79,height=.70+rng()*.52,variation=.78+rng()*.35;
    // Wet sedge meadows, open swales and broken patches under the canopy.
    // All candidates consume the same random values before any filtering.
    const density=clamp(.09+meadow*.95+canopy*.06-root*.4,0,.92);
    if(chance<density)result.push({x,z,zz,offset,canopy,litter,root,meadow,rank,rotation,size,height,variation});
  }
  return result;
}
export function ecologyDensity(quality,delta,kind){
  if(kind==='roots')return quality==='low'||delta>2?0:quality==='balanced'?.64:1;
  const q=quality==='low'?.20:quality==='balanced'?.57:1;
  return q*(delta<=1?1:delta===2?.55:delta===3?.24:0);
}
export function buildMeadowGeometry(seed=71893){
  const rng=random(seed),p=[],c=[];
  const tri=(a,b,d,shade,tint)=>{p.push(...a,...b,...d);for(const v of shade)c.push(v*tint[0],v*tint[1],v*tint[2]);};
  // Narrow curved leaves; dark bases and warm backlit tips. A sparse seed
  // head breaks the repeated silhouette without alpha cards or extra draws.
  for(let i=0;i<14;i++){
    const a=i*2.399+rng()*.83,dx=Math.cos(a),dz=Math.sin(a),r=Math.sqrt(rng())*.27;
    const x=Math.cos(a+.8)*r,z=Math.sin(a+.8)*r,h=.17+rng()*.34,w=.010+rng()*.022,bend=.055+rng()*.16;
    const at=(t,sign,width)=>[x+dx*bend*t*t-dz*sign*width,h*(t-.12*t*t),z+dz*bend*t*t+dx*sign*width];
    const a0=at(0,-1,w*.7),a1=at(0,1,w*.7),b0=at(.55,-1,w),b1=at(.55,1,w),tip=at(1,0,0);
    const shade=.75+rng()*.31,tint=i%5===0?[1.13,1.04,.63]:[.85,1,.68];
    tri(a0,a1,b0,[.39*shade,.43*shade,.84*shade],tint);
    tri(a1,b1,b0,[.43*shade,.88*shade,.84*shade],tint);
    tri(b0,b1,tip,[.84*shade,.88*shade,1.17*shade],tint);
    if(i%7===0){
      const sx=tip[0],sy=tip[1],sz=tip[2],s=.017;
      tri([sx-dz*s,sy-.04,sz+dx*s],[sx+dz*s,sy-.04,sz-dx*s],[sx,sy+.055,sz],[.86,.91,1.12],[1.24,1.07,.69]);
    }
  }
  const g=new THREE.BufferGeometry();g.name='Riparian meadow / curved blades and seed heads';
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));
  g.computeVertexNormals();g.computeBoundingSphere();return g;
}
export function attachMeadowWind(material,clock){
  if(material.userData.meadowWind)return material;
  const original=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);shader.uniforms.meadowTime=clock;
    shader.vertexShader='uniform float meadowTime;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',[
      '#include <begin_vertex>',
      'vec3 meadowOrigin=(modelMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;',
      '#ifdef USE_INSTANCING',
      'meadowOrigin=(modelMatrix*instanceMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;',
      '#endif',
      'float meadowPhase=meadowOrigin.x*.31+meadowOrigin.z*.23;',
      'float meadowWeight=pow(max(0.0,position.y),1.65);',
      'float meadowGust=.62+.38*sin(meadowTime*.43+meadowPhase*.31);',
      'transformed.x+=meadowWeight*meadowGust*(.14*sin(meadowTime*1.8+meadowPhase)+.045*sin(meadowTime*3.2+meadowPhase*1.7));',
      'transformed.z+=meadowWeight*meadowGust*.09*cos(meadowTime*1.4+meadowPhase);'
    ].join('\n'));
  };
  material.customProgramCacheKey=()=>key+'|meadow-wind-v1';
  material.userData.meadowWind=true;material.needsUpdate=true;return material;
}
const GRASS=['#7b9450','#77977c','#a69a57'];
const ROOT=['#66503a','#615445','#786043'];
export class GroundEcology{
  constructor(clock){
    this.grass=buildMeadowGeometry();
    this.root=new THREE.CylinderGeometry(.67,1,1,6,1,false).translate(0,.5,0);
    this.root.name='Exposed tapering roots';
    const p=this.root.attributes.position,col=[];
    for(let i=0;i<p.count;i++){
      const tone=.72+.20*p.getY(i)+.10*Math.sin(Math.atan2(p.getZ(i),p.getX(i))*3);
      col.push(tone,tone*.97,tone*.91);
    }
    this.root.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    this.root.computeBoundingSphere();
    this.grassMaterial=attachMeadowWind(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.98,side:THREE.DoubleSide}),clock);
    this.rootMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94});
    this.materials=[this.grassMaterial,this.rootMaterial];
  }
  populate(group,index,biome,quality,chunkSize,columns,banks,shoreline,clearing,blocked){
    const grass=[],roots=[],start=index*chunkSize;
    for(const {side,geometry,anchors} of banks){
      for(const a of meadowCandidates(index,side,shoreline,anchors,chunkSize)){
        if(a.rank>ecologyDensity(quality,0,'grass')||clearing(a.x,a.z,side,.30)||blocked(a.x,a.z,side,.17))continue;
        const surface=sampleBankSurface(geometry,columns,side,a.x,a.zz);
        if(!surface||surface.normal.y<.69)continue;
        grass.push({...a,y:surface.y,normal:surface.normal});
      }
      if(quality==='low')continue;
      for(const tree of anchors){
        if(tree.index!==index||tree.outer||tree.zz<2.8||tree.zz>chunkSize-2.8||clearing(tree.x,tree.z,side,2.5))continue;
        const rng=random(Math.imul(index+7131,27191)^Math.imul(side,8123)^Math.imul(Math.floor(tree.zz*1000),137));
        const rank=rng();
        if(rank>ecologyDensity(quality,0,'roots'))continue;
        // Root paths emanate from real trunk positions. Every segment uses
        // the actual triangulated surface at both ends, not a flat decal.
        for(let r=0;r<4;r++){
          const angle=tree.rotation+r*TAU/4+(rng()-.5)*.75,len=Math.min(2.25,.72+tree.height*.059+rng()*.60);
          const width=Math.min(.20,.055+tree.trunk*.25)*(.8+rng()*.3),bend=(rng()-.5)*.52,points=[];
          const tones=Array.from({length:3},()=>.83+rng()*.25);
          for(let j=0;j<=3;j++){
            const t=j/3,d=.10+len*t,a=angle+bend*t;
            const x=tree.x+Math.cos(a)*d,z=tree.z+Math.sin(a)*d,zz=z-start;
            const sample=zz>=0&&zz<=chunkSize?sampleBankSurface(geometry,columns,side,x,zz):null;
            if(!sample||clearing(x,z,side,.2)||blocked(x,z,side,.02,true)){points.length=0;break;}
            const radius=width*(1-.83*t);
            points.push({x,y:sample.y+radius*(.34-.72*t)+(.075*(1-t)),zz,radius});
          }
          for(let j=0;j<points.length-1;j++){
            const a=points[j],b=points[j+1];roots.push({a,b,rank,variation:tones[j]});
          }
        }
      }
    }
    const up=new THREE.Vector3(0,1,0),pos=new THREE.Vector3(),scale=new THREE.Vector3(),q=new THREE.Quaternion(),yaw=new THREE.Quaternion(),axis=new THREE.Vector3(),normal=new THREE.Vector3(),matrix=new THREE.Matrix4(),color=new THREE.Color(),shadeColor=new THREE.Color('#4c693d');
    for(const [kind,list,g,mat,hex] of [['grass',grass,this.grass,this.grassMaterial,GRASS[biome]],['roots',roots,this.root,this.rootMaterial,ROOT[biome]]]){
      if(!list.length)continue;
      list.sort((a,b)=>a.rank-b.rank);
      const mesh=new THREE.InstancedMesh(g,mat,list.length);
      mesh.name=g.name;mesh.userData.ecologyKind=kind;mesh.userData.ecologyRanks=list.map(a=>a.rank);
      for(let i=0;i<list.length;i++){
        const a=list[i];
        if(kind==='grass'){
          pos.set(a.x,a.y-.013,a.zz);scale.set(a.size,a.height,a.size);
          normal.copy(a.normal).lerp(up,.77).normalize();
          q.setFromUnitVectors(up,normal).multiply(yaw.setFromAxisAngle(up,a.rotation));
          color.set(hex).multiplyScalar(a.variation).lerp(shadeColor,a.canopy*.30);
        }else{
          const {a:from,b:to}=a;
          pos.set(from.x,from.y,from.zz);axis.set(to.x-from.x,to.y-from.y,to.zz-from.zz);
          const length=axis.length();q.setFromUnitVectors(up,axis.normalize());
          scale.set(from.radius,length+.018,from.radius*.88);color.set(hex).multiplyScalar(a.variation);
        }
        matrix.compose(pos,q,scale);mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color);
      }
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
      mesh.receiveShadow=true;mesh.castShadow=false;mesh.computeBoundingSphere();
      if(kind==='grass')mesh.boundingSphere.radius+=.16; // conservative animated bound
      group.add(mesh);
    }
  }
  updateMesh(mesh,quality,delta){
    const kind=mesh.userData.ecologyKind;if(!kind)return;
    const ranks=mesh.userData.ecologyRanks,limit=ecologyDensity(quality,delta,kind);
    let count=0;
    while(limit>0&&count<ranks.length&&ranks[count]<=limit)count++;
    mesh.count=count;mesh.visible=count>0;
  }
  dispose(){this.grass.dispose();this.root.dispose();for(const material of this.materials)material.dispose();}
}
