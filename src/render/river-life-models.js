import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const RIVER_LIFE_KINDS = Object.freeze(['angler', 'camp', 'deer', 'otters', 'heron', 'ranger', 'cabin', 'cairn', 'tracks', 'bigfoot']);
const P = Object.freeze({ wood:'#705642',end:'#b09a73',darkWood:'#423b2f',stone:'#7c8377',moss:'#66764b',cream:'#e1d9bb',dark:'#273b37',black:'#1b2825',skin:'#bc8865',olive:'#79815b',rust:'#c47543',blue:'#668c96',canvas:'#d7a257',red:'#af563a',metal:'#a0aca1',deer:'#947052',deerLight:'#c7ac7b',otter:'#664b37',fur:'#493c2b',furLight:'#6e5940' });

/** Shared matte geometry: no downloaded assets or DOM-dependent textures. */
export class RiverLifeAssets {
  constructor() {
    this.resources=new Set();this.templates=new Map();
    this.solid=this.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87,metalness:.015}));
    this.ember=this.own(new THREE.MeshStandardMaterial({vertexColors:true,emissive:'#ef6d22',emissiveIntensity:1.1,roughness:1}));
    this.window=this.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87,metalness:.015,emissive:0xffb45d,emissiveIntensity:0}));
    this.smoke=this.own(new THREE.MeshBasicMaterial({color:'#b8bbae',transparent:true,opacity:.1,depthWrite:false}));
    this.ripple=this.own(new THREE.MeshBasicMaterial({color:'#d3e4d6',transparent:true,opacity:.36,depthWrite:false,side:THREE.DoubleSide}));
    this.line=this.own(new THREE.LineBasicMaterial({color:'#d6d5b9',transparent:true,opacity:.62,depthWrite:false}));
    this.primitives={box:this.own(new THREE.BoxGeometry(1,1,1)),sphere:this.own(new THREE.SphereGeometry(1,10,7)),cylinder:this.own(new THREE.CylinderGeometry(1,1,1,8)),cone:this.own(new THREE.ConeGeometry(1,1,7)),stone:this.own(new THREE.IcosahedronGeometry(1,0)),ring:this.own(new THREE.TorusGeometry(1,.024,4,28))};
  }
  own(resource){this.resources.add(resource);return resource;}
  group(parent,name,x=0,y=0,z=0,ground=false){const g=new THREE.Group();g.name=name;g.position.set(x,y,z);if(ground)g.userData.ground={x,z,lift:y};parent.add(g);return g;}
  builder(parent,name='River life detail',material=this.solid){
    const parts=[],matrix=new THREE.Matrix4(),quaternion=new THREE.Quaternion(),color=new THREE.Color();
    const add=(shape,tone,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0)=>{
      const original=this.primitives[shape],geometry=original.index?original.toNonIndexed():original.clone();geometry.deleteAttribute('uv');
      quaternion.setFromEuler(new THREE.Euler(rx,ry,rz));matrix.compose(new THREE.Vector3(x,y,z),quaternion,new THREE.Vector3(sx,sy,sz));geometry.applyMatrix4(matrix);
      color.set(P[tone]||tone);const colors=new Float32Array(geometry.attributes.position.count*3);for(let i=0;i<colors.length;i+=3){colors[i]=color.r;colors[i+1]=color.g;colors[i+2]=color.b;}geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));parts.push(geometry);
    };
    return {
      box:(c,x,y,z,sx,sy,sz,rx,ry,rz)=>add('box',c,x,y,z,sx,sy,sz,rx,ry,rz),
      sphere:(c,x,y,z,sx,sy=sx,sz=sx,rx,ry,rz)=>add('sphere',c,x,y,z,sx,sy,sz,rx,ry,rz),
      stone:(c,x,y,z,sx,sy=sx,sz=sx,rx,ry,rz)=>add('stone',c,x,y,z,sx,sy,sz,rx,ry,rz),
      cone:(c,x,y,z,sx,sy,sz=sx,rx,ry,rz)=>add('cone',c,x,y,z,sx,sy,sz,rx,ry,rz),
      cylinder:(c,x,y,z,sx,sy,sz=sx,rx,ry,rz)=>add('cylinder',c,x,y,z,sx,sy,sz,rx,ry,rz),
      ring:(c,x,y,z,sx,sy=sx,sz=sx,rx,ry,rz)=>add('ring',c,x,y,z,sx,sy,sz,rx,ry,rz),
      rod:(c,a,b,radius=.035)=>{
        const direction=new THREE.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]),length=direction.length();if(length<.00001)return;
        const e=new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize()));
        add('cylinder',c,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,radius,length,radius,e.x,e.y,e.z);
      },
      finish:(shadow=true)=>{
        if(!parts.length)return null;const geometry=this.own(mergeGeometries(parts,false));for(const part of parts)part.dispose();geometry.computeBoundingSphere();geometry.computeBoundingBox();
        const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.castShadow=shadow;mesh.receiveShadow=material===this.solid;mesh.userData.shadowCandidate=shadow;parent.add(mesh);return mesh;
      },
    };
  }
  get(kind){if(!this.templates.has(kind)&&RIVER_LIFE_KINDS.includes(kind)){const root=new THREE.Group();root.name=`${kind} river story`;builders[kind](this,root);this.templates.set(kind,root);}return this.templates.get(kind);}
  dispose(){for(const resource of this.resources)resource.dispose();this.resources.clear();this.templates.clear();}
}

