import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { ARM, DECK, FADER, PLATTER, RECORD, SECONDS_PER_TURN } from "@/lib/deck/geometry";
import { printTexture, promptTexture, slipmatTexture } from "./textures";

// Heights above the top of the deck.
const PLATTER_TOP = 1.9;
export const RECORD_TOP = 2.2;
const ARM_PIVOT = 4.4;

const metal = (color: string, roughness: number) =>
  new THREE.MeshStandardMaterial({ color, metalness: 1, roughness });
const plastic = (color: string, roughness: number) =>
  new THREE.MeshStandardMaterial({ color, metalness: 0, roughness });

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0,
) {
  const result = new THREE.Mesh(geometry, material);
  result.position.set(x, y, z);
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

const cylinder = (top: number, bottom: number, height: number) =>
  new THREE.CylinderGeometry(top, bottom, height, 96);

/** A flat ring whose texture runs outward and whose grooves run around, which bends light like vinyl. */
function grooveGeometry(inner: number, outer: number) {
  const segments = 192;
  const positions: number[] = [];
  const normals: number[] = [];
  const tangents: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * 2 * Math.PI;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    for (const [v, radius] of [inner, outer].entries()) {
      positions.push(radius * cos, 0, radius * sin);
      normals.push(0, 1, 0);
      tangents.push(-sin, 0, cos, 1);
      uvs.push(i / segments, v);
    }
    if (i < segments) {
      const a = i * 2;
      indices.push(a + 1, a, a + 3, a, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("tangent", new THREE.Float32BufferAttribute(tangents, 4));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function buildPlinth() {
  const group = new THREE.Group();
  const { width, depth } = DECK;

  const outline = new THREE.Shape();
  const [w, d, r, bevel] = [width / 2 - 0.35, depth / 2 - 0.35, 1.3, 0.35];
  outline.moveTo(-w + r, -d);
  outline.lineTo(w - r, -d).absarc(w - r, -d + r, r, -Math.PI / 2, 0, false);
  outline.lineTo(w, d - r).absarc(w - r, d - r, r, 0, Math.PI / 2, false);
  outline.lineTo(-w + r, d).absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false);
  outline.lineTo(-w, -d + r).absarc(-w + r, -d + r, r, Math.PI, 1.5 * Math.PI, false);
  const top = new THREE.ExtrudeGeometry(outline, {
    depth: 2.4,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 16,
  });
  top.rotateX(-Math.PI / 2);
  top.translate(0, -2.4 - bevel, 0);
  group.add(mesh(top, metal("#8b9195", 0.45)));
  group.add(
    mesh(new RoundedBoxGeometry(width - 0.6, 3, depth - 0.6, 4, 1.2), plastic("#1a1c1d", 0.8), 0, -4, 0),
  );

  const print = mesh(
    new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: printTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.7,
    }),
    0,
    0.012,
    0,
  );
  print.castShadow = false;
  group.add(print);
  return group;
}

function buildPlatter() {
  const group = new THREE.Group();
  const { radius } = PLATTER;
  const slope = { top: 15.75, bottom: 16.75, low: 0.55, high: 1.75 };
  const profile = [
    [0, 0.2],
    [radius - 0.1, 0.2],
    [radius, 0.3],
    [radius, 0.45],
    [slope.bottom, slope.low],
    [slope.top, slope.high],
    [slope.top - 0.15, PLATTER_TOP],
    [0, PLATTER_TOP],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  // Repeating each corner keeps the edges crisp.
  const lathe = new THREE.LatheGeometry(profile, 192).toNonIndexed();
  lathe.computeVertexNormals();
  group.add(mesh(lathe, metal("#8d9396", 0.32)));

  // Strobe dots. At 60 frames a second the row with this many dots seems to
  // stand still at normal speed; the others do so slightly faster or slower.
  const locked = 60 * SECONDS_PER_TURN;
  const rows = [1 / 1.06, 1 / 1.033, 1, 1 / 0.967].map((ratio) => Math.round(locked * ratio));
  const dots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.105, 10, 6),
    metal("#f4f6f6", 0.18),
    rows.reduce((sum, count) => sum + count),
  );
  const matrix = new THREE.Matrix4();
  let index = 0;
  rows.forEach((count, row) => {
    const t = (row + 0.5) / rows.length;
    const r = THREE.MathUtils.lerp(slope.bottom, slope.top, t);
    const y = THREE.MathUtils.lerp(slope.low, slope.high, t);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * 2 * Math.PI;
      dots.setMatrixAt(index++, matrix.makeTranslation(r * Math.cos(angle), y, r * Math.sin(angle)));
    }
  });
  group.add(dots);

  const mat = mesh(
    new THREE.CircleGeometry(RECORD.radius + 0.15, 128).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: slipmatTexture(), roughness: 1 }),
    0,
    PLATTER_TOP + 0.05,
    0,
  );
  group.add(mat);

  // Shown on the empty slipmat: an invitation, or a sweeping light while a song loads.
  const size = RECORD.radius * 2 + 0.3;
  const prompt = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size / 2).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: promptTexture(), roughness: 1, transparent: true, depthWrite: false,
    }),
  );
  prompt.position.set(0, PLATTER_TOP + 0.07, size / 4);
  const sweep = new THREE.Mesh(
    new THREE.RingGeometry(12.5, 12.85, 96, 1, 0, 1.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: "#ffc65c", transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
    }),
  );
  sweep.position.y = PLATTER_TOP + 0.07;
  group.add(prompt, sweep);

  group.position.set(PLATTER.x, 0, PLATTER.z);
  return { group, prompt, sweep };
}

