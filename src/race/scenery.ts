import * as THREE from 'three';
import { ENTRANTS } from './race';
import { INK, box, facet, part, picture, random, tube } from './shapes';
import { HALF_WIDTH, STEP, TRACK, WALL, place, sample } from './track';

/** The land stops here (in z) and the sea begins. */
const SHORE = TRACK[0].z + 25;
/** Open ground around the grandstand and the start, kept clear of trees and houses. */
const nearStart = (x: number, z: number) => Math.abs(x - TRACK[0].x) < 66 && z > TRACK[0].z - 52;
/** Where the sun sits. The sky's rays spread out from it. */
const SUN = new THREE.Vector3(0.62, 0.2, 0.78).normalize();

const flat = new THREE.MeshLambertMaterial({ vertexColors: true });

/** Builds everything that doesn't move. */
export function buildScenery(scene: THREE.Scene) {
  scene.fog = new THREE.Fog(INK.haze, 220, 1150);
  sky(scene);
  land(scene);
  road(scene);
  barriers(scene);
  startLine(scene);
  grandstand(scene);
  const taken = village(scene);
  trees(scene, taken);
  boats(scene);
}

/** Flat poster sky with rays fanning out from the sun. */
function sky(scene: THREE.Scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      sun: { value: SUN }, high: { value: new THREE.Color(INK.sky) }, low: { value: new THREE.Color(INK.haze) }, disc: { value: new THREE.Color(INK.sun) },
    },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 sun, high, low, disc;
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), sun));
        vec3 up = cross(sun, side);
        float angle = atan(dot(d, up), dot(d, side));
        float away = acos(clamp(dot(d, sun), -1.0, 1.0));
        float wave = cos(angle * 18.0);
        float ray = smoothstep(-0.5, 0.5, wave / max(fwidth(wave), 0.0001));
        vec3 c = mix(low, high, smoothstep(0.0, 0.42, d.y));
        c = mix(c, mix(c, disc, 0.34), ray * smoothstep(2.6, 0.2, away));
        c = mix(disc, c, smoothstep(0.0, 1.0, (away - 0.085) / max(fwidth(away), 0.0001)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), material);
  dome.renderOrder = -1;
  // Stays centred on the viewer, so the horizon never gets closer.
  dome.onBeforeRender = (_r, _s, camera) => { dome.position.copy(camera.position); dome.updateMatrixWorld(); dome.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, dome.matrixWorld); };
  dome.frustumCulled = false;
  scene.add(dome);
}

function land(scene: THREE.Scene) {
  // Cut into a grid. As two giant triangles, rounding errors draw a black line where they meet.
  const slab = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z, Math.ceil(x / 40), 1, Math.ceil(z / 40));
  const parts = [
    part(slab(2600, 1, 1300), INK.field, { at: [0, -0.56, SHORE - 656] }),
    part(slab(2600, 1, 7), INK.sand, { at: [0, -0.7, SHORE - 3], turn: [0.09, 0, 0] }),
    part(slab(2600, 3, 3), INK.sand, { at: [0, -2.4, SHORE] }),
    part(slab(3600, 0.1, 1600), INK.sea, { at: [0, -2.6, SHORE + 790] }),
  ];
  // Glints on the water, longer the further out they are.
  const rnd = random(5);
  for (let i = 0; i < 340; i++) {
    const out = 6 + rnd() ** 2 * 420;
    parts.push(part(box(3 + out * 0.1 * rnd(), 0.02, 0.25 + out * 0.006), INK.glint, { at: [(rnd() - 0.5) * 1500, -2.52, SHORE + out] }));
  }
  // Hills inland, and a headland at each end of the bay.
  const hill = (x: number, z: number, r: number, h: number, color: number) =>
    parts.push(part(new THREE.IcosahedronGeometry(1, 2), color, { at: [x, -4, z], size: [r, h, r * 0.7], turn: [0, x, 0] }));
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * (1.02 + (i / 15) * 0.96);
    const far = 640 + (i % 3) * 80;
    hill(Math.cos(a) * far, Math.sin(a) * far * 0.9, 140 + rnd() * 100, 60 + rnd() * 90, i % 2 ? 0x6f8f55 : 0x557f5c);
  }
  hill(620, SHORE + 40, 170, 62, 0x557f5c);
  hill(780, SHORE + 150, 190, 100, 0x4a7a66);
  hill(-650, SHORE + 60, 180, 70, 0x557f5c);
  const mesh = new THREE.Mesh(facet(parts), flat);
  mesh.receiveShadow = true;
  scene.add(mesh);
}

