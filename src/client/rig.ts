import * as THREE from 'three';

const V = () => new THREE.Vector3();
const [toEnd, out, x, y, z, by, bz] = Array.from({ length: 7 }, V);
const posed = new THREE.Matrix4();
const modelled = new THREE.Matrix4();

/** The rotation that takes one pair of directions to another: first axis exactly, second as near as possible. */
function align(target: THREE.Quaternion, from1: THREE.Vector3, from2: THREE.Vector3, to1: THREE.Vector3, to2: THREE.Vector3) {
  bz.crossVectors(from1, from2).normalize();
  by.crossVectors(bz, from1);
  modelled.makeBasis(from1, by, bz);
  z.crossVectors(to1, to2);
  // Parallel directions leave the roll undefined, so pick any perpendicular.
  if (z.lengthSq() < 1e-8) z.set(to1.y, -to1.x, 0.001);
  z.normalize();
  y.crossVectors(z, to1);
  posed.makeBasis(to1, y, z);
  return target.setFromRotationMatrix(posed.multiply(modelled.transpose()));
}

export interface Bent {
  mid: THREE.Vector3;
  end: THREE.Vector3;
  /** Rotations for the two bones, given the direction they point and the joint's outside in the modelled pose. */
  upper: (dx: number, dy: number, dz: number, px: number, py: number, pz: number) => THREE.Quaternion;
  lower: (dx: number, dy: number, dz: number, px: number, py: number, pz: number) => THREE.Quaternion;
}

const from1 = V();
const from2 = V();
const mid = V();
const end = V();
const start = V();
const seg = V();
const upperQ = new THREE.Quaternion();
const lowerQ = new THREE.Quaternion();
const bent: Bent = {
  mid, end,
  upper: (dx, dy, dz, px, py, pz) => align(upperQ, from1.set(dx, dy, dz), from2.set(px, py, pz), seg.copy(mid).sub(start).normalize(), out),
  lower: (dx, dy, dz, px, py, pz) => align(lowerQ, from1.set(dx, dy, dz), from2.set(px, py, pz), seg.copy(end).sub(mid).normalize(), out),
};

/**
 * Bends a two-part limb so its end reaches `goal`, with the elbow or knee pointing towards `pole`.
 * Out of reach, it stretches as far as it can. The result is reused, so read it before the next call.
 */
export function bendLimb(from: THREE.Vector3, goal: THREE.Vector3, a: number, b: number, pole: THREE.Vector3): Bent {
  start.copy(from);
  toEnd.copy(goal).sub(from);
  const d = Math.max(Math.abs(a - b) + 0.02, Math.min(toEnd.length(), (a + b) * 0.995));
  toEnd.normalize();
  out.copy(pole).addScaledVector(toEnd, -pole.dot(toEnd));
  if (out.lengthSq() < 1e-6) out.set(toEnd.y, -toEnd.x, 0.01);
  out.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const bow = Math.sqrt(Math.max(0, a * a - along * along));
  mid.copy(from).addScaledVector(toEnd, along).addScaledVector(out, bow);
  end.copy(from).addScaledVector(toEnd, d);
  return bent;
}

/** Orients a hand: `fingers` is where the knuckles point, `thumb` the direction of the thumb side, which wins. */
export function frame(target: THREE.Quaternion, side: 1 | -1, fingers: THREE.Vector3, thumb: THREE.Vector3) {
  y.copy(thumb).normalize();
  x.copy(fingers).addScaledVector(y, -fingers.dot(y));
  if (x.lengthSq() < 0.01) x.set(y.z * 0.3, y.z, -y.y).addScaledVector(y, -(y.z * 0.3 * y.x + y.z * y.y - y.y * y.z));
  x.normalize().multiplyScalar(side);
  z.crossVectors(x, y);
  return target.setFromRotationMatrix(posed.makeBasis(x, y, z));
}