function buildRecord() {
  const group = new THREE.Group();
  const vinyl = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    roughness: 0.3,
    metalness: 0,
    ior: 1.6,
    anisotropy: 0.95,
  });
  const face = mesh(grooveGeometry(RECORD.labelRadius - 0.05, RECORD.radius - 0.06), vinyl);
  const rim = mesh(
    new THREE.CylinderGeometry(RECORD.radius - 0.05, RECORD.radius, 0.16, 192, 1, true),
    plastic("#101112", 0.25),
    0,
    -0.08,
    0,
  );
  const paper = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const label = mesh(
    new THREE.CircleGeometry(RECORD.labelRadius, 96).rotateX(-Math.PI / 2),
    paper,
    0,
    0.015,
    0,
  );
  label.castShadow = false;
  // A second sheet that fades in over the first when the BPM and key are known.
  const freshPaper = new THREE.MeshStandardMaterial({ roughness: 0.75, transparent: true, opacity: 0 });
  const freshLabel = mesh(label.geometry, freshPaper, 0, 0.03, 0);
  freshLabel.castShadow = false;
  freshLabel.visible = false;
  group.add(face, rim, label, freshLabel);
  group.position.set(PLATTER.x, RECORD_TOP, PLATTER.z);
  return { group, vinyl, paper, freshPaper, freshLabel, materials: [vinyl, paper, rim.material as THREE.Material] };
}

function buildArm() {
  const chrome = metal("#dfe3e5", 0.16);
  const dark = metal("#3b4043", 0.35);

  const base = new THREE.Group();
  base.position.set(ARM.x, 0, ARM.z);
  base.add(mesh(cylinder(4.1, 4.25, 0.7), metal("#a3a9ac", 0.36), 0, 0.35, 0));
  base.add(mesh(cylinder(3.3, 3.4, 0.5), dark, 0, 0.95, 0));
  base.add(mesh(cylinder(1.5, 1.7, 2.6), metal("#9da3a6", 0.3), 0, 2.4, 0));

  // The arm points along +z and turns around y; tilting x raises the needle.
  const arm = new THREE.Group();
  arm.rotation.order = "YXZ";
  arm.position.y = ARM_PIVOT;
  base.add(arm);

  const collar = new THREE.Vector3(1.87, 0, 18.36);
  const tube = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0, -2),
      new THREE.Vector3(0, 0, 4),
      new THREE.Vector3(0.12, 0, 8),
      new THREE.Vector3(1.15, 0, 12),
      new THREE.Vector3(2.15, 0, 15),
      new THREE.Vector3(2.25, 0, 17),
      collar,
    ],
    false,
    "centripetal",
  );
  arm.add(mesh(new THREE.TubeGeometry(tube, 120, 0.4, 20), chrome));
  arm.add(mesh(new RoundedBoxGeometry(2.3, 1.5, 2.3, 4, 0.35), dark));
  arm.add(mesh(cylinder(0.75, 0.75, 0.2), chrome, 0, 0.8, 0));
  const weight = mesh(cylinder(1.5, 1.5, 2.4).rotateX(Math.PI / 2), metal("#4a5053", 0.34), 0, 0, -4);
  arm.add(weight);
  arm.add(mesh(cylinder(1.56, 1.56, 0.5).rotateX(Math.PI / 2), chrome, 0, 0, -2.75));
  arm.add(mesh(cylinder(0.45, 0.45, 2).rotateX(Math.PI / 2), chrome, 0, 0, -5.8));

  // Headshell, turned inward so the needle runs along the groove.
  const head = new THREE.Group();
  head.position.copy(collar);
  head.rotation.y = -THREE.MathUtils.degToRad(22);
  head.add(mesh(cylinder(0.55, 0.55, 0.9).rotateX(Math.PI / 2), dark, 0, 0, 0.1));
  head.add(mesh(new RoundedBoxGeometry(1.75, 0.3, 4.6, 4, 0.14), metal("#23272a", 0.4), 0, -0.1, 2.9));
  head.add(mesh(new RoundedBoxGeometry(1.35, 1.3, 2.6, 4, 0.2), plastic("#e0a53a", 0.4), 0, -0.85, 3.5));
  const finger = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.7, 0, 4.2),
    new THREE.Vector3(1.6, 0.05, 4.4),
    new THREE.Vector3(2.3, 0.45, 4.5),
  ]);
  head.add(mesh(new THREE.TubeGeometry(finger, 20, 0.11, 8), chrome));
  for (const z of [2, 3.6]) {
    for (const x of [-0.45, 0.45]) head.add(mesh(cylinder(0.14, 0.14, 0.12), chrome, x, 0.1, z));
  }
  head.add(mesh(new THREE.ConeGeometry(0.09, 0.6, 8).rotateX(Math.PI), chrome, 0, -1.8, 4.95));
  arm.add(head);

  // Easier to grab than the thin parts themselves.
  const handle = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 8), new THREE.MeshBasicMaterial());
  handle.position.set(1, -0.3, 20.5);
  handle.visible = false;
  arm.add(handle);

  const rest = new THREE.Group();
  rest.add(mesh(cylinder(0.4, 0.5, 3.6), dark, 0, 1.8, 0));
  rest.add(mesh(new RoundedBoxGeometry(1.5, 0.45, 0.8, 3, 0.15), dark, 0, 3.7, 0));

  return { base, arm, handle, rest };
}

