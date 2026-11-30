// [Diubah oleh Codex - 2026-11-29] Puli dan idler baja berputar, penanda sabuk bergerak, permukaan melendut
import * as THREE from "three";
import { conveyorLayout, conveyorLoopLength, conveyorPoint, conveyorSag } from "../geometry/conveyor.js";
import type { ConveyorMotion } from "../physics/physics.js";
import type { ShapeObject } from "../scene-types.js";

export function createConveyorView(obj: ShapeObject, belt: THREE.Mesh) {
  const layout = conveyorLayout(obj.dimensions, obj.params);
  const { halfSpan, radius, width, height, thickness, idlers } = layout;
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: "#9eaaa6", metalness: 0.6, roughness: 0.38 });
  const axle = new THREE.MeshStandardMaterial({ color: "#455653", metalness: 0.65, roughness: 0.33 });
  const witness = new THREE.MeshStandardMaterial({ color: "#c1a975", metalness: 0.3, roughness: 0.43 });
  const lip = Math.min(width * 0.032, radius * 0.28);
  const drumGeometry = new THREE.CylinderGeometry(radius, radius, width + 2 * lip, 32);
  const axleGeometry = new THREE.CylinderGeometry(radius * 0.31, radius * 0.31, width + 4 * lip, 16);
  const witnessGeometry = new THREE.BoxGeometry(radius * 0.18, lip * 0.32, radius * 0.47);
  const rollers = Array.from({ length: idlers + 2 }, (_, i) => {
    const roller = new THREE.Group();
    roller.position.set(-halfSpan + 2 * halfSpan * i / (idlers + 1), 0, height / 2);
    const drum = new THREE.Mesh(drumGeometry, metal);
    drum.castShadow = true;
    drum.receiveShadow = true;
    roller.add(drum, new THREE.Mesh(axleGeometry, axle));
    for (const sign of [-1, 1]) {
      const tick = new THREE.Mesh(witnessGeometry, witness);
      tick.position.set(0, sign * (width / 2 + lip * 1.1), radius * 0.57);
      roller.add(tick);
    }
    group.add(roller);
    return roller;
  });

  const outer = radius + thickness;
  const loop = conveyorLoopLength(layout, outer);
  const markCount = Math.min(128, Math.max(6, Math.round(loop / 13)));
  const mark = new THREE.InstancedMesh(
    new THREE.BoxGeometry(Math.min(1.5, loop / markCount * 0.13), width * 0.85, Math.min(0.36, thickness * 0.18)),
    new THREE.MeshStandardMaterial({ color: "#737b74", roughness: 0.86 }),
    markCount,
  );
  mark.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mark.frustumCulled = false;
  group.add(mark);
  const dummy = new THREE.Object3D();

  const positions = belt.geometry.getAttribute("position");
  const normals = belt.geometry.getAttribute("normal");
  const unloadedSag = conveyorSag(layout, 0);
  const angleSlope = Math.PI * (idlers + 1) / (2 * halfSpan);
  const upper: { i: number; z: number; wave: number; slope: number }[] = [];
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) * layout.length;
    const z = positions.getZ(i);
    if (Math.abs(x) >= halfSpan || z < 0.7) continue;
    const angle = angleSlope * (x + halfSpan);
    upper.push({ i, z, wave: Math.sin(angle) ** 2, slope: Math.sin(2 * angle) * angleSlope });
  }
  let lastSag = unloadedSag;
  let lastDistance = NaN;
  let lastAngle = NaN;

  function animate(motion?: Readonly<ConveyorMotion>) {
    const sag = motion?.sagMm ?? unloadedSag;
    // Sub-mm quantisation avoids uploading vertices for normal impulse jitter.
    const deflection = Math.round((sag - unloadedSag) * 20) / 20 + unloadedSag;
    const distance = (motion?.distanceMm ?? 0) / Math.max(0.001, Math.abs(group.scale.x));
    const angle = motion?.rollerAngleRad ?? 0;
    if (angle !== lastAngle) {
      for (const roller of rollers) roller.rotation.y = angle % (2 * Math.PI);
      lastAngle = angle;
    }
    if (distance !== lastDistance || deflection !== lastSag) {
      for (let i = 0; i < markCount; i++) {
        const { x, z, nx, nz } = conveyorPoint(layout, outer, loop * i / markCount + distance, deflection);
        dummy.position.set(x + nx * 0.12, 0, z + nz * 0.12);
        dummy.rotation.y = Math.atan2(nx, nz);
        dummy.updateMatrix();
        mark.setMatrixAt(i, dummy.matrix);
      }
      mark.instanceMatrix.needsUpdate = true;
      lastDistance = distance;
    }
    if (deflection !== lastSag) {
      for (const { i, z, wave, slope } of upper) {
        positions.setZ(i, z - (deflection - unloadedSag) * wave / height);
        const nz = normals.getZ(i);
        if (Math.abs(nz) > 0.5) {
          const dx = Math.sign(nz) * slope * deflection * layout.length / height;
          const norm = Math.hypot(dx, 1);
          normals.setXYZ(i, dx / norm, 0, Math.sign(nz) / norm);
        }
      }
      positions.needsUpdate = true;
      normals.needsUpdate = true;
      lastSag = deflection;
    }
  }

  animate();
  return { group, animate };
}