function stool(a,parent,x,z,color='canvas'){
  const p=a.builder(parent,'Folding camp stool');p.box(color,x,.48,z,.55,.07,.45);
  for(const side of [-1,1]){p.rod('metal',[x+side*.22,.04,z-.21],[x-side*.22,.46,z+.21],.025);p.rod('metal',[x+side*.22,.04,z+.21],[x-side*.22,.46,z-.21],.025);}p.finish();
}
function person(a,parent,{name,jacket='olive',vest='cream',pack=false,hat='olive'}){
  const figure=a.group(parent,`${name}-person`,0,0,0,true),b=a.builder(figure,'Wading boots, trousers and jacket');
  for(const side of [-1,1]){b.box('dark',side*.15,.11,.05,.22,.22,.4);b.box('olive',side*.15,.5,0,.19,.65,.21,0,0,side*-.035);}
  b.sphere(jacket,0,1.05,0,.3,.39,.19);b.box(vest,0,1.1,.07,.46,.48,.27);b.box(jacket,0,1.12,.216,.045,.45,.025);
  for(const side of [-1,1])b.box(jacket,side*.145,1.07,.22,.13,.14,.038);
  b.box('dark',0,.83,.08,.47,.045,.26);b.box('metal',.05,.83,.226,.075,.055,.023);
  if(pack){b.box('rust',0,1.15,-.25,.39,.5,.25,-.08);b.cylinder('cream',0,1.46,-.27,.11,.48,.11,0,0,Math.PI/2);for(const side of [-1,1])b.box('dark',side*.16,1.16,-.08,.035,.5,.37);}b.finish();
  const head=a.group(figure,`${name}-head`,0,1.43,.025),h=a.builder(head,'Face and weathered brimmed hat');
  h.cylinder('skin',0,-.035,0,.075,.16);h.sphere('skin',0,.14,.015,.139,.18,.13);h.sphere('skin',0,.13,.139,.043,.044,.04);h.box('dark',0,.18,.134,.2,.042,.025);
  h.cylinder(hat,0,.275,0,.177,.145,.155);h.cylinder(hat,0,.21,.027,.29,.025,.235);h.cylinder('dark',0,.22,0,.181,.035,.159);h.finish();
  for(const side of [-1,1]){const arm=a.group(figure,`${name}-arm-${side}`,side*.29,1.32,.02),p=a.builder(arm,'Articulated coat sleeve and hand');p.rod(jacket,[0,0,0],[side*.04,-.29,.06],.095);p.rod(jacket,[side*.04,-.29,.06],[side*.02,-.49,.18],.075);p.sphere('skin',side*.02,-.52,.2,.073,.086,.066);p.finish();}
  return figure;
}
function makeAngler(a,root){
  const shelf=a.group(root,'angler-shelf',0,.02,.05,true),b=a.builder(shelf,'Flat casting rock and fishing gear');
  b.stone('stone',0,.09,0,.95,.19,.77,0,.2,0);b.box('rust',-.7,.3,-.25,.47,.25,.29);b.box('cream',-.7,.44,-.25,.49,.06,.31);b.box('dark',-.7,.485,-.25,.18,.028,.04);b.cylinder('metal',.75,.23,-.16,.16,.35);b.cylinder('dark',.75,.414,-.16,.136,.008);
  b.rod('wood',[-.5,.15,-.6],[-.65,.18,.75],.03);b.ring('wood',-.67,.2,.92,.27,.41,.25,Math.PI/2);b.finish();
  const human=person(a,root,{name:'angler',jacket:'blue',vest:'olive',hat:'cream'});human.userData.ground.lift=.23;
  const rod=a.group(human,'angler-rod',.3,1.19,.33),p=a.builder(rod,'Flexible fly rod and reel'),points=[[0,-.12,0],[.025,.38,.46],[.06,.9,1.12],[.1,1.33,1.83],[.12,1.48,2.22]];
  for(let i=0;i<points.length-1;i++)p.rod(i?'dark':'end',points[i],points[i+1],.023-i*.0045);
  p.cylinder('metal',-.06,.03,.04,.07,.045,.07,0,0,Math.PI/2);p.finish(false);
}
function makeCamp(a,root){
  const tent=a.group(root,'camp-tent',-.8,.03,-.65,true),p=a.builder(tent,'Ochre ridge tent with open entrance');
  p.box('dark',0,.025,0,2.8,.06,2.7);
  for(const side of [-1,1]){
    p.box('canvas',side*.68,.77,0,1.98,.045,2.75,0,0,side*-.81);
    p.rod('cream',[0,1.48,-1.36],[side*1.37,.045,-1.36],.023);p.rod('cream',[0,1.48,1.36],[side*1.37,.045,1.36],.023);
    p.rod('cream',[side*.62,.82,1.38],[side*.4,.07,1.4],.035);p.rod('cream',[side*1,.42,1.38],[side*1.65,.02,1.9],.012);p.rod('wood',[side*1.65,-.05,1.9],[side*1.65,.15,1.9],.025);
  }
  p.rod('dark',[0,0,-1.32],[0,1.5,-1.32],.035);p.rod('dark',[0,0,1.32],[0,1.5,1.32],.035);p.rod('cream',[0,1.5,-1.4],[0,1.5,1.4],.03);
  p.box('olive',.1,.12,.25,.63,.13,1.7);p.box('cream',.1,.2,-.32,.54,.12,.35);p.cylinder('rust',1.3,.21,.9,.19,.65,.19,0,0,Math.PI/2);p.box('dark',1.25,.415,.9,.035,.015,.39);p.finish();
  const fire=a.group(root,'camp-fire',1.65,.04,1.45,true),f=a.builder(fire,'Contained stone fire ring, charred logs and enamel kettle');
  for(let i=0;i<10;i++){const angle=i/10*Math.PI*2;f.stone('stone',Math.cos(angle)*.47,.12,Math.sin(angle)*.47,.17,.12,.15,.2,angle,0);}
  for(const side of [-1,1])f.rod('darkWood',[-.3,.1,side*.17],[.32,.12,-side*.17],.085);
  f.rod('dark',[-.4,.1,0],[-.4,.88,0],.025);f.rod('dark',[.4,.1,0],[.4,.88,0],.025);f.rod('dark',[-.4,.88,0],[.4,.88,0],.023);f.cylinder('dark',0,.58,0,.13,.19);f.ring('metal',0,.75,0,.11,.1,.11);f.finish();
  const ember=a.group(fire,'camp-embers'),e=a.builder(ember,'Small sheltered embers',a.ember);
  for(let i=0;i<5;i++)e.stone(i%2?'#f2ac50':'#d85e22',Math.sin(i*2.3)*.18,.18+(i%2)*.08,Math.cos(i*2.3)*.18,.1,.18+i*.012,.09);e.finish(false);
  for(let i=0;i<4;i++){const smoke=new THREE.Mesh(a.primitives.sphere,a.smoke);smoke.name=`camp-smoke-${i}`;smoke.userData.optional=true;fire.add(smoke);}
  const kit=a.group(root,'camp-kit',1.1,.02,-.3,true);stool(a,kit,.4,0,'blue');const k=a.builder(kit,'Picnic supplies and carefully stacked firewood');
  k.box('olive',-.15,.24,-.7,.55,.45,.4);k.box('cream',-.15,.48,-.7,.58,.05,.43);k.cylinder('cream',-.2,.58,-.7,.065,.15);
  for(let i=0;i<5;i++)k.rod('wood',[-.6+i%3*.13,.1+Math.floor(i/3)*.13,-.28],[-.6+i%3*.13,.1+Math.floor(i/3)*.13,.36],.08);k.finish();
}
function deer(a,root,name,x,z,size){
  const actor=a.group(root,name,x,0,z,true);actor.scale.setScalar(size);const b=a.builder(actor,'Slender deer body, white rump and tail');
  b.sphere('deer',0,1.01,0,.3,.42,.66);b.sphere('deerLight',0,.92,.24,.22,.26,.32);b.sphere('cream',0,1.08,-.59,.2,.23,.07);b.cone('deer',0,1.28,-.62,.1,.34,.11,-.65);
  if(size<.8)for(let i=0;i<12;i++){const side=i%2?-1:1;b.sphere('cream',side*.28,.97+Math.floor(i/6)*.16,-.38+(i%6)*.14,.036,.034,.04);}b.finish();
  for(const side of [-1,1])for(const end of [-1,1]){const leg=a.group(actor,`${name}-leg-${side}-${end}`,side*.19,.93,end*.42),l=a.builder(leg,'Tapered deer leg and dark hoof');l.rod('deer',[0,0,0],[0,-.41,end*-.065],.065);l.rod('deerLight',[0,-.41,end*-.065],[0,-.82,.02],.037);l.box('dark',0,-.87,.055,.092,.12,.15);l.finish();}
  const head=a.group(actor,`${name}-head`,0,1.17,.41),h=a.builder(head,'Alert deer neck, muzzle and broad ears');
  h.rod('deer',[0,0,0],[0,.55,.16],.16);h.sphere('deer',0,.57,.19,.15,.24,.21,.4);h.sphere('deerLight',0,.46,.36,.11,.12,.18);h.sphere('dark',0,.42,.49,.09,.066,.05);
  for(const side of [-1,1]){h.sphere('deer',side*.17,.8,.14,.09,.23,.055,0,0,side*-.55);h.sphere('deerLight',side*.17,.805,.19,.052,.16,.015,0,0,side*-.55);h.sphere('black',side*.13,.58,.3,.025,.03,.02);}h.finish();return actor;
}
function makeDeer(a,root){deer(a,root,'deer-doe',-.6,0,1);deer(a,root,'deer-fawn',.85,-.7,.62);const grazing=a.group(root,'deer-grazing',-.3,.02,.5,true),p=a.builder(grazing,'Trampled grasses beside a drinking place');for(let i=0;i<9;i++)p.cone('moss',Math.sin(i*2)*.7,.12,Math.cos(i*2)*.4,.045,.3,.035,Math.sin(i)*.4,0,.2);p.finish(false);}
function otter(a,root,name,x,z,size){
  const animal=a.group(root,name,x,.08,z,true);animal.scale.setScalar(size);const b=a.builder(animal,'River otter with tapered tail and whiskered face');
  b.sphere('otter',0,.23,0,.19,.22,.52);b.sphere('deerLight',0,.22,.38,.15,.15,.2);b.sphere('otter',0,.37,.46,.19,.16,.19);b.sphere('deerLight',0,.31,.61,.13,.08,.07);b.sphere('black',0,.34,.665,.04,.026,.025);b.cone('otter',0,.16,-.73,.15,.73,.13,-Math.PI/2-.14);
  for(const side of [-1,1]){b.sphere('otter',side*.16,.46,.43,.055,.06,.042);b.sphere('black',side*.096,.4,.61,.025,.025,.015);for(const end of [-1,1])b.sphere('otter',side*.22,.08,end*.28,.11,.07,.17,0,side*.4);for(let i=0;i<3;i++)b.rod('cream',[side*.08,.32,.64],[side*.26,.31+i*.025,.63-i*.028],.004);}b.finish();return animal;
}
function makeOtters(a,root){
  otter(a,root,'otter-one',-.5,.1,1);otter(a,root,'otter-two',.6,-.25,.8);const log=a.group(root,'otter-log',0,.03,-.8,true),p=a.builder(log,'Mossy shore log with gnawed pale end');p.rod('wood',[-1.45,.23,0],[1.4,.23,.08],.22);p.cylinder('end',1.42,.23,.08,.21,.025,.21,0,0,Math.PI/2);p.box('moss',-.35,.42,-.03,1.2,.06,.16);p.rod('darkWood',[.4,.33,-.03],[.65,.63,-.4],.055);p.finish();
  for(let i=0;i<2;i++){const ring=new THREE.Mesh(a.primitives.ring,a.ripple);ring.name=`otter-ripple-${i}`;ring.rotation.x=Math.PI/2;ring.userData.optional=i>0;root.add(ring);}
}
function makeHeron(a,root){
  const actor=a.group(root,'heron-bird',0,.05,0,true),body=a.builder(actor,'Blue heron long legs and slate plumage');
  for(const side of [-1,1]){body.rod('dark',[side*.075,.75,0],[side*.09,.36,-.055],.019);body.rod('dark',[side*.09,.36,-.055],[side*.085,.025,.035],.015);for(let i=-1;i<=1;i++)body.rod('dark',[side*.085,.025,.035],[side*.085+i*.04,.02,.22],.009);}
  body.sphere('blue',0,.91,-.04,.19,.28,.4,-.2);body.cone('dark',0,.91,-.43,.12,.36,.11,-Math.PI/2);body.finish();
  const head=a.group(actor,'heron-head',0,1.04,.22),h=a.builder(head,'S-curved ivory neck, crest and pointed bill');h.rod('cream',[0,0,0],[0,.28,-.02],.065);h.rod('cream',[0,.28,-.02],[0,.48,.12],.053);h.sphere('cream',0,.5,.15,.085,.09,.13);h.cone('canvas',0,.49,.39,.043,.35,.043,Math.PI/2);h.rod('dark',[0,.55,.16],[0,.57,-.1],.022);for(const side of [-1,1])h.sphere('black',side*.068,.52,.21,.016,.017,.018);h.finish();
  for(const side of [-1,1]){const wing=a.group(actor,`heron-wing-${side}`,side*.12,1.02,-.1),w=a.builder(wing,'Layered flight feathers');w.sphere('blue',side*.18,-.04,-.08,.25,.1,.39,0,side*-.5);for(let i=0;i<7;i++)w.sphere(i%2?'dark':'blue',side*(.29+i*.07),-.07,-.2-i*.045,.08,.035,.27,0,side*-.45);w.finish();}
  const stones=a.group(root,'heron-stones',0,.02,.1,true),s=a.builder(stones,'Smooth stones at the wading shelf');s.stone('stone',0,.04,0,.45,.1,.4);s.stone('moss',.7,.06,-.25,.27,.15,.3);s.finish();
}
function sign(a,root,name,x,z,color='olive'){
  const post=a.group(root,name,x,.02,z,true),p=a.builder(post,'Weathered trail sign and river blaze');p.box('wood',0,.88,0,.13,1.85,.13);p.box(color,0,1.55,.055,1.02,.35,.105,0,0,-.035);p.box('cream',-.13,1.55,.115,.46,.045,.012);p.box('cream',.13,1.61,.116,.2,.04,.012,0,0,-.58);p.box('cream',.13,1.49,.116,.2,.04,.012,0,0,.58);p.box('cream',0,.87,.073,.085,.25,.012);p.box('rust',0,.87,.082,.045,.15,.012);p.finish();
}
function makeRanger(a,root){person(a,root,{name:'ranger',jacket:'cream',vest:'olive',pack:true,hat:'olive'});sign(a,root,'ranger-sign',-1.15,-.45);const p=a.builder(root,'Ranger walking staff');p.rod('wood',[.55,0,.25],[.48,1.42,.28],.03);p.box('dark',.48,1.25,.28,.06,.23,.06);p.finish();}
function canoe(a,parent,name,x,y,z,rotation=0){
  const group=a.group(parent,name,x,y,z);group.rotation.y=rotation;const p=a.builder(group,'Cedar canoe, thwarts and paddle');p.sphere('rust',0,.19,0,.5,.25,1.8);p.sphere('darkWood',0,.34,0,.42,.065,1.6);for(const zz of [-.65,.65])p.box('end',0,.35,zz,.79,.045,.16);
  for(const side of [-1,1]){p.rod('end',[side*.08,.39,-1.7],[side*.45,.4,-.7],.03);p.rod('end',[side*.45,.4,-.7],[side*.45,.4,.7],.03);p.rod('end',[side*.45,.4,.7],[side*.08,.39,1.7],.03);}p.rod('wood',[-.5,.46,-.7],[.5,.46,.6],.025);p.box('end',.55,.46,.69,.14,.045,.4,0,-.66);p.finish();
}
function makeCabin(a,root){
  const house=a.group(root,'cabin-house',0,.18,-.8,true),p=a.builder(house,'Fishing cabin with plank siding, stone piers and cedar roof');
  for(const x of [-1.5,1.5])for(const z of [-1.3,1.3])p.stone('stone',x,.07,z,.35,.32,.34);p.box('darkWood',0,.27,0,3.4,.22,3);
  for(let i=0;i<12;i++){const y=.45+i*.155,c=i%3?'wood':'end';p.box(c,-1.58,y,0,.14,.145,3);p.box(c,1.58,y,0,.14,.145,3);p.box(c,0,y,-1.43,3.2,.145,.14);p.box(c,-.88,y,1.43,1.4,.145,.14);p.box(c,1.2,y,1.43,.75,.145,.14);}
  for(let i=0;i<7;i++)for(const z of [-1.43,1.43])p.box(i%2?'wood':'end',0,2.29+i*.13,z,3.2-i*.43,.135,.14);
  for(const side of [-1,1])p.box('darkWood',side*.88,2.65,0,2.12,.13,3.65,0,0,side*-.5);p.box('end',0,3.17,0,.14,.14,3.75);p.box('dark',.35,1.15,1.5,.85,1.72,.12);
  for(let i=0;i<5;i++)p.box('olive',.01+i*.17,1.13,1.58,.16,1.67,.04);p.sphere('metal',.64,1.12,1.63,.035);
  p.box('cream',-.85,1.5,1.54,.83,.78,.07);const pane=a.builder(house,'Cabin window glass',a.window);pane.box('blue',-.85,1.5,1.585,.66,.61,.04);pane.finish(false);p.box('end',-.85,1.5,1.62,.05,.67,.03);p.box('end',-.85,1.5,1.62,.71,.05,.03);p.box('rust',-.85,1.05,1.69,.88,.16,.28);
  for(let i=0;i<6;i++)p.stone('moss',-1.2+i*.14,1.2,1.69,.12,.13,.1);
  p.box('cream',.4,2.19,1.55,1.15,.25,.07);p.sphere('blue',.35,2.19,1.596,.28,.07,.016);p.cone('blue',.66,2.19,1.596,.085,.17,.025,0,0,-Math.PI/2);p.sphere('dark',.15,2.2,1.616,.014);
  p.box('stone',-.8,2.7,-.7,.43,1.45,.43);p.box('darkWood',-.8,3.46,-.7,.57,.12,.56);p.finish();
  const porch=a.group(root,'cabin-porch',0,.11,1.3,true),d=a.builder(porch,'Rough plank landing, mooring line and supplies');
  for(let i=0;i<10;i++)d.box(i%3?'end':'wood',0,.2,-.9+i*.23,3.6,.11,.21);for(const x of [-1.65,1.65])for(const z of [-.85,1.15])d.cylinder('wood',x,-.04,z,.08,.8);
  d.box('rust',-1.08,.46,-.35,.56,.44,.43);d.box('cream',-1.08,.71,-.35,.6,.06,.47);d.cylinder('cream',-.96,.82,-.35,.075,.16);d.ring('cream',1.2,.28,.62,.27,.27,.27,Math.PI/2);d.box('metal',1.4,.33,.6,.23,.06,.07);d.finish();
  const bank=a.group(root,'cabin-canoe-bank',2.55,.07,0,true);canoe(a,bank,'cabin-canoe',0,0,0,-.2);
  const lantern=a.group(house,'cabin-lantern',.95,1.7,1.64),l=a.builder(lantern,'Porch lantern',a.ember);l.box('#cdaa63',0,0,0,.12,.2,.12);l.finish(false);
}
function makeCairn(a,root){
  const stack=a.group(root,'cairn-stones',0,.02,0,true),p=a.builder(stack,'Balanced granite trail cairn');for(let i=0;i<6;i++){const width=.62-i*.077;p.stone(i%2?'stone':'end',Math.sin(i*1.7)*.055,.16+i*.23,Math.cos(i*1.9)*.03,width,.17-i*.011,width*.75,.03,i*1.7,.04);}p.stone('moss',-.52,.09,.25,.35,.14,.27);p.finish();sign(a,root,'cairn-marker',1.15,-.25,'darkWood');
}
function makeTracks(a,root){
  for(let i=0;i<6;i++){const foot=a.group(root,`tracks-foot-${i}`,(i%2?.28:-.28)+Math.sin(i*.7)*.1,.014,.8-i*.61,true);foot.rotation.y=(i%2?.12:-.12)+.12;const p=a.builder(foot,'Oversized five-toed footprint pressed into wet silt');p.sphere('darkWood',0,0,-.06,.18,.016,.31);p.sphere('darkWood',0,0,.13,.21,.016,.2);for(let toe=0;toe<5;toe++)p.sphere('darkWood',-.16+toe*.079,0,.29+Math.sin(toe/4*Math.PI)*.07,.047-toe*.0035,.018,.072-toe*.005);p.finish(false);}
  const branch=a.group(root,'tracks-branch',.9,.03,-.8,true),b=a.builder(branch,'Freshly snapped branch with pale splinters');b.rod('wood',[0,.13,-.7],[.35,.16,.7],.12);b.rod('wood',[.3,.14,.5],[.7,.34,.63],.045);for(let i=0;i<4;i++)b.rod('end',[.35+Math.sin(i)*.06,.16+Math.cos(i)*.07,.67],[.39+Math.sin(i)*.06,.17+Math.cos(i)*.07,.92+i*.025],.018);b.finish();
}
function makeBigfoot(a,root){
  const trunk=a.group(root,'bigfoot-trunk',-.85,0,-.55,true),tree=a.builder(trunk,'Old snapped cedar at the edge of the clearing');tree.cylinder('darkWood',0,1.85,0,.34,3.7,.3,0,0,-.035);
  for(let i=0;i<9;i++){const angle=i/9*Math.PI*2;tree.box(i%2?'wood':'furLight',Math.sin(angle)*.32,1.75,Math.cos(angle)*.29,.06,3.35,.045,0,-angle);}tree.rod('darkWood',[0,2.4,0],[-.7,2.8,-.25],.13);tree.rod('wood',[-.7,2.8,-.25],[-.87,2.91,-.27],.085);for(let i=0;i<4;i++)tree.rod('darkWood',[0,.22,0],[Math.sin(i*1.6)*.67,.05,Math.cos(i*1.6)*.65],.13);tree.finish();
  // Keep a shoulder and both long arms readable from the upstream kayak angle.
  const actor=a.group(root,'bigfoot-actor',-.2,.02,.03,true),b=a.builder(actor,'Broad shaggy shoulders, barrel chest and fur fringe');b.sphere('fur',0,1.64,0,.54,.74,.35);b.sphere('furLight',0,1.65,.27,.3,.45,.12);b.sphere('fur',0,1.12,-.02,.37,.37,.31);
  for(let i=0;i<48;i++){const angle=i*2.39996,y=1.08+i/48*1.16,radius=.42+Math.sin((y-1)/1.3*Math.PI)*.095;b.cone(i%3?'fur':'furLight',Math.sin(angle)*radius,y,Math.cos(angle)*.31,.065,.24,.045,.08,angle,Math.PI+Math.sin(angle)*.14);}b.finish();
  const head=a.group(actor,'bigfoot-head',0,2.3,.015),h=a.builder(head,'Heavy brow, small dark eyes and broad muzzle');h.sphere('fur',0,.24,.02,.29,.36,.26);h.sphere('furLight',0,.16,.214,.205,.19,.08);h.sphere('fur',0,.285,.255,.23,.065,.057);h.sphere('darkWood',0,.17,.3,.09,.085,.065);h.box('darkWood',0,.045,.273,.15,.023,.016);for(const side of [-1,1])h.sphere('black',side*.092,.235,.276,.029,.022,.013);for(let i=0;i<9;i++)h.cone(i%2?'fur':'furLight',Math.sin(i*2.4)*.23,.11,Math.cos(i*2.4)*.23,.065,.23,.04,0,i,Math.PI);h.finish();
  for(const side of [-1,1]){
    const arm=a.group(actor,`bigfoot-arm-${side}`,side*.51,2.11,0),p=a.builder(arm,'Long furred arm, knuckles and four fingers');p.rod('fur',[0,0,0],[side*.14,-.6,.025],.19);p.rod('fur',[side*.14,-.6,.025],[side*.17,-1.25,.12],.145);p.sphere('darkWood',side*.17,-1.32,.12,.14,.18,.1);for(let i=0;i<4;i++)p.rod('darkWood',[side*.17-.09+i*.06,-1.36,.13],[side*.17-.09+i*.06,-1.54+Math.abs(i-1.5)*.025,.16],.032);for(let i=0;i<7;i++)p.cone(i%2?'fur':'furLight',side*(.13+Math.sin(i)*.09),-.14-i*.16,-.08,.07,.26,.045,0,0,Math.PI+side*.18);p.finish();
    const leg=a.group(actor,`bigfoot-leg-${side}`,side*.24,1.08,0),l=a.builder(leg,'Powerful leg and oversized bare foot');l.rod('fur',[0,0,0],[side*.02,-.49,.04],.205);l.rod('fur',[side*.02,-.49,.04],[0,-.9,.04],.145);l.sphere('darkWood',0,-.94,.19,.18,.13,.34);for(let i=0;i<5;i++)l.sphere('darkWood',-.12+i*.06,-.95,.43,.035,.055,.09-i*.007);l.finish();
  }
}
const builders={angler:makeAngler,camp:makeCamp,deer:makeDeer,otters:makeOtters,heron:makeHeron,ranger:makeRanger,cabin:makeCabin,cairn:makeCairn,tracks:makeTracks,bigfoot:makeBigfoot};