function buildControls() {
  const group = new THREE.Group();

  const button = mesh(
    new RoundedBoxGeometry(3.3, 0.8, 3.3, 5, 0.25),
    metal("#cdd2d4", 0.3),
    -20.3,
    0.35,
    15.1,
  );
  group.add(mesh(new RoundedBoxGeometry(3.7, 0.2, 3.7, 3, 0.1), plastic("#17191a", 0.6), -20.3, 0.02, 15.1));
  const lamp = new THREE.MeshStandardMaterial({ color: "#3a2a0c", emissive: "#ffae2b", emissiveIntensity: 0 });
  const light = mesh(new RoundedBoxGeometry(1.5, 0.12, 0.28, 3, 0.05), lamp, 0, 0.4, 0);
  button.add(light);
  group.add(button);

  // The lamp that lights the strobe dots.
  const pod = new THREE.Vector3(-13.7, 0, 16.1);
  group.add(mesh(cylinder(0.95, 1.05, 1.5), metal("#33383a", 0.35), pod.x, 0.75, pod.z));
  const strobe = lamp.clone();
  group.add(mesh(cylinder(0.55, 0.55, 0.1), strobe, pod.x, 1.52, pod.z));
  const glow = new THREE.PointLight("#ffa21f", 0, 14, 1.6);
  glow.position.set(pod.x + 0.6, 2.4, pod.z - 1);
  group.add(glow);

  const slot = new THREE.Group();
  slot.position.set(FADER.x, 0, FADER.z);
  slot.add(mesh(new RoundedBoxGeometry(3.1, 0.16, FADER.travel * 2 + 2.6, 4, 0.08), plastic("#1b1e1f", 0.55), 0, 0.05, 0));
  slot.add(mesh(new RoundedBoxGeometry(0.4, 0.05, FADER.travel * 2 + 1, 2, 0.02), plastic("#050505", 0.9), 0, 0.14, 0));
  const center = new THREE.MeshStandardMaterial({ color: "#12301c", emissive: "#3dff7c", emissiveIntensity: 0 });
  slot.add(mesh(new THREE.SphereGeometry(0.16, 16, 10), center, 2.05, 0.05, 0));
  const knob = new THREE.Group();
  knob.add(mesh(new RoundedBoxGeometry(2.5, 1, 1.5, 5, 0.22), metal("#d3d7d9", 0.28), 0, 0.65, 0));
  knob.add(mesh(new RoundedBoxGeometry(2.3, 0.06, 0.16, 2, 0.02), plastic("#111111", 0.6), 0, 1.15, 0));
  slot.add(knob);
  group.add(slot);

  const hitArea = new THREE.Mesh(
    new THREE.BoxGeometry(4, 1.6, FADER.travel * 2 + 3),
    new THREE.MeshBasicMaterial(),
  );
  hitArea.visible = false;
  hitArea.position.y = 0.8;
  slot.add(hitArea);

  return { group, button, lamp, strobe, glow, knob, center, fader: hitArea };
}

export function buildTurntable() {
  const root = new THREE.Group();
  const platter = buildPlatter();
  const record = buildRecord();
  const arm = buildArm();
  const controls = buildControls();
  const spindle = mesh(cylinder(0.3, 0.34, 1.4), metal("#eceff0", 0.15), PLATTER.x, 2.2, PLATTER.z);
  root.add(buildPlinth(), platter.group, record.group, spindle, arm.base, arm.rest, controls.group);
  return { root, platter, record, arm, controls };
}

/** Large soft lights for metal and vinyl to reflect. */
export function buildStudio() {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color("#2b2f33");
  const panel = (brightness: number, size: [number, number], at: [number, number, number], tint = "#ffffff") => {
    const light = new THREE.Mesh(
      new THREE.PlaneGeometry(...size),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(tint).multiplyScalar(brightness),
        side: THREE.DoubleSide,
      }),
    );
    light.position.set(...at);
    light.lookAt(0, 0, 0);
    studio.add(light);
  };
  panel(7, [14, 7], [-9, 13, -9]);
  panel(4, [5, 12], [15, 8, 3], "#ffe6c2");
  panel(2.5, [16, 4], [0, 6, 16], "#cfe0ff");
  panel(1.6, [22, 22], [0, 24, 2]);
  return studio;
}

export function disposeAll(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as THREE.MeshStandardMaterial[]) {
      material.map?.dispose();
      material.dispose();
    }
  });
}
