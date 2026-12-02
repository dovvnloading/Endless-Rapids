import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** An original expedition kayak, modelled in metres and facing downstream (+Z). */
export function createKayak() {
  const group = new THREE.Group();
  group.name = 'Kestrel expedition kayak';
  const materials = {
    orange: new THREE.MeshPhysicalMaterial({ color: '#e85f2e', roughness: 0.33, metalness: 0.06, clearcoat: 0.4, clearcoatRoughness: 0.28 }),
    cream: new THREE.MeshStandardMaterial({ color: '#ece2c7', roughness: 0.62 }),
    dark: new THREE.MeshStandardMaterial({ color: '#182c2c', roughness: 0.64 }),
    black: new THREE.MeshStandardMaterial({ color: '#102124', roughness: 0.4, metalness: 0.15 }),
    olive: new THREE.MeshStandardMaterial({ color: '#7b835c', roughness: 0.91 }),
    skin: new THREE.MeshStandardMaterial({ color: '#b68562', roughness: 0.9 }),
    silver: new THREE.MeshStandardMaterial({ color: '#8d9a90', roughness: 0.35, metalness: 0.7 }),
    lime: new THREE.MeshStandardMaterial({ color: '#d0e49a', roughness: 0.55 }),
  };
  const staticGeometry = new Map();
  const ownedGeometries = [];

  function transformed(geometry, x, y, z, rx = 0, ry = 0, rz = 0) {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    geometry.applyMatrix4(matrix);
    return geometry;
  }

  function addStatic(key, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const list = staticGeometry.get(key) || [];
    list.push(transformed(geometry, x, y, z, rx, ry, rz));
    staticGeometry.set(key, list);
  }

  function block(key, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    addStatic(key, new THREE.BoxGeometry(sx, sy, sz), x, y, z, rx, ry, rz);
  }

  function tube(key, points, radius = 0.013) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    addStatic(key, new THREE.TubeGeometry(curve, Math.max(8, points.length * 4), radius, 5, false));
  }

  // Continuous hydrodynamic hull with many small facets and a warm ivory waterline.
  const vertices = [], colors = [], indices = [];
  const rings = 54, sides = 20;
  const red = new THREE.Color('#df5527');
  const light = new THREE.Color('#f1833f');
  const bottom = new THREE.Color('#c6bfa5');
  const tempColor = new THREE.Color();
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    const z = t * 4.3 - 2.05;
    const width = Math.pow(Math.sin(t * Math.PI), 0.68) * (0.43 + (1 - t) * 0.035);
    const lift = Math.pow(Math.abs(t - 0.46) * 1.8, 3) * 0.19;
    for (let side = 0; side <= sides; side++) {
      const angle = side / sides * Math.PI * 2;
      const x = Math.cos(angle) * width;
      const top = Math.sin(angle);
      const y = (top < 0 ? top * 0.23 : top * 0.20) + 0.09 + lift;
      vertices.push(x, y, z);
      tempColor.copy(top < -0.47 ? bottom : top > 0.77 ? light : red);
      tempColor.multiplyScalar(0.96 + Math.sin(ring * 0.7) * 0.025);
      colors.push(tempColor.r, tempColor.g, tempColor.b);
      if (ring < rings && side < sides) {
        const a = ring * (sides + 1) + side;
        indices.push(a, a + 1, a + sides + 1, a + 1, a + sides + 2, a + sides + 1);
      }
    }
  }
  const hullGeometry = new THREE.BufferGeometry();
  hullGeometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  hullGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  hullGeometry.setIndex(indices);
  hullGeometry.computeVertexNormals();
  const hullMaterial = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const hull = new THREE.Mesh(hullGeometry, hullMaterial);
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);
  ownedGeometries.push(hullGeometry);

  // Recessed cockpit, rubber coaming, fabric spray skirt and seat.
  const cockpit = new THREE.SphereGeometry(1, 24, 10);
  cockpit.scale(0.335, 0.065, 0.61);
  addStatic('black', cockpit, 0, 0.295, -0.22);
  const cockpitRing = new THREE.TorusGeometry(1, 0.042, 6, 40);
  cockpitRing.scale(0.34, 0.62, 0.6);
  addStatic('dark', cockpitRing, 0, 0.32, -0.22, Math.PI / 2);
  block('black', 0, 0.43, -0.57, 0.37, 0.22, 0.12, -0.08);
  const spraySkirt = new THREE.CylinderGeometry(0.22, 0.31, 0.16, 12);
  spraySkirt.scale(1, 1, 1.3);
  addStatic('dark', spraySkirt, 0, 0.38, -0.16);

  // Deck hatches and woven crossed rigging give the boat a real expedition silhouette.
  for (const z of [-1.2, 1.1]) {
    const hatch = new THREE.CylinderGeometry(z < 0 ? 0.18 : 0.20, z < 0 ? 0.18 : 0.20, 0.035, 20);
    hatch.scale(1, 1, 1.36);
    addStatic('dark', hatch, 0, 0.285, z);
    block('black', 0, 0.309, z, 0.065, 0.015, 0.16);
  }
  for (const [a, b, width] of [[0.73, 1.52, 0.24], [-0.91, -1.64, 0.23]]) {
    tube('black', [[-width, 0.27, a], [width * 0.9, 0.34, (a + b) / 2], [-width * 0.7, 0.3, b]], 0.012);
    tube('black', [[width, 0.27, a], [-width * 0.9, 0.34, (a + b) / 2], [width * 0.7, 0.3, b]], 0.012);
    for (const z of [a, b]) for (const x of [-width, width]) block('dark', x, 0.27, z, 0.045, 0.04, 0.07);
  }
  for (const side of [-1, 1]) {
    tube('cream', [[side * 0.1, 0.23, -1.84], [side * 0.34, 0.22, -1.1], [side * 0.42, 0.20, 0], [side * 0.31, 0.24, 1.33], [side * 0.08, 0.31, 2.04]], 0.008);
    block('cream', side * 0.355, 0.217, 0.68, 0.02, 0.045, 0.24, 0, side * -0.13);
    block('dark', side * 0.36, 0.23, -0.72, 0.05, 0.04, 0.11);
    // Fine voxel seam detail on the moulding and grab points.
    for (let i = 0; i < 5; i++) block('cream', side * (0.30 - i * 0.017), 0.26 + i * 0.009, 1.2 + i * 0.09, 0.035, 0.014, 0.03);
  }
  tube('black', [[-0.07, 0.3, 1.98], [0, 0.36, 2.1], [0.07, 0.3, 1.98]], 0.024);
  tube('black', [[-0.07, 0.24, -1.84], [0, 0.29, -1.97], [0.07, 0.24, -1.84]], 0.024);

  // Rolled dry bag behind the cockpit, with contrasting compression straps.
  const bag = new THREE.CylinderGeometry(0.13, 0.13, 0.39, 10);
  addStatic('olive', bag, 0, 0.44, -0.95, 0, 0, Math.PI / 2);
  for (const x of [-0.12, 0.12]) block('dark', x, 0.56, -0.95, 0.033, 0.018, 0.23);

  // Seated paddler: small articulated forms with clean, intentionally faceted details.
  block('dark', 0, 0.51, -0.19, 0.32, 0.23, 0.26);
  block('cream', 0, 0.79, -0.20, 0.35, 0.43, 0.24, -0.08);
  block('olive', 0, 0.8, -0.185, 0.37, 0.34, 0.28, -0.08);
  block('olive', -0.105, 0.98, -0.19, 0.11, 0.16, 0.22, -0.08);
  block('olive', 0.105, 0.98, -0.19, 0.11, 0.16, 0.22, -0.08);
  block('dark', 0, 0.82, -0.347, 0.04, 0.32, 0.025, -0.08);
  for (const y of [0.7, 0.85]) {
    block('dark', 0, y, -0.035, 0.37, 0.024, 0.025);
    block('silver', 0.08, y, -0.015, 0.035, 0.035, 0.017);
  }
  block('lime', 0, 0.86, -0.354, 0.21, 0.052, 0.014);
  block('dark', -0.11, 0.78, -0.354, 0.1, 0.12, 0.035);
  block('skin', 0, 1.075, -0.17, 0.12, 0.11, 0.12);
  const head = new THREE.SphereGeometry(0.14, 10, 8);
  head.scale(0.87, 1.16, 0.94);
  addStatic('skin', head, 0, 1.22, -0.15);
  const helmet = new THREE.SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.65);
  helmet.scale(1, 0.88, 1.03);
  addStatic('cream', helmet, 0, 1.245, -0.16);
  block('cream', 0, 1.245, -0.01, 0.235, 0.035, 0.08);
  for (const x of [-0.065, 0.065]) block('dark', x, 1.376, -0.16, 0.027, 0.014, 0.075);
  tube('dark', [[-0.125, 1.24, -0.16], [-0.10, 1.12, -0.08], [0, 1.09, -0.06], [0.10, 1.12, -0.08], [0.125, 1.24, -0.16]], 0.012);

  // Merge every stationary part by material: the detailed boat remains inexpensive.
  for (const [key, geometries] of staticGeometry) {
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, materials[key]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    ownedGeometries.push(merged);
  }

  const paddle = new THREE.Group();
  paddle.name = 'Carbon paddle';
  paddle.position.set(0, 0.85, 0.2);
  group.add(paddle);
  function part(parent, geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    parent.add(mesh);
    ownedGeometries.push(geometry);
    return mesh;
  }
  part(paddle, new THREE.CylinderGeometry(0.019, 0.019, 2.15, 8), materials.black, 0, 0, 0, 0, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    const blade = new THREE.Shape();
    blade.moveTo(0, -0.055);
    blade.lineTo(0.2, -0.13);
    blade.quadraticCurveTo(0.47, -0.16, 0.55, -0.08);
    blade.quadraticCurveTo(0.61, 0.04, 0.49, 0.1);
    blade.lineTo(0.18, 0.11);
    blade.lineTo(0, 0.045);
    const geometry = new THREE.ExtrudeGeometry(blade, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelSegments: 1, steps: 1, curveSegments: 5 });
    const mesh = part(paddle, geometry, materials.orange, side * 0.99, 0, -0.018, 0, 0, side < 0 ? Math.PI : 0);
    mesh.rotation.x = side * 0.25;
    part(paddle, new THREE.BoxGeometry(0.18, 0.013, 0.035), materials.cream, side * 1.34, 0, 0.027);
    part(paddle, new THREE.CylinderGeometry(0.025, 0.025, 0.12, 8), materials.dark, side * 0.45, 0, 0, 0, 0, Math.PI / 2);
  }

  // Two upper-arm + forearm chains keep hands attached to the moving paddle.
  const arms = [];
  const armGeometry = new THREE.BoxGeometry(1, 1, 1);
  ownedGeometries.push(armGeometry);
  const axis = new THREE.Vector3(0, 1, 0);
  for (const side of [-1, 1]) {
    const upper = new THREE.Mesh(armGeometry, materials.cream);
    const fore = new THREE.Mesh(armGeometry, materials.cream);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.10), materials.skin);
    ownedGeometries.push(hand.geometry);
    upper.castShadow = fore.castShadow = hand.castShadow = true;
    group.add(upper, fore, hand);
    arms.push({ side, upper, fore, hand });
  }
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), grip = new THREE.Vector3(), direction = new THREE.Vector3();
  function segment(mesh, from, to, width) {
    direction.copy(to).sub(from);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.scale.set(width, direction.length(), width * 0.86);
    mesh.quaternion.setFromUnitVectors(axis, direction.normalize());
  }

  let stroke = 0;
  let lastTime = 0;
  function update(time, steer = 0, speed = 0, boost = false) {
    const dt = Math.min(0.06, Math.max(0, time - lastTime));
    lastTime = time;
    stroke += dt * (speed > 0.5 ? 2.2 + Math.min(speed, 30) * 0.075 + (boost ? 1.2 : 0) : 0.7);
    const motion = speed > 0.5 ? 1 : 0.16;
    paddle.rotation.z = Math.sin(stroke) * 0.38 * motion + steer * 0.13;
    paddle.rotation.y = Math.cos(stroke) * 0.3 * motion;
    paddle.position.y = 0.8 + Math.cos(stroke * 2) * 0.045 * motion;
    paddle.position.z = 0.18 + Math.cos(stroke) * 0.2 * motion;
    paddle.updateMatrix();
    for (const arm of arms) {
      shoulder.set(arm.side * 0.2, 0.96, -0.17);
      grip.set(arm.side * 0.46, 0, 0).applyMatrix4(paddle.matrix);
      elbow.copy(shoulder).lerp(grip, 0.46);
      elbow.x += arm.side * 0.065;
      elbow.y -= 0.13;
      elbow.z -= 0.03;
      segment(arm.upper, shoulder, elbow, 0.13);
      segment(arm.fore, elbow, grip, 0.105);
      arm.hand.position.copy(grip);
      arm.hand.rotation.copy(paddle.rotation);
    }
  }
  update(0, 0, 0, false);

  return {
    group,
    update,
    dispose() {
      for (const geometry of new Set(ownedGeometries)) geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
      hullMaterial.dispose();
      group.removeFromParent();
    },
  };
}
