import * as THREE from 'three';
import { riverCenter, riverWidth } from '../game/river.js';

/** A non-interactive, lightweight visual landmark, independent of the course props. */
export class TrialFinish {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'River trial finish';
    const dark = new THREE.MeshStandardMaterial({ color: 0x163d42, roughness: .8 });
    const light = new THREE.MeshBasicMaterial({ color: 0xcdecea });
    const lime = new THREE.MeshBasicMaterial({ color: 0xd3f56a });
    this.materials = [dark, light, lime];
    this.geometries = [];
    const box = (w,h,d,mat,x,y,z=0) => {
      const geometry = new THREE.BoxGeometry(w,h,d);
      this.geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry,mat);
      mesh.position.set(x,y,z);
      this.group.add(mesh);
      return mesh;
    };
    this.pillars = [];
    for (const side of [-1,1]) {
      const post = new THREE.Group();
      const pieces = [box(.43,6.8,.43,dark,0,2.5),box(.58,.45,.58,lime,0,5.7),box(.5,.22,.5,light,0,5.14)];
      post.add(...pieces);
      this.group.add(post);
      this.pillars.push({ side, post });
    }
    this.beam = box(1,.11,.11,light,0,5.8);
    box(6.2,1.15,.20,dark,0,5.45);
    box(6.2,.09,.24,lime,0,6.02);
    box(6.2,.09,.24,lime,0,4.88);
    for (let i=0;i<8;i++) for (let row=0;row<2;row++) {
      if ((i+row)%2===0) box(.20,.20,.03,light,-2.84+i*.20,5.35+row*.20,-.12);
    }
    const canvas = document.createElement('canvas');
    canvas.width=512; canvas.height=128;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#163d42'; ctx.fillRect(0,0,512,128);
    ctx.fillStyle='#eaf6ef'; ctx.font='bold 82px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText('FINISH',256,66);
    const texture=new THREE.CanvasTexture(canvas); texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide});
    this.materials.push(material); this.texture=texture;
    const face=new THREE.PlaneGeometry(4.2,1.05); this.geometries.push(face);
    const sign=new THREE.Mesh(face,material); sign.position.set(.8,5.45,-.115); sign.rotation.y=Math.PI; this.group.add(sign);
    this.group.visible=false; scene.add(this.group);
  }

  update(distance, playerZ) {
    this.group.visible=Number.isFinite(distance) && distance-playerZ <= 125 && distance-playerZ >= -14;
    if (!this.group.visible || distance===this.distance) return;
    this.distance=distance;
    const width=riverWidth(distance)+.35;
    this.group.position.set(riverCenter(distance),0,distance);
    for (const {side,post} of this.pillars) post.position.x=side*width;
    this.beam.scale.x=width*2;
  }

  dispose() {
    this.group.removeFromParent();
    this.texture.dispose();
    for(const geometry of this.geometries) geometry.dispose();
    for(const material of this.materials) material.dispose();
  }
}