/** A strip that follows the road between two distances from its middle. */
function ribbon(from: (i: number) => number, to: (i: number) => number, y: number) {
  const n = TRACK.length;
  const points: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i <= n; i++) {
    for (const side of [from(i % n), to(i % n)]) {
      const p = place(i * STEP, side);
      points.push(p.x, y, p.z);
    }
    if (i < n) faces.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

function road(scene: THREE.Scene) {
  const lay = (from: number | ((i: number) => number), to: number | ((i: number) => number), y: number, color: number) => {
    const f = (v: typeof from) => (typeof v === 'number' ? () => v : v);
    // Highest at the front of the depth test, so the layers never flicker into each other.
    const material = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -y * 60, polygonOffsetUnits: -y * 60 });
    const mesh = new THREE.Mesh(ribbon(f(from), f(to), y), material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  lay(-WALL - 1, WALL + 1, 0.0, INK.grass);
  lay(-HALF_WIDTH, HALF_WIDTH, 0.02, INK.road);
  // Rubber worn into the tarmac: it shows the quick way round.
  lay((i) => TRACK[i].line - 1.25, (i) => TRACK[i].line + 1.25, 0.03, INK.rubber);
  lay(-HALF_WIDTH + 0.15, -HALF_WIDTH + 0.4, 0.04, INK.line);
  lay(HALF_WIDTH - 0.4, HALF_WIDTH - 0.15, 0.04, INK.line);

  // Repairs in the tarmac and tufts in the grass. Without things rushing past, speed doesn't feel like speed.
  const rnd = random(8);
  const patches = Array.from({ length: 300 }, (_, i): Spot => ({
    along: (i + rnd()) * (TRACK.length * STEP / 300), side: (rnd() - 0.5) * 14, y: 0.026, stretch: 0.6 + rnd() * 1.6, color: rnd() < 0.5 ? 0x756c80 : 0x645b70,
  }));
  lineUp(scene, part(box(2.4, 0.02, 1.5), 0xffffff), patches, false);
  const tufts = Array.from({ length: 1500 }, (): Spot => ({
    along: rnd() * TRACK.length * STEP, side: (rnd() < 0.5 ? -1 : 1) * (HALF_WIDTH + 1.6 + rnd() * 3.4), y: 0.12, turn: rnd() * 6, color: rnd() < 0.5 ? 0x93a03a : 0xc6bd55,
  }));
  lineUp(scene, facet([
    part(tube(0, 0.14, 0.5, 4), 0xffffff, { at: [0, 0.1, 0] }),
    part(tube(0, 0.1, 0.38, 4), 0xffffff, { at: [0.2, 0.05, 0.1], turn: [0.3, 0, -0.4] }),
    part(tube(0, 0.1, 0.34, 4), 0xffffff, { at: [-0.18, 0.05, -0.05], turn: [-0.2, 0, 0.45] }),
  ]), tufts, false);
}

type Spot = { along: number; side: number; y: number; stretch?: number; color?: number; turn?: number };

/** Stands copies of one shape beside the road. */
function lineUp(scene: THREE.Scene, shape: THREE.BufferGeometry, spots: Spot[], shadow = true) {
  shape.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(shape, flat, spots.length);
  const o = new THREE.Object3D();
  spots.forEach((s, i) => {
    const p = place(s.along, s.side);
    o.position.set(p.x, s.y, p.z);
    o.rotation.y = -p.heading + (s.turn ?? 0);
    o.scale.set(s.stretch ?? 1, 1, 1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (s.color !== undefined) mesh.setColorAt(i, new THREE.Color(s.color));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

/** Whitewashed walls all the way round, hay bales outside the corners, and striped kerbs inside them. */
function barriers(scene: THREE.Scene) {
  const walls: Spot[] = [];
  const bales: Spot[] = [];
  const upper: Spot[] = [];
  const kerbs: Spot[] = [];
  TRACK.forEach((s, i) => {
    const along = (i + 0.5) * STEP;
    for (const side of [-1, 1]) {
      // Pieces outside a bend have further to reach than pieces inside it.
      const stretch = (offset: number) => 1 - s.bend * side * offset;
      const outside = Math.sign(s.bend) !== side && [-6, 0, 6].some((d) => Math.abs(sample(i + d).bend) > 0.0075);
      if (outside) {
        const wobble = ((i * 37) % 11) / 11 - 0.5;
        bales.push({ along, side: side * (WALL + 0.45), y: 0.42, stretch: stretch(WALL), turn: wobble * 0.12 });
        if (i % 2) upper.push({ along: along + 1, side: side * (WALL + 0.55), y: 1.2, stretch: stretch(WALL), turn: wobble * 0.2 });
      } else {
        walls.push({ along, side: side * (WALL + 0.35), y: 0.4, stretch: stretch(WALL) });
      }
      if (Math.sign(s.bend) === side ? Math.abs(s.bend) > 0.0065 : Math.abs(s.bend) > 0.012) {
        kerbs.push({ along, side: side * (HALF_WIDTH + 0.35), y: 0.03, stretch: stretch(HALF_WIDTH), color: i % 2 ? INK.red : 0xffffff });
      }
    }
  });
  lineUp(scene, part(box(STEP * 1.02, 0.95, 0.5), INK.wall), walls);
  const bale = facet([
    part(box(STEP * 0.95, 0.84, 1), INK.hay),
    part(box(0.07, 0.86, 1.02), 0xa8702a, { at: [-0.45, 0, 0] }),
    part(box(0.07, 0.86, 1.02), 0xa8702a, { at: [0.45, 0, 0] }),
  ]);
  lineUp(scene, bale, bales);
  lineUp(scene, bale, upper);
  lineUp(scene, part(box(STEP, 0.14, 0.95), 0xffffff), kerbs, false);
}

function startLine(scene: THREE.Scene) {
  const parts: THREE.BufferGeometry[] = [];
  const { x, z } = place(0, 0);
  for (let i = 0; i < HALF_WIDTH * 4; i++) {
    for (let j = 0; j < 3; j++) parts.push(part(box(0.5, 0.02, 0.5), (i + j) % 2 ? 0x1f1b22 : 0xffffff, { at: [x + j * 0.5, 0.045, z - HALF_WIDTH + 0.25 + i * 0.5] }));
  }
  const reach = WALL - 1.5;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) parts.push(part(tube(0.2, 0.2, 1.1, 12), i % 2 ? 0xffffff : INK.red, { at: [x + 4, 0.55 + i * 1.1, z + side * reach] }));
    parts.push(part(new THREE.SphereGeometry(0.34, 12, 8), INK.sky, { at: [x + 4, 6.85, z + side * reach] }));
  }
  const posts = new THREE.Mesh(facet(parts), flat);
  posts.castShadow = posts.receiveShadow = true;

  const map = picture(2048, 208, (g) => {
    g.fillStyle = '#10343c';
    g.fillRect(0, 0, 2048, 208);
    g.fillStyle = '#fff6df';
    g.font = "150px Shrikhand, serif";
    g.textAlign = 'center';
    g.fillText('Hay Bale Grand Prix', 1024, 152);
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 4; j++) if ((i + j) % 2) { g.fillRect(i * 52, j * 52, 52, 52); g.fillRect(2048 - (i + 1) * 52, j * 52, 52, 52); }
    }
  });
  const banner = new THREE.Group();
  for (const turn of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, 2.5), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 }));
    face.rotation.y = (turn * Math.PI) / 2;
    face.position.x = turn * 0.03;
    face.castShadow = true;
    banner.add(face);
  }
  banner.position.set(x + 4, 5.4, z);
  scene.add(posts, banner);

  // Flags in the cars' colours, along the sea wall.
  const poles: Spot[] = [];
  const flags: Spot[] = [];
  for (let i = 0; i < 16; i++) {
    const along = -88 + i * 11;
    // Leave a gap at the start line, where the menu's title goes.
    if (along > -40 && along < 8) continue;
    poles.push({ along, side: WALL + 1.6, y: 2.6 });
    flags.push({ along: along + 0.95, side: WALL + 1.6, y: 4.6, color: ENTRANTS[i % ENTRANTS.length].color, turn: 0.3 });
  }
  lineUp(scene, part(tube(0.06, 0.08, 5.4, 6), 0xffffff), poles);
  lineUp(scene, part(box(1.9, 1.15, 0.05), 0xffffff), flags);
}

