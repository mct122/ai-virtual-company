/**
 * The Three.js part of the 3D board-room view. Imperative and framework-free: OfficeView (React)
 * creates it once, feeds it the replay state with update(), and disposes it on unmount.
 *
 * What to show comes from lib/office-3d.ts (tested); this file only draws it. Text goes into the
 * speech bubbles with textContent, never as markup.
 *
 * Performance: one shadow-casting light, shared materials, pixel ratio capped (1.5 on phones,
 * 2 elsewhere), no shadows on phones, and with reduced motion nothing moves and a frame is
 * drawn only when something changes.
 */
import * as THREE from "three";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EXEC_DOORS, EXEC_ROLES, deskPositions, seatOf, separateBoxes, type BubbleState } from "@/lib/office-3d";

export type SceneDept = { id: string; label: string; members: string[] };
export type SceneExec = { role: string; name: string };
export type SceneState = {
  walk: number;
  bubbles: Record<string, BubbleState>;
  /** 0..1 while the plan flies to the PM desk, null before. */
  plan: number | null;
  pmLit: boolean;
  /** Desks (department ids) the plan hands work to; once the replay is over the plan fans out to them. */
  teams?: string[];
  finished?: boolean;
  /** Phones: the bubbles are shown as captions under the scene (by OfficeView); only the halos stay in 3D. */
  captions?: boolean;
};

const ACCENT = 0x5b5fc7;
const DEPT_COLORS = [0x5b5fc7, 0x4f6bed, 0x8764b8, 0x2aa0a4, 0x498205, 0x605e5c, 0xc239b3, 0xe3008c, 0x0078d4, 0x00a3ad, 0xca5010];
const EXEC_COLORS: Record<string, number> = { COO: 0x5b5fc7, CTO: 0x3a3d9e, CMO: 0xc4157a, CFO: 0x3f7a0a };
const VIEW = 27;

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

type Figure = { group: THREE.Group; body: THREE.Mesh; halo: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> };

export class OfficeScene {
  private renderer: THREE.WebGLRenderer;
  private labels = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private cam: THREE.OrthographicCamera;
  private clock = new THREE.Clock();
  private frame = 0;
  private disposed = false;
  private still: boolean;
  /** Camera the visitor can move: orbit angle, height factor and zoom. `moved` stops the drift until reset. */
  private view = { angle: 0.6, tilt: 1, zoom: 1, moved: false };
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private small: boolean;
  private state: SceneState = { walk: 0, bubbles: {}, plan: null, pmLit: false };
  private execs = new Map<string, { fig: Figure; name: HTMLDivElement; anchor: HTMLDivElement; bubble: HTMLDivElement; text: HTMLSpanElement; dots: HTMLSpanElement; door: THREE.Vector3; seat: THREE.Vector3 }>();
  private staff: { fig: Figure; phase: number }[] = [];
  private pm?: { pod: THREE.Group; screen: THREE.MeshStandardMaterial; tag: HTMLDivElement; label: string; lit: string };
  private pods = new Map<string, { pod: THREE.Group; screen: THREE.MeshStandardMaterial; tag: HTMLDivElement }>();
  private token: THREE.Mesh;
  /** One token per team for the fan-out at the end, and when it started (clock seconds; null = not running). */
  private fan: { mesh: THREE.Mesh; to: string }[] = [];
  private fanStart: number | null = null;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private resize: ResizeObserver;

