import * as THREE from "three";
import type { Analysis } from "@/lib/audio/analyze";
import type { Deck, Track } from "@/lib/deck/deck";
import {
  ARM,
  armAngleAt,
  DECK,
  FADER,
  needleRadiusAt,
  PITCH_RANGE,
  PLATTER,
  progressAtRadius,
  radiusAtProgress,
  RECORD,
  SECONDS_PER_TURN,
  turnBetween,
} from "@/lib/deck/geometry";
import { buildStudio, buildTurntable, disposeAll, RECORD_TOP } from "./model";
import { grooveTexture, labelTexture, shadowTexture } from "./textures";

const TURN_SPEED = (2 * Math.PI) / SECONDS_PER_TURN;
const REST_ANGLE = armAngleAt(19.6);
const LIFTED = -0.075; // tilt of the arm, in radians
const DROP_HEIGHT = 22;
const DROP_TIME = 0.75;
const VIEW_TILT = THREE.MathUtils.degToRad(13);
const { damp, clamp } = THREE.MathUtils;

type Target = "record" | "arm" | "fader" | "button" | "mat";

/** Draws the turntable and turns pointer gestures on it into calls to the deck. */
export class TurntableScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 10, 400);
  private model = buildTurntable();
  private environment: THREE.WebGLRenderTarget;
  private raycaster = new THREE.Raycaster();
  private observer: ResizeObserver;
  private events = new AbortController();
  private calm = matchMedia("(prefers-reduced-motion: reduce)");

  private track: Track | null = null;
  /** Height of the record's fall or rise: 0 is on the platter, 1 is out of sight. */
  private away = 1;
  private platterSpeed = 0;
  private armAngle = REST_ANGLE;
  private armTilt = 0;
  private drag: { target: Target; pointer: number; last: number; offset: number } | null = null;
  private dragAngle = 0;
  private pressed = false;
  private look = { x: 0, y: 0, toX: 0, toY: 0 };
  private distance = 100;
  private lastFrame = 0;
  private drawn = "";

  constructor(
    private container: HTMLElement,
    private deck: Deck,
    private onChooseFile: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("aria-hidden", "true"); // the page has a labeled control for everything here
    canvas.style.display = "block";
    container.append(canvas);

    const generator = new THREE.PMREMGenerator(this.renderer);
    const studio = buildStudio();
    this.environment = generator.fromScene(studio, 0.03);
    disposeAll(studio);
    generator.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.75;
    // Vinyl gets its own copy, dimmer than the metal's, so it stays black.
    this.model.record.vinyl.envMap = this.environment.texture;
    this.model.record.vinyl.envMapIntensity = 0.22;

    this.addLights();
    this.scene.add(this.model.root);
    this.model.record.group.visible = false;
    this.model.arm.rest.position.set(
      ARM.x + 8.6 * Math.sin(REST_ANGLE),
      0,
      ARM.z + 8.6 * Math.cos(REST_ANGLE),
    );

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.listen();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  setLabel(title: string, analysis: Analysis | null) {
    const { paper } = this.model.record;
    paper.map?.dispose();
    paper.map = labelTexture(title, analysis);
    paper.needsUpdate = true;
    this.drawn = "";
  }

  dispose() {
    this.events.abort();
    this.observer.disconnect();
    this.renderer.setAnimationLoop(null);
    this.endDrag();
    disposeAll(this.scene);
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private addLights() {
    const key = new THREE.DirectionalLight("#fff6e8", 2.4);
    key.position.set(-26, 52, -30);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.04;
    Object.assign(key.shadow.camera, { left: -36, right: 36, top: 32, bottom: -32, near: 10, far: 120 });
    const fill = new THREE.DirectionalLight("#cfe2ff", 0.7);
    fill.position.set(34, 40, 26);
    this.scene.add(key, fill);

    // The deck's own shadow is painted, because it stays soft at any size.
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(DECK.width + 8, DECK.depth + 8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
    );
    table.position.set(0.3, -5.8, 0.5);
    this.scene.add(table);
  }

  /** Moves the camera just far enough away for the whole deck to fit. */
  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.look.x = this.look.y = 0;
    let [near, far] = [40, 390];
    for (let i = 0; i < 24; i++) {
      this.distance = (near + far) / 2;
      this.placeCamera();
      if (this.deckFits()) far = this.distance;
      else near = this.distance;
    }
    this.drawn = "";
  }

  private deckFits() {
    const corner = new THREE.Vector3();
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        for (const y of [0, -5.5]) {
          corner.set((x * DECK.width) / 2, y, (z * DECK.depth) / 2).project(this.camera);
          if (Math.abs(corner.x) > 0.95 || Math.abs(corner.y) > 0.94) return false;
        }
      }
    }
    return true;
  }

  private placeCamera() {
    const tilt = VIEW_TILT + this.look.y;
    this.camera.position.set(
      this.distance * Math.sin(this.look.x),
      this.distance * Math.cos(tilt),
      this.distance * Math.sin(tilt),
    );
    this.camera.lookAt(0, -1.5, 0.3);
    this.camera.updateMatrixWorld();
  }

  private frame(now: number) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const { track, playing, pitch } = this.deck.getState();
    const { platter, record, controls } = this.model;
    const position = this.deck.positionAt(now);

    this.moveRecord(track, dt);
    // Clockwise from above.
    if (track) record.group.rotation.y = -position * TURN_SPEED;

    const speed = playing ? 1 + pitch : 0;
    this.platterSpeed += clamp(speed - this.platterSpeed, -3 * dt, 3 * dt);
    platter.group.rotation.y -= this.platterSpeed * TURN_SPEED * dt;

    this.moveArm(track, position, dt);

    controls.button.position.y = damp(controls.button.position.y, this.pressed ? 0.12 : 0.35, 30, dt);
    const lit = playing ? 1 : 0;
    controls.lamp.emissiveIntensity = damp(controls.lamp.emissiveIntensity, lit * 3, 14, dt);
    controls.strobe.emissiveIntensity = damp(controls.strobe.emissiveIntensity, lit * 4, 14, dt);
    controls.glow.intensity = damp(controls.glow.intensity, lit * 90, 14, dt);
    controls.center.emissiveIntensity = Math.abs(pitch) < 0.0005 ? 2.5 : 0;
    controls.knob.position.z = (pitch / PITCH_RANGE) * FADER.travel;

    this.look.x = damp(this.look.x, this.look.toX, 4, dt);
    this.look.y = damp(this.look.y, this.look.toY, 4, dt);
    this.placeCamera();

    // Nothing moved, so skip the drawing and save battery.
    const pose = [
      record.group.rotation.y, record.group.position.y, platter.group.rotation.y, this.armAngle,
      this.armTilt, controls.button.position.y, controls.glow.intensity, pitch, this.look.x, this.look.y,
    ].map((value) => value.toFixed(4)).join();
    if (pose === this.drawn) return;
    this.drawn = pose;
    this.renderer.render(this.scene, this.camera);
  }

  private moveRecord(track: Track | null, dt: number) {
    const { group, vinyl, materials } = this.model.record;
    if (this.track !== track) {
      const swap = track !== null && this.away >= 1;
      if (this.track || swap) this.endDrag();
      this.track = swap ? track : null; // a new record waits for the old one to leave
      if (swap) {
        vinyl.map?.dispose();
        vinyl.map = grooveTexture(track.peaks);
        vinyl.needsUpdate = true;
      }
    }
    const goal = this.track ? 0 : 1;
    const step = this.calm.matches ? 1 : dt / DROP_TIME;
    this.away += clamp(goal - this.away, -step, step);

    // Falls gently, then settles; leaves the same way.
    const eased = this.away ** 2 * (3 - 2 * this.away);
    group.position.y = RECORD_TOP + DROP_HEIGHT * eased;
    group.visible = this.away < 1;
    const fading = this.away > 0;
    for (const material of materials) {
      if (material.transparent !== fading) {
        material.transparent = fading;
        material.needsUpdate = true;
      }
      material.opacity = fading ? Math.min(1, (1 - this.away) * 2.5) : 1;
    }
  }

  private moveArm(track: Track | null, position: number, dt: number) {
    const { arm } = this.model.arm;
    const ready = track !== null && this.away < 0.02;
    const held = this.drag?.target === "arm";
    const goal = held
      ? this.dragAngle
      : ready
        ? armAngleAt(radiusAtProgress(position / track.duration))
        : REST_ANGLE;

    const gap = goal - this.armAngle;
    const arriving = Math.abs(gap) < 0.012;
    const wantedTilt = !held && ready && arriving ? 0 : LIFTED;
    this.armTilt = this.calm.matches ? wantedTilt : damp(this.armTilt, wantedTilt, 13, dt);
    if (held || arriving || this.calm.matches) this.armAngle = goal;
    else if (this.armTilt < LIFTED * 0.7) {
      this.armAngle += clamp(gap * (1 - Math.exp(-7 * dt)), -1.6 * dt, 1.6 * dt);
    }
    arm.rotation.y = this.armAngle;
    arm.rotation.x = this.armTilt;
  }

  private listen() {
    const canvas = this.renderer.domElement;
    const options = { signal: this.events.signal };

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || this.drag) return;
      const target = this.pick(event);
      if (!target) return;
      canvas.setPointerCapture(event.pointerId);
      this.startDrag(target, event);
      this.showCursor(target);
    }, options);

    canvas.addEventListener("pointermove", (event) => {
      if (this.drag?.pointer === event.pointerId) {
        // Fast scratches change direction between frames, so use every sample.
        const samples = event.getCoalescedEvents?.() ?? [];
        for (const sample of samples.length ? samples : [event]) this.moveDrag(sample);
        return;
      }
      if (event.pointerType !== "mouse" || this.drag) return;
      this.showCursor(this.pick(event));
      if (this.calm.matches) return;
      const box = canvas.getBoundingClientRect();
      this.look.toX = ((event.clientX - box.left) / box.width - 0.5) * 0.09;
      this.look.toY = ((event.clientY - box.top) / box.height - 0.5) * 0.07;
    }, options);

    const finish = (event: PointerEvent) => {
      if (this.drag?.pointer !== event.pointerId) return;
      const { target } = this.drag;
      const over = event.type === "pointerup" ? this.pick(event) : null;
      this.endDrag();
      if (over === target && target === "button") this.deck.setPlaying(!this.deck.getState().playing);
      if (over === target && target === "mat") this.onChooseFile();
      this.showCursor(over);
    };
    canvas.addEventListener("pointerup", finish, options);
    canvas.addEventListener("pointercancel", finish, options);
    canvas.addEventListener("lostpointercapture", finish, options);
    canvas.addEventListener("pointerleave", () => {
      this.look.toX = this.look.toY = 0;
    }, options);
    canvas.addEventListener("dblclick", (event) => {
      if (this.pick(event) === "fader") this.deck.setPitch(0);
    }, options);
    // Keeps the page still while a finger is on a control, but lets it scroll otherwise.
    canvas.addEventListener("touchstart", (event) => {
      if (this.drag || this.pick(event.changedTouches[0])) event.preventDefault();
    }, { ...options, passive: false });
  }

  private startDrag(target: Target, event: PointerEvent) {
    this.drag = { target, pointer: event.pointerId, last: 0, offset: 0 };
    // The view holds still, so the record stays under the finger.
    this.look.toX = this.look.x;
    this.look.toY = this.look.y;
    if (target === "record") {
      this.drag.last = this.angleOnRecord(event);
      this.deck.grab();
    } else if (target === "arm") {
      this.drag.offset = this.armAngle - this.angleFromPivot(event);
      this.dragAngle = this.armAngle;
      this.deck.setLifted(true);
    } else if (target === "fader") {
      const z = this.pointAt(event, 1).z;
      const knob = FADER.z + this.model.controls.knob.position.z;
      this.drag.offset = Math.abs(z - knob) < 1.3 ? knob - z : 0;
      this.moveDrag(event);
    } else if (target === "button") {
      this.pressed = true;
    }
  }

  private moveDrag(event: PointerEvent) {
    if (!this.drag) return;
    const { target, offset } = this.drag;
    if (target === "record") {
      const angle = this.angleOnRecord(event);
      this.deck.moveHand(turnBetween(this.drag.last, angle) / TURN_SPEED);
      this.drag.last = angle;
    } else if (target === "arm") {
      const innermost = armAngleAt(RECORD.grooveEnd);
      this.dragAngle = clamp(this.angleFromPivot(event) + offset, innermost, REST_ANGLE);
    } else if (target === "fader") {
      const z = this.pointAt(event, 1).z + offset;
      const pitch = ((z - FADER.z) / FADER.travel) * PITCH_RANGE;
      this.deck.setPitch(Math.abs(pitch) < 0.0015 ? 0 : pitch); // clicks into the middle
    }
  }

  private endDrag() {
    const drag = this.drag;
    this.drag = null;
    this.pressed = false;
    if (drag?.target === "record") this.deck.release();
    if (drag?.target === "arm") {
      const { track } = this.deck.getState();
      if (track) {
        const progress = progressAtRadius(needleRadiusAt(this.dragAngle));
        this.deck.seek(Math.min(progress * track.duration, Math.max(0, track.duration - 0.1)));
      }
      this.deck.setLifted(false);
    }
  }

  private aim({ clientX, clientY }: { clientX: number; clientY: number }) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    return this.raycaster;
  }

  /** The control under the pointer, topmost first. */
  private pick(event: { clientX: number; clientY: number }): Target | null {
    const ray = this.aim(event);
    const { arm, controls } = this.model;
    const loaded = this.track !== null && this.away < 0.02;
    const hits = (object: THREE.Object3D) => ray.intersectObject(object, false).length > 0;
    if (loaded && hits(arm.handle)) return "arm";
    if (hits(controls.fader)) return "fader";
    if (loaded && hits(controls.button)) return "button";
    const { x, z } = this.pointAt(event, RECORD_TOP);
    if (Math.hypot(x - PLATTER.x, z - PLATTER.z) > RECORD.radius) return null;
    if (loaded) return "record";
    return this.track ? null : "mat";
  }

  /** Where the pointer meets a level this high above the deck. */
  private pointAt(event: { clientX: number; clientY: number }, height: number) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height);
    return this.aim(event).ray.intersectPlane(plane, new THREE.Vector3()) ?? new THREE.Vector3();
  }

  private angleOnRecord(event: PointerEvent) {
    const { x, z } = this.pointAt(event, RECORD_TOP);
    return Math.atan2(z - PLATTER.z, x - PLATTER.x);
  }

  private angleFromPivot(event: PointerEvent) {
    const { x, z } = this.pointAt(event, 3.5);
    return Math.atan2(x - ARM.x, z - ARM.z);
  }

  private showCursor(target: Target | null) {
    const draggable = target === "record" || target === "arm" || target === "fader";
    this.renderer.domElement.style.cursor = draggable
      ? this.drag ? "grabbing" : "grab"
      : target ? "pointer" : "";
  }
}