function grandstand(scene: THREE.Scene) {
  const rnd = random(11);
  const crowd = [0xd8232a, 0x2f6fd0, 0xfff6df, 0xf6c945, 0x0f5c3f, 0xf07a1c, 0x10343c, 0xe58fa0];
  const parts: THREE.BufferGeometry[] = [];
  const z = TRACK[0].z - WALL - 4;
  for (const start of [-62, -22, 18]) {
    const left = TRACK[0].x + start;
    for (let row = 0; row < 6; row++) {
      parts.push(part(box(34, 0.7 * (row + 1), 1.3), row % 2 ? 0xf3dfb8 : INK.wall, { at: [left + 17, 0.35 * (row + 1), z - row * 1.3] }));
      for (let seat = 0; seat < 38; seat++) {
        if (rnd() < 0.18) continue;
        const at = [left + 0.8 + seat * 0.88 + rnd() * 0.25, 0.7 * (row + 1), z - row * 1.3 + rnd() * 0.2];
        parts.push(part(box(0.46, 0.7, 0.36), crowd[Math.floor(rnd() * crowd.length)], { at: [at[0], at[1] + 0.35, at[2]] }));
        parts.push(part(new THREE.IcosahedronGeometry(0.19, 0), rnd() < 0.4 ? INK.wall : [0xe0a883, 0x9c6644, 0x5f3b2a][Math.floor(rnd() * 3)], { at: [at[0], at[1] + 0.88, at[2]] }));
      }
    }
    // A striped awning.
    for (let i = 0; i < 17; i++) parts.push(part(box(2, 0.12, 9.4), i % 2 ? 0xffffff : INK.red, { at: [left + 1 + i * 2, 7.4, z - 3.4], turn: [0.12, 0, 0] }));
    for (const px of [0.5, 17, 33.5]) parts.push(part(tube(0.11, 0.11, 7.6, 6), 0xffffff, { at: [left + px, 3.8, z - 7.4] }), part(tube(0.11, 0.11, 7, 6), 0xffffff, { at: [left + px, 3.5, z + 0.7] }));
  }
  const mesh = new THREE.Mesh(facet(parts), flat);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

/** Metres from a point to the middle of the nearest bit of road. */
const clearance = (x: number, z: number) => Math.sqrt(Math.min(...TRACK.map((s) => (s.x - x) ** 2 + (s.z - z) ** 2)));

function village(scene: THREE.Scene) {
  const rnd = random(3);
  const parts: THREE.BufferGeometry[] = [];
  const spots: Array<[number, number]> = [];
  const colors = [0xfdf3e0, 0xfdf3e0, 0xf2b59a, 0xf6d08a, 0xe98f6f, 0xcfe3dc];
  const streets: Array<[number, number, number]> = [[218, 88, 8], [-34, -105, 9], [-255, 41, 8], [385, 17, 7], [-410, 68, 7], [175, -205, 8], [-215, -235, 7], [0, -280, 8], [60, -20, 7], [-120, 30, 6]];
  for (const [cx, cz, count] of streets) {
    for (let i = 0, tries = 0; i < count && tries < 200; tries++) {
      const x = cx + (rnd() - 0.5) * 54;
      const z = cz + (rnd() - 0.5) * 54;
      if (z > SHORE - 14 || clearance(x, z) < WALL + 9 || spots.some(([a, b]) => Math.hypot(a - x, b - z) < 11)) continue;
      if (nearStart(x, z)) continue;
      i++;
      spots.push([x, z]);
      const [w, h, d] = [6 + rnd() * 3, 4.5 + rnd() * 5, 6 + rnd() * 2];
      const turn = [0, Math.round(rnd() * 4) * (Math.PI / 2) + 0.15, 0];
      const cos = Math.cos(turn[1]);
      const sin = Math.sin(turn[1]);
      parts.push(part(box(w, h, d), colors[Math.floor(rnd() * colors.length)], { at: [x, h / 2, z], turn }));
      parts.push(part(tube(0, 0.74, 2.2, 4).rotateY(Math.PI / 4), 0xc9502f, { at: [x, h + 1.1, z], turn, size: [w * 1.06, 1, d * 1.06] }));
      // Shuttered windows on all four sides.
      for (const [fx, fz, half, across] of [[0, 1, d / 2, w], [0, -1, d / 2, w], [1, 0, w / 2, d], [-1, 0, w / 2, d]]) {
        for (let floor = 0; floor < Math.floor(h / 3); floor++) {
          for (const u of [-0.25, 0.25]) {
            const lx = fx * (half + 0.02) + (fx ? 0 : u * across);
            const lz = fz * (half + 0.02) + (fz ? 0 : u * across);
            parts.push(part(box(fx ? 0.1 : 1.3, 1.5, fz ? 0.1 : 1.3), 0x2f7f86, { at: [x + lx * cos + lz * sin, 1.9 + floor * 2.8, z - lx * sin + lz * cos], turn }));
          }
        }
      }
    }
  }
  const mesh = new THREE.Mesh(facet(parts), flat);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return spots;
}

/** Umbrella pines, the tree you see all along the Mediterranean. */
function trees(scene: THREE.Scene, taken: Array<[number, number]>) {
  const pine = facet([
    part(tube(0.16, 0.3, 6, 6), INK.bark, { at: [0, 3, 0] }),
    part(new THREE.IcosahedronGeometry(1, 1), INK.pine, { at: [0, 6.6, 0], size: [3.4, 1.25, 3.2] }),
    part(new THREE.IcosahedronGeometry(1, 1), INK.pineLight, { at: [0.5, 7.4, 0.3], size: [2.3, 0.95, 2.2] }),
  ]);
  const rnd = random(21);
  const spots: Array<[number, number]> = [];
  for (let tries = 0; spots.length < 330 && tries < 5000; tries++) {
    const x = (rnd() - 0.5) * 1000;
    const z = -360 + rnd() * (SHORE + 348);
    const clear = clearance(x, z);
    if (clear < WALL + 6 || (clear > 70 && rnd() < 0.65)) continue;
    if (nearStart(x, z)) continue;
    if (taken.some(([a, b]) => Math.hypot(a - x, b - z) < 9) || spots.some(([a, b]) => Math.hypot(a - x, b - z) < 5)) continue;
    spots.push([x, z]);
  }
  const mesh = new THREE.InstancedMesh(pine, flat, spots.length);
  const o = new THREE.Object3D();
  spots.forEach(([x, z], i) => {
    const s = 0.8 + rnd() * 0.75;
    o.position.set(x, -0.1, z);
    o.rotation.y = rnd() * 6;
    o.scale.set(s, s * (0.85 + rnd() * 0.4), s);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

function boats(scene: THREE.Scene) {
  const sail = (h: number, w: number, lean: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, h, 0, w, 0, lean, w, 0, lean, 0, h, 0, 0, 0, 0], 3));
    g.computeVertexNormals();
    return g;
  };
  const parts: THREE.BufferGeometry[] = [];
  const places = [[-60, 60, 1.1], [-150, 95, 1.3], [40, 120, 1.4], [120, 70, 1], [210, 130, 1.5], [-10, 190, 1.7], [-260, 160, 1.6], [90, 250, 2]];
  places.forEach(([x, out, s], i) => {
    const at = [x, -2.4, SHORE + out];
    const hull = tube(1.2, 0.7, 1.2, 8);
    parts.push(
      part(hull, i % 3 ? 0xffffff : INK.red, { at: [at[0], at[1] + 0.5, at[2]], size: [3.2 * s, s, s] }),
      part(sail(9 * s, -4.6 * s, 0.8), i % 2 ? 0xffffff : 0xfff0cf, { at: [at[0] + 0.3, at[1] + 1.8 * s, at[2]] }),
      part(sail(7.4 * s, 3.2 * s, 0.6), i % 2 ? INK.red : 0xffffff, { at: [at[0] + 0.7, at[1] + 1.8 * s, at[2]] }),
    );
  });
  // The sails have no texture coordinates to drop, and neither does anything else by this point.
  scene.add(new THREE.Mesh(facet(parts), flat));
}