  constructor(private host: HTMLElement, depts: SceneDept[], execs: SceneExec[], opts: { still: boolean; pmLitLabel: string; boardRoomLabel: string }) {
    this.still = opts.still;
    this.small = Math.min(host.clientWidth, window.innerWidth) < 640;
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.small, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.small ? 1.5 : 2));
    this.renderer.shadowMap.enabled = !this.small;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.renderer.domElement.dataset.testid = "office-canvas";
    host.appendChild(this.renderer.domElement);
    host.dataset.camera = "auto";
    const canvas = this.renderer.domElement;
    // One finger: a sideways drag turns the room, an up-down swipe still scrolls the page; two fingers zoom.
    canvas.style.touchAction = "pan-y";
    canvas.style.cursor = "grab";
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("dblclick", this.onDouble);
    Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
    this.labels.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(this.labels.domElement);

    this.scene.background = new THREE.Color(0xf5f5f5);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 300);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe0f5, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(18, 30, 12);
    sun.castShadow = !this.small;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28 });
    sun.shadow.radius = 5;
    this.scene.add(sun);

    // Floor and grid.
    const floor = new THREE.Mesh(new RoundedBoxGeometry(46, 0.6, 32, 3, 0.3), new THREE.MeshStandardMaterial({ color: 0xe9eaf3, roughness: 0.9 }));
    floor.position.y = -0.3;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(44, 44, 0xdcdcea, 0xe4e4ef);
    grid.position.y = 0.01;
    this.scene.add(grid);

    // Board room: glass wall, glowing ring on the floor, dark table with an accent edge.
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(6.2, 6.2, 2.4, 48, 1, true, 0.6, Math.PI * 2 - 1.2),
      new THREE.MeshStandardMaterial({ color: 0xdfe1ff, transparent: true, opacity: 0.25, roughness: 0.1, side: THREE.DoubleSide }),
    );
    wall.position.y = 1.2;
    this.scene.add(wall);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(5.9, 6.2, 72), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.25 }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;
    this.scene.add(this.ring);
    const carpet = new THREE.Mesh(new THREE.CircleGeometry(5.9, 72), new THREE.MeshStandardMaterial({ color: 0xdfe0f7, roughness: 0.95 }));
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.y = 0.02;
    carpet.receiveShadow = true;
    this.scene.add(carpet);
    // A light table top with an accent edge reads as a table from far away; a dark disc read as a hole.
    const table = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.25, 40), new THREE.MeshStandardMaterial({ color: 0xfafaff, roughness: 0.35 }));
    table.position.y = 0.95;
    table.castShadow = table.receiveShadow = true;
    this.scene.add(table);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.5, 0.95, 12), new THREE.MeshStandardMaterial({ color: 0xd8d8e0 }));
    leg.position.y = 0.47;
    this.scene.add(leg);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.05, 6, 72), new THREE.MeshBasicMaterial({ color: ACCENT }));
    edge.rotation.x = Math.PI / 2;
    edge.position.y = 1.08;
    this.scene.add(edge);
    this.scene.add(this.tag(opts.boardRoomLabel, new THREE.Vector3(-6.2, 2.9, 0)).obj);
    this.furnish();

    // Department desks.
    const deskMat = new THREE.MeshStandardMaterial({ color: 0xf3f3f8, roughness: 0.5 });
    const rugMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    const deskGeo = new RoundedBoxGeometry(3.2, 0.18, 1.3, 2, 0.08);
    const screenGeo = new RoundedBoxGeometry(0.9, 0.55, 0.06, 1, 0.03);
    const rugGeo = new RoundedBoxGeometry(4.4, 0.04, 3.4, 2, 0.5);
    deskPositions(depts.length).forEach((p, i) => {
      const d = depts[i];
      const pod = new THREE.Group();
      pod.position.set(p.x, 0, p.z);
      pod.lookAt(0, 0, 0);
      this.scene.add(pod);
      const rug = new THREE.Mesh(rugGeo, rugMat);
      rug.position.set(0, 0.02, 0.3);
      rug.receiveShadow = true;
      pod.add(rug);
      const desk = new THREE.Mesh(deskGeo, deskMat);
      desk.position.set(0, 0.85, 0.6);
      desk.castShadow = desk.receiveShadow = true;
      pod.add(desk);
      const screen = new THREE.MeshStandardMaterial({ color: 0x2b2b35, emissive: ACCENT, emissiveIntensity: 0 });
      d.members.forEach((_, j) => {
        const x = (j - (d.members.length - 1) / 2) * 1.4;
        const s = new THREE.Mesh(screenGeo, screen);
        s.position.set(x, 1.25, 1.0);
        pod.add(s);
        const fig = this.figure(DEPT_COLORS[i % DEPT_COLORS.length], 0.85);
        fig.group.position.set(x, 0, -0.35);
        pod.add(fig.group);
        this.staff.push({ fig, phase: j * 1.7 + i });
      });
      const t = this.tag(d.label, new THREE.Vector3(0, 2.5, 0.6));
      pod.add(t.obj);
      this.pods.set(d.id, { pod, screen, tag: t.el });
      if (d.id === "PM") this.pm = { pod, screen, tag: t.el, label: d.label, lit: opts.pmLitLabel };
    });

    // Executives with name tags and speech bubbles.
    for (const ex of execs) {
      if (!(EXEC_ROLES as readonly string[]).includes(ex.role)) continue;
      const fig = this.figure(EXEC_COLORS[ex.role] ?? ACCENT, 1.15);
      const door = EXEC_DOORS[ex.role];
      const seat = seatOf(ex.role);
      fig.group.position.set(door.x, 0, door.z);
      this.scene.add(fig.group);
      const name = document.createElement("div");
      name.className = "office-name";
      name.textContent = ex.name;
      const nameObj = new CSS2DObject(name);
      nameObj.position.y = 2.05;
      fig.group.add(nameObj);
      const bubble = document.createElement("div");
      bubble.className = "office-bubble";
      bubble.dataset.testid = "office-bubble";
      bubble.dataset.role = ex.role;
      const who = document.createElement("b");
      who.textContent = ex.name;
      const text = document.createElement("span");
      const dots = document.createElement("span");
      dots.className = "vc-dots inline-flex gap-[3px] ml-1";
      dots.append(document.createElement("span"), document.createElement("span"), document.createElement("span"));
      bubble.append(who, text, dots);
      // The 3D label moves the anchor; the bubble inside it keeps its own transforms (pop-in, nudges).
      const anchor = document.createElement("div");
      anchor.className = "office-bubble-anchor";
      anchor.append(bubble);
      const bObj = new CSS2DObject(anchor);
      // Bubbles sit outward from the table at staggered heights, so the three parallel answers do not overlap.
      bObj.position.set(0, { COO: 2.6, CTO: 2.2, CMO: 2.6, CFO: 3.2 }[ex.role] ?? 2.6, -4.5);
      fig.group.add(bObj);
      this.execs.set(ex.role, { fig, name, anchor, bubble, text, dots, door: new THREE.Vector3(door.x, 0, door.z), seat: new THREE.Vector3(seat.x, 0, seat.z) });
    }

    this.token = new THREE.Mesh(new THREE.OctahedronGeometry(0.35), new THREE.MeshStandardMaterial({ color: ACCENT, emissive: ACCENT, emissiveIntensity: 0.8 }));
    this.token.visible = false;
    this.scene.add(this.token);

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.fit();
    document.addEventListener("visibilitychange", this.onVisibility);
    this.loop();
  }

  /** New replay state from React. */
  update(state: SceneState) {
    this.state = state;
    for (const [role, e] of this.execs) {
      const b = state.bubbles[role] ?? { visible: false, thinking: false, text: "" };
      const inScene = b.visible && !state.captions;
      e.bubble.classList.toggle("show", inScene);
      e.name.style.visibility = inScene ? "hidden" : ""; // the bubble carries the name
      if (e.text.textContent !== b.text) e.text.textContent = b.text;
      e.dots.style.display = b.thinking ? "" : "none";
      e.fig.halo.material.opacity = b.visible ? 0.9 : 0;
      const k = state.walk;
      e.fig.group.position.lerpVectors(e.door, e.seat, k);
      const lookTo = k >= 0.98 ? new THREE.Vector3(0, 0, 0) : e.seat;
      e.fig.group.lookAt(lookTo);
    }
    if (this.pm) {
      this.pm.screen.emissiveIntensity = state.pmLit ? 1.1 : 0;
      this.pm.tag.textContent = state.pmLit ? this.pm.lit : this.pm.label;
      this.pm.tag.classList.toggle("lit", state.pmLit);
    }
    if (state.plan !== null && state.plan < 1 && this.pm) {
      const dest = new THREE.Vector3();
      this.pm.pod.getWorldPosition(dest);
      const k = state.plan;
      this.token.visible = true;
      this.token.position.set(dest.x * k, 1.4 + Math.sin(k * Math.PI) * 4, dest.z * k);
    } else this.token.visible = false;
    this.updateFan(state);
    if (this.still) this.draw();
  }

  /** FAN_S: seconds the plan takes to fly from the PM desk to the teams after the replay ends. */
  private static FAN_S = 1.6;

  /** End of the replay: the plan fans out from the PM desk to each team it names, and their desks light up. */
  private updateFan(state: SceneState) {
    const teams = state.finished ? (state.teams ?? []) : [];
    if (!teams.length) {
      this.fanStart = null;
      this.fan.forEach(f => (f.mesh.visible = false));
      for (const [id, p] of this.pods) if (id !== "PM") { p.screen.emissiveIntensity = 0; p.tag.classList.remove("lit"); }
      return;
    }
    if (!this.fan.length || this.fan.map(f => f.to).join() !== teams.join()) {
      this.fan.forEach(f => this.scene.remove(f.mesh));
      this.fan = teams.map(to => {
        const mesh = this.token.clone();
        mesh.visible = false;
        this.scene.add(mesh);
        return { mesh, to };
      });
    }
    if (this.fanStart === null) this.fanStart = this.still ? -Infinity : this.clock.getElapsedTime();
    this.stepFan(this.clock.getElapsedTime());
  }

  private stepFan(T: number) {
    if (this.fanStart === null || !this.pm) return;
    const k = Math.min(1, (T - this.fanStart) / OfficeScene.FAN_S);
    const from = new THREE.Vector3(), to = new THREE.Vector3();
    this.pm.pod.getWorldPosition(from);
    for (const f of this.fan) {
      const p = this.pods.get(f.to);
      if (!p) continue;
      p.pod.getWorldPosition(to);
      f.mesh.visible = k < 1;
      f.mesh.position.set(from.x + (to.x - from.x) * k, 1.4 + Math.sin(k * Math.PI) * 3, from.z + (to.z - from.z) * k);
      f.mesh.rotation.y = T * 3;
      p.screen.emissiveIntensity = k >= 1 ? 1.1 : 0;
      p.tag.classList.toggle("lit", k >= 1);
    }
  }

  setStill(still: boolean) {
    this.still = still;
    if (!still && !this.frame) this.loop();
    this.draw();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onDown);
    canvas.removeEventListener("pointermove", this.onMove);
    canvas.removeEventListener("pointerup", this.onUp);
    canvas.removeEventListener("pointercancel", this.onUp);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("dblclick", this.onDouble);
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(x => x.dispose()); else mat?.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private onDown = (e: PointerEvent) => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.pinch = 0;
  };
  private onMove = (e: PointerEvent) => {
    const last = this.pointers.get(e.pointerId);
    if (!last) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch) this.zoomBy(d / this.pinch);
      this.pinch = d;
      return;
    }
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    if (!dx && !dy) return;
    this.view.angle -= dx * 0.008;
    // Mouse only: up and down tilts (on touch it scrolls the page).
    if (e.pointerType === "mouse") this.view.tilt = Math.min(1.8, Math.max(0.35, this.view.tilt - dy * 0.006));
    this.renderer.domElement.style.cursor = "grabbing";
    this.moved();
  };
  private onUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.pinch = 0;
    this.renderer.domElement.style.cursor = "grab";
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoomBy(Math.exp(-e.deltaY * 0.0012));
  };
  private onDouble = () => this.resetView();

  private moved() {
    if (!this.view.moved) {
      // Take over from wherever the drift had the camera.
      this.view.moved = true;
      this.host.dataset.camera = "moved";
    }
    this.draw();
  }

  /** Zoom by a factor (above 1 comes closer), within limits. */
  zoomBy(factor: number) {
    this.view.zoom = Math.min(2.6, Math.max(0.7, this.view.zoom * factor));
    this.moved();
  }

  /** Back to the starting view; the gentle drift resumes. */
  resetView() {
    this.view = { angle: this.driftAngle(), tilt: 1, zoom: 1, moved: false };
    this.host.dataset.camera = "auto";
    this.draw();
  }

  private driftAngle() {
    return this.still ? 0.6 : 0.6 + Math.sin(this.clock.getElapsedTime() * 0.08) * 0.35;
  }

  private onVisibility = () => {
    if (document.hidden) { cancelAnimationFrame(this.frame); this.frame = 0; } else if (!this.still) this.loop();
  };

  private loop = () => {
    if (this.disposed || this.still) { this.frame = 0; return; }
    this.animate(this.clock.getElapsedTime());
    this.draw();
    this.frame = requestAnimationFrame(this.loop);
  };

  /** Ambient motion only (camera drift, walking bob, busy staff); the story itself comes from update(). */
  private animate(T: number) {
    const walking = this.state.walk > 0 && this.state.walk < 1;
    for (const e of this.execs.values()) e.fig.body.position.y = 0.72 + (walking ? Math.abs(Math.sin(T * 9)) * 0.12 : 0);
    for (const s of this.staff) s.fig.body.position.y = 0.72 + Math.abs(Math.sin(T * 1.2 + s.phase)) * 0.03;
    this.ring.material.opacity = 0.3 + Math.sin(T * 3) * 0.12;
    this.token.rotation.y = T * 3;
    this.stepFan(T);
    if (!this.view.moved) this.view.angle = 0.6 + Math.sin(T * 0.08) * 0.35;
    this.place();
  }

  private place() {
    const { angle, tilt, zoom } = this.view;
    const across = 40 / Math.sqrt(tilt);
    this.cam.position.set(Math.cos(angle) * across, 34 * tilt, Math.sin(angle) * across);
    this.cam.lookAt(0, 0, 0);
    if (this.cam.zoom !== zoom) {
      this.cam.zoom = zoom;
      this.cam.updateProjectionMatrix();
    }
  }

  private fit() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const aspect = w / h;
    // On narrow screens frame by width, so the whole floor stays in view.
    // 34 units across keeps the side desks and their labels inside a phone-width stage.
    const view = aspect < 1 ? 34 / aspect : VIEW;
    Object.assign(this.cam, { left: (-view * aspect) / 2, right: (view * aspect) / 2, top: view / 2, bottom: -view / 2 });
    this.cam.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    if (this.still) this.draw();
  }

  private draw() {
    if (this.disposed) return;
    if (this.still && !this.view.moved) this.view.angle = 0.6;
    this.place();
    this.renderer.render(this.scene, this.cam);
    this.labels.render(this.scene, this.cam);
    this.layoutBubbles();
  }

  /**
   * The label renderer stacks labels by depth, so a desk tag nearer the camera could sit on top of a bubble.
   * Bubbles go above every tag and name, and bubbles that would overlap on screen are nudged apart.
   */
  private layoutBubbles() {
    const shown = [...this.execs.values()].filter(e => e.bubble.classList.contains("show"));
    for (const e of this.execs.values()) {
      e.name.style.zIndex = "50000";
      e.anchor.style.zIndex = e.bubble.classList.contains("show") ? "100000" : "";
      if (!shown.includes(e)) e.bubble.style.translate = "";
    }
    const host = this.host.getBoundingClientRect();
    // Name tags of seated executives sit close together: nudge them apart the same way.
    const names = [...this.execs.values()].filter(e => e.name.style.visibility !== "hidden" && e.name.style.display !== "none");
    if (names.length > 1) {
      const nameBoxes = names.map(e => {
        const r = e.name.getBoundingClientRect();
        const dy = parseFloat(e.name.style.translate.split(" ")[1] || "0") || 0;
        return { left: r.left - host.left, right: r.right - host.left, top: r.top - host.top - dy, bottom: r.bottom - host.top - dy };
      });
      separateBoxes(nameBoxes, 2, 0).forEach((dy, i) => { names[i].name.style.translate = dy ? `0 ${dy}px` : ""; });
    }
    if (shown.length < 2) { shown.forEach(e => (e.bubble.style.translate = "")); return; }
    const boxes = shown.map(e => {
      const r = e.anchor.getBoundingClientRect();
      return { left: r.left - host.left, right: r.right - host.left, top: r.top - host.top, bottom: r.bottom - host.top };
    });
    // The bubble sits 22px above its anchor (CSS), so leave that much room at the top of the stage.
    separateBoxes(boxes, 6, 26).forEach((dy, i) => { shown[i].bubble.style.translate = dy ? `0 ${dy}px` : ""; });
  }

  /** Chairs round the table, a wall screen in the board room, plants on the floor: shared geometry, no extra lights. */
  private furnish() {
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x464775, roughness: 0.6 });
    const seatGeo = new RoundedBoxGeometry(0.9, 0.16, 0.9, 2, 0.06);
    const backGeo = new RoundedBoxGeometry(0.9, 0.8, 0.14, 2, 0.06);
    for (const role of EXEC_ROLES) {
      const p = seatOf(role);
      const chair = new THREE.Group();
      chair.position.set(p.x * 1.22, 0, p.z * 1.22);
      chair.lookAt(0, 0, 0);
      const seat = new THREE.Mesh(seatGeo, chairMat);
      seat.position.y = 0.55;
      const back = new THREE.Mesh(backGeo, chairMat);
      back.position.set(0, 0.98, -0.42);
      seat.castShadow = back.castShadow = true;
      chair.add(seat, back);
      this.scene.add(chair);
    }
    const screen = new THREE.Mesh(new RoundedBoxGeometry(4.2, 2.2, 0.12, 2, 0.06), new THREE.MeshStandardMaterial({ color: 0x23244f, emissive: ACCENT, emissiveIntensity: 0.35, roughness: 0.3 }));
    screen.position.set(0, 1.9, -5.9);
    this.scene.add(screen);
    const potMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x5f9e57, roughness: 0.8, flatShading: true });
    const potGeo = new THREE.CylinderGeometry(0.45, 0.35, 0.7, 16);
    const leafGeo = new THREE.IcosahedronGeometry(0.75, 0);
    for (const [x, z] of [[-21.5, -14.5], [21.5, -14.5], [-21.5, 14.5], [21.5, 14.5], [-7.5, 4.5], [7.5, -4.5]]) {
      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.set(x, 0.35, z);
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.set(x, 1.25, z);
      pot.castShadow = leaf.castShadow = true;
      this.scene.add(pot, leaf);
    }
  }

  private figure(color: number, scale: number): Figure {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.6, 4, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
    body.position.y = 0.72;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfbe3cf, roughness: 0.6 }));
    head.position.y = 1.45;
    head.castShadow = true;
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 32), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0 }));
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.03;
    group.add(body, head, halo);
    group.scale.setScalar(scale);
    return { group, body, halo };
  }

  private tag(text: string, at: THREE.Vector3) {
    const el = document.createElement("div");
    el.className = "office-tag";
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.copy(at);
    return { el, obj };
  }
}
