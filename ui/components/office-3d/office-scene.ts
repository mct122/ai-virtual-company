/**
 * The Three.js part of the 3D board-room view. Imperative and framework-free: OfficeView (React)
 * creates it once, feeds it the replay state with update(), and disposes it on unmount.
 *
 * What to show comes from lib/office-3d.ts (tested); this file only draws it. What the executives say
 * is shown by OfficeView in a speaker strip, not in the scene; names go in with textContent, never as markup.
 *
 * Performance: one shadow-casting light, shared materials, pixel ratio capped (1.5 on phones,
 * 2 elsewhere), no shadows on phones, and with reduced motion nothing moves and a frame is
 * drawn only when something changes.
 */
import * as THREE from "three";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EXEC_DOORS, EXEC_ROLES, MEETING_ROOMS, ROOM_ANGLE, ROOM_SIZE, ROOM_WALL_X, deskPositions, execStatus, inSideMeeting, roomSeats, seatOf, separateBoxes, roomLabelShift, tagSpot, teamStatus, type BubbleState, type Box } from "@/lib/office-3d";

export type SceneDept = { id: string; label: string; members: string[] };
export type SceneExec = { role: string; name: string };
/** What a side meeting shows: its title, and who is speaking now and what they say. */
export type SceneRoom = { id: string; title: string; who: string; line: string };
export type SceneState = {
  walk: number;
  bubbles: Record<string, BubbleState>;
  /** 0..1 while the plan flies to the PM desk, null before. */
  plan: number | null;
  pmLit: boolean;
  /** Desks (department ids) the plan hands work to; once the replay is over the plan fans out to them. */
  teams?: string[];
  finished?: boolean;
};

const ACCENT = 0x5b5fc7;
const DEPT_COLORS = [0x5b5fc7, 0x4f6bed, 0x8764b8, 0x2aa0a4, 0x498205, 0x605e5c, 0xc239b3, 0xe3008c, 0x0078d4, 0x00a3ad, 0xca5010];
const EXEC_COLORS: Record<string, number> = { COO: 0x5b5fc7, CTO: 0x3a3d9e, CMO: 0xc4157a, CFO: 0x3f7a0a };
const VIEW = 27;
/** Where the camera looks when nothing is in focus: the middle of the floor, meeting rooms included. */
const FLOOR_X = 5;
/** Resting look point on tall (phone) stages: shifted towards the glass rooms so they sit at the bottom of the default view. */
const PHONE_X = 9.5;
/** Units across a tall stage: the side desks, their labels and the room glass all fit. */
const PHONE_VIEW = 34;
/** Narrowest stage (px) that shows the short line under each room name. */
const ROOM_SAY_MIN_W = 760;
/** Resting camera angle on wide stages: from the front, turned a little, so the long floor (rooms on the right) runs across the screen. */
const WIDE_ANGLE = Math.PI / 2 - 0.3;
/** Hair colours: executives by role, staff in turn. */
const EXEC_HAIR: Record<string, number> = { COO: 0x3b2a20, CTO: 0x111111, CMO: 0x8a4b22, CFO: 0x5a5a5a };
const STAFF_HAIR = [0x2b1d16, 0x6b3f22, 0x111111, 0xb07a3c, 0x4a3426, 0x8c8c8c];

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

type Figure = { group: THREE.Group; body: THREE.Mesh; halo: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> };
/** Lighter shade of a colour, for the rug of a team area. */
const tint = (c: number, k: number) => new THREE.Color(c).lerp(new THREE.Color(0xffffff), k);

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
  private view = { angle: WIDE_ANGLE, tilt: 1, zoom: 1, moved: false };
  /** Resting camera angle and drift: diagonal on wide stages; on tall (phone) stages the long side of the office runs up the screen. */
  private base = WIDE_ANGLE;
  private sway = 0.35;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private small: boolean;
  private roomLayoutTick = 0;
  private compactZoom = Infinity;
  private crowdedRuns = 0;
  private boardTag: HTMLDivElement | null = null;
  private state: SceneState = { walk: 0, bubbles: {}, plan: null, pmLit: false };
  private execs = new Map<string, { fig: Figure; name: HTMLDivElement; door: THREE.Vector3; seat: THREE.Vector3 }>();
  private staff: { fig: Figure; phase: number; dept: string }[] = [];
  /** False until the shaders are compiled off the main thread (no long task on first paint). */
  private compiled = false;
  private pm?: { pod: THREE.Group; screen: THREE.MeshStandardMaterial; tag: HTMLDivElement; label: string; lit: string };
  private pods = new Map<string, { pod: THREE.Group; screen: THREE.MeshStandardMaterial; tag: HTMLDivElement; tagObj: CSS2DObject }>();
  /** Pixels at the top of the stage covered by the speaker strip: the scene is framed below them. */
  private topInset = 0;
  private bottomInset = 0;
  private token: THREE.Mesh;
  /** One token per team for the fan-out at the end, and when it started (clock seconds; null = not running). */
  private fan: { mesh: THREE.Mesh; to: string }[] = [];
  private fanStart: number | null = null;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private resize: ResizeObserver;
  /** Point the camera looks at (moves to a meeting room when one is in focus), and where it is heading. */
  private look = new THREE.Vector3(3, 0, 0);
  private lookGoal = new THREE.Vector3(3, 0, 0);
  /** Resting look point: the whole floor on wide stages; on tall (phone) stages the open office with the glass rooms along the bottom. */
  private home = new THREE.Vector3(3, 0, 0);
  private rooms = new Map<string, { title: HTMLDivElement; say: HTMLSpanElement; line: HTMLDivElement; names: Map<string, HTMLDivElement>; centre: THREE.Vector3 }>();

  constructor(private host: HTMLElement, depts: SceneDept[], execs: SceneExec[], opts: { still: boolean; pmLitLabel: string; boardRoomLabel: string; rooms?: SceneRoom[] }) {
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

    // A warm wooden floor with plank lines, so the office reads as a room from above.
    const floor = new THREE.Mesh(new RoundedBoxGeometry(56, 0.6, 32, 3, 0.3), new THREE.MeshStandardMaterial({ color: 0xead9bf, roughness: 0.85 }));
    floor.position.set(FLOOR_X, -0.3, 0);
    floor.receiveShadow = true;
    this.scene.add(floor);
    const planks: THREE.Vector3[] = [];
    for (let z = -15.2; z <= 15.2; z += 0.8) planks.push(new THREE.Vector3(-22.6, 0.01, z), new THREE.Vector3(ROOM_WALL_X - 0.4, 0.01, z));
    this.scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(planks), new THREE.LineBasicMaterial({ color: 0xd9c4a3 })));
    // Low outer walls.
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xfaf7f2, roughness: 0.8 });
    for (const [w, d, x, z] of [[56, 0.4, FLOOR_X, -16], [56, 0.4, FLOOR_X, 16], [0.4, 32, -23, 0], [0.4, 32, 33, 0]] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), wallMat);
      m.position.set(x, 0.45, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }

    // Board room: a walled meeting room (low wall with a door gap), a carpet and a light table with an accent edge.
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(6.2, 6.2, 1.1, 64, 1, true, 0.5, Math.PI * 2 - 1.0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }),
    );
    wall.position.y = 0.55;
    wall.castShadow = true;
    this.scene.add(wall);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.07, 6, 96, Math.PI * 2 - 1.0), new THREE.MeshBasicMaterial({ color: ACCENT }));
    // Flat on the floor, its gap facing the door.
    trim.rotation.set(-Math.PI / 2, 0, 0.5 - Math.PI / 2);
    trim.position.y = 1.1;
    this.scene.add(trim);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(5.9, 6.2, 72), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.25 }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;
    this.scene.add(this.ring);
    const carpet = new THREE.Mesh(new THREE.CircleGeometry(6.1, 72), new THREE.MeshStandardMaterial({ color: 0xe4e2fb, roughness: 0.95 }));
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
    const board = this.tag(opts.boardRoomLabel, new THREE.Vector3(-6.2, 2.9, 0));
    board.el.dataset.testid = "office-board-tag";
    this.boardTag = board.el;
    this.scene.add(board.obj);
    this.furnish();
    const away = inSideMeeting();
    this.buildRooms(opts.rooms ?? []);

    // Department desks.
    const deskMat = new THREE.MeshStandardMaterial({ color: 0xf3f3f8, roughness: 0.5 });
    const deskGeo = new RoundedBoxGeometry(3.2, 0.18, 1.3, 2, 0.08);
    const screenGeo = new RoundedBoxGeometry(0.9, 0.55, 0.06, 1, 0.03);
    const rugGeo = new RoundedBoxGeometry(5.0, 0.05, 3.9, 2, 0.6);
    deskPositions(depts.length).forEach((p, i) => {
      const d = depts[i];
      const pod = new THREE.Group();
      pod.position.set(p.x, 0, p.z);
      pod.lookAt(0, 0, 0);
      this.scene.add(pod);
      // Each team area has its own rug colour, so the areas read at a glance.
      const rug = new THREE.Mesh(rugGeo, new THREE.MeshStandardMaterial({ color: tint(DEPT_COLORS[i % DEPT_COLORS.length], 0.72), roughness: 0.9 }));
      rug.position.set(0, 0.02, 0.3);
      rug.receiveShadow = true;
      pod.add(rug);
      const desk = new THREE.Mesh(deskGeo, deskMat);
      desk.position.set(0, 0.85, 0.6);
      desk.castShadow = desk.receiveShadow = true;
      pod.add(desk);
      const screen = new THREE.MeshStandardMaterial({ color: 0x2b2b35, emissive: ACCENT, emissiveIntensity: 0 });
      d.members.forEach((_member, j) => {
        const x = (j - (d.members.length - 1) / 2) * 1.4;
        const s = new THREE.Mesh(screenGeo, screen);
        s.position.set(x, 1.25, 1.0);
        pod.add(s);
        // Someone in a side meeting leaves an empty seat at the desk.
        if (away.has(d.members[j])) return;
        const fig = this.figure(DEPT_COLORS[i % DEPT_COLORS.length], 1.35, STAFF_HAIR[(i * 3 + j) % STAFF_HAIR.length]);
        fig.group.position.set(x, 0, -0.35);
        pod.add(fig.group);
        this.staff.push({ fig, phase: j * 1.7 + i, dept: d.id });
      });
      // The tag sits on the camera side of the team (moved in place()), so on screen it is always below the people.
      const t = this.tag(d.label, new THREE.Vector3(0, 0.4, 1.7));
      pod.add(t.obj);
      this.pods.set(d.id, { pod, screen, tag: t.el, tagObj: t.obj });
      if (d.id === "PM") this.pm = { pod, screen, tag: t.el, label: d.label, lit: opts.pmLitLabel };
    });

    // Executives: avatars with a status dot and their name at their feet.
    for (const ex of execs) {
      if (!(EXEC_ROLES as readonly string[]).includes(ex.role)) continue;
      const fig = this.figure(EXEC_COLORS[ex.role] ?? ACCENT, 1.7, EXEC_HAIR[ex.role]);
      const door = EXEC_DOORS[ex.role];
      const seat = seatOf(ex.role);
      fig.group.position.set(door.x, 0, door.z);
      this.scene.add(fig.group);
      const name = document.createElement("div");
      name.className = "office-name";
      name.dataset.role = ex.role;
      name.dataset.testid = "office-name";
      const dot = document.createElement("span");
      dot.className = "office-dot";
      dot.setAttribute("aria-hidden", "true");
      name.append(dot, document.createTextNode(ex.name));
      const nameObj = new CSS2DObject(name);
      nameObj.position.y = 0;
      fig.group.add(nameObj);
      this.execs.set(ex.role, { fig, name, door: new THREE.Vector3(door.x, 0, door.z), seat: new THREE.Vector3(seat.x, 0, seat.z) });
    }

    this.token = new THREE.Mesh(new THREE.OctahedronGeometry(0.35), new THREE.MeshStandardMaterial({ color: ACCENT, emissive: ACCENT, emissiveIntensity: 0.8 }));
    this.token.visible = false;
    this.scene.add(this.token);

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.fit();
    document.addEventListener("visibilitychange", this.onVisibility);
    // Compile the shaders in parallel (KHR_parallel_shader_compile) before the first frame, instead of
    // in one long blocking task inside the first render.
    const compile = typeof this.renderer.compileAsync === "function" ? this.renderer.compileAsync(this.scene, this.cam) : Promise.resolve();
    compile.catch(() => undefined).then(() => {
      this.compiled = true;
      if (this.disposed) return;
      this.draw();
      if (!this.still && !this.frame) this.loop();
    });
  }

  /** New replay state from React. */
  update(state: SceneState) {
    this.state = state;
    for (const [role, e] of this.execs) {
      const status = execStatus(state.bubbles[role], state.walk);
      e.name.dataset.status = status;
      (e.name.firstElementChild as HTMLElement | null)?.setAttribute("data-status", status);
      e.fig.halo.material.opacity = status === "talking" || status === "thinking" ? 0.9 : 0;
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
    for (const [id, p] of this.pods) p.tag.dataset.status = teamStatus(id, state.pmLit, !!state.finished, state.teams ?? []);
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

  /** Bring a meeting room to the middle of the stage, close up; null goes back to the whole floor. */
  focusRoom(id: string | null) {
    const room = id ? this.rooms.get(id) : null;
    if (!room) return this.resetView();
    this.lookGoal.copy(room.centre);
    this.view.zoom = 2;
    this.view.moved = true;
    this.allRoomTags();
    this.host.dataset.camera = "moved";
    this.host.dataset.focus = id ?? "";
    for (const [rid, r] of this.rooms) {
      r.line.classList.toggle("on", rid === id);
      r.title.classList.toggle("focused", rid === id);
    }
    this.draw();
  }

  /** The current line of each side meeting: the speaker's name tag lights and the line shows over the room. */
  updateRooms(rooms: SceneRoom[]) {
    for (const r of rooms) {
      const room = this.rooms.get(r.id);
      if (!room) continue;
      room.line.textContent = r.line ? `${r.who}: ${r.line}` : "";
      room.say.textContent = r.line ? `${r.who}: ${r.line}` : "";
      for (const [who, el] of room.names) {
        const st = who === r.who ? "talking" : "listening";
        el.dataset.status = st;
        (el.firstElementChild as HTMLElement | null)?.setAttribute("data-status", st);
      }
    }
    if (this.still || !this.frame) this.draw();
  }

  /** Glass meeting rooms along the right-hand wall, each with a table, chairs, a screen and the people in that meeting. */
  private buildRooms(rooms: SceneRoom[]) {
    const glass = new THREE.MeshStandardMaterial({ color: 0xd7e6f7, transparent: true, opacity: 0.25, roughness: 0.1, depthWrite: false });
    const frame = new THREE.MeshStandardMaterial({ color: 0x9aa3b5, roughness: 0.5 });
    const carpetMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.95 });
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xfafaff, roughness: 0.35 });
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x5c5f7a, roughness: 0.6 });
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x23244f, emissive: 0x4f6bed, emissiveIntensity: 0.4, roughness: 0.3 });
    const { w, d } = ROOM_SIZE;
    const H = 1.1;
    MEETING_ROOMS.forEach((room, ri) => {
      // Built in the room's own frame (x along the glass, z towards the back wall), then turned into place.
      const g = new THREE.Group();
      g.position.set(room.x, 0, room.z);
      g.rotation.y = ROOM_ANGLE;
      this.scene.add(g);
      const pane = (len: number, alongX: boolean, x: number, z: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.12, H, alongX ? 0.12 : len), glass);
        m.position.set(x, H / 2, z);
        const top = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.16, 0.1, alongX ? 0.16 : len), frame);
        top.position.set(x, H, z);
        g.add(m, top);
      };
      const front = -d / 2 - 0.3;
      // Front glass with a door gap near one end; glass between rooms.
      const gap = 2;
      const mainLen = w - gap - 1;
      pane(mainLen, true, -w / 2 + mainLen / 2, front);
      pane(1, true, w / 2 - 0.5, front);
      if (ri === 0) pane(d + 0.6, false, w / 2 + 0.3, 0);
      pane(d + 0.6, false, -w / 2 - 0.3, 0);
      const carpet = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.4, d + 0.6), carpetMat);
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.y = 0.02;
      carpet.receiveShadow = true;
      g.add(carpet);
      const table = new THREE.Mesh(new RoundedBoxGeometry(Math.max(4.4, room.people.length * 1.6), 0.2, 2.2, 2, 0.08), tableMat);
      table.position.y = 0.9;
      table.castShadow = table.receiveShadow = true;
      g.add(table);
      const screen = new THREE.Mesh(new RoundedBoxGeometry(3.4, 1.7, 0.1, 2, 0.05), screenMat);
      screen.position.set(0, 1.7, d / 2 + 0.1);
      g.add(screen);
      const names = new Map<string, HTMLDivElement>();
      const centre = new THREE.Vector3(room.x, 0, room.z);
      roomSeats(room, room.people.length).forEach((seat, i) => {
        const who = room.people[i];
        const fig = this.figure(DEPT_COLORS[(ri * 3 + i) % DEPT_COLORS.length], 1.35, STAFF_HAIR[(ri + i * 2) % STAFF_HAIR.length]);
        fig.group.position.set(seat.x, 0, seat.z);
        fig.group.lookAt(centre);
        this.scene.add(fig.group);
        const chair = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.16, 0.9, 2, 0.06), chairMat);
        const out = new THREE.Vector3(seat.x, 0, seat.z).sub(centre).setY(0).normalize().multiplyScalar(0.35);
        chair.position.set(seat.x + out.x, 0.55, seat.z + out.z);
        this.scene.add(chair);
        const name = document.createElement("div");
        name.className = "office-name office-name--room";
        name.dataset.testid = "office-room-person";
        const dot = document.createElement("span");
        dot.className = "office-dot";
        dot.setAttribute("aria-hidden", "true");
        name.append(dot, document.createTextNode(who));
        fig.group.add(new CSS2DObject(name));
        names.set(who, name);
      });
      const info = rooms.find(r => r.id === room.id);
      // Wide stages: at the end of the room, clear of the people. Phones look along the rooms, so the name goes over the glass front instead.
      const title = this.tag(info?.title ?? room.title_en, this.small ? new THREE.Vector3(0, 1.9, -d / 2 - 0.2) : new THREE.Vector3(w / 2 - 1.2, 1.9, 0));
      title.el.classList.add("office-tag--room");
      title.el.dataset.room = room.id;
      // Who is speaking and the start of what they say, under the room name, so every meeting reads at a glance (wide stages).
      const say = document.createElement("span");
      say.className = "office-room-say";
      say.dataset.testid = "office-room-say";
      title.el.append(say);
      g.add(title.obj);
      const lineEl = document.createElement("div");
      lineEl.className = "office-room-line";
      lineEl.dataset.room = room.id;
      const lineObj = new CSS2DObject(lineEl);
      lineObj.position.set(0, 3.4, 0.4);
      g.add(lineObj);
      this.rooms.set(room.id, { title: title.el, say, line: lineEl, names, centre });
    });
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
    if (this.view.zoom > this.compactZoom * 1.15) this.allRoomTags();
    this.moved();
  }

  /** Back to the starting view; the gentle drift resumes. */
  resetView() {
    this.view = { angle: this.driftAngle(), tilt: 1, zoom: 1, moved: false };
    this.lookGoal.copy(this.home);
    this.host.dataset.camera = "auto";
    this.host.dataset.focus = "";
    for (const r of this.rooms.values()) {
      r.line.classList.remove("on");
      r.title.classList.remove("focused");
    }
    this.draw();
  }

  private driftAngle() {
    return this.still ? this.base : this.base + Math.sin(this.clock.getElapsedTime() * 0.08) * this.sway;
  }

  private onVisibility = () => {
    if (document.hidden) { cancelAnimationFrame(this.frame); this.frame = 0; } else if (!this.still) this.loop();
  };

  private loop = () => {
    if (this.disposed || this.still || !this.compiled) { this.frame = 0; return; }
    this.animate(this.clock.getElapsedTime());
    this.draw();
    this.frame = requestAnimationFrame(this.loop);
  };

  /** Ambient motion only (camera drift, walking bob, busy staff); the story itself comes from update(). */
  private animate(T: number) {
    const walking = this.state.walk > 0 && this.state.walk < 1;
    for (const e of this.execs.values()) e.fig.body.position.y = 0.72 + (walking ? Math.abs(Math.sin(T * 9)) * 0.12 : 0);
    // Staff look busy: a small typing bob and a look round now and then; a team that got work from the
    // plan types fast.
    for (const s of this.staff) {
      const working = this.pods.get(s.dept)?.tag.dataset.status === "working";
      s.fig.group.position.y = working ? Math.abs(Math.sin(T * 7 + s.phase)) * 0.09 : Math.abs(Math.sin(T * 2.2 + s.phase)) * 0.04;
      s.fig.group.rotation.y = working ? Math.sin(T * 5 + s.phase) * 0.06 : Math.sin(T * 0.6 + s.phase) * 0.35;
    }
    this.ring.material.opacity = 0.3 + Math.sin(T * 3) * 0.12;
    this.token.rotation.y = T * 3;
    this.stepFan(T);
    if (!this.view.moved) this.view.angle = this.base + Math.sin(T * 0.08) * this.sway;
    this.look.lerp(this.lookGoal, 0.08);
    this.place();
  }

  private place() {
    const { angle, tilt, zoom } = this.view;
    // A high, mostly top-down view (like a floor plan), turned a little so the avatars still read as 3D.
    const across = 26 / Math.sqrt(tilt);
    const L = this.look;
    this.cam.position.set(L.x + Math.cos(angle) * across, 44 * tilt, L.z + Math.sin(angle) * across);
    this.cam.lookAt(L);
    // Team tags go on the side of each desk that faces the camera: below the people on screen, whichever way the office is turned.
    for (const { pod, tagObj } of this.pods.values()) {
      const c = pod.localToWorld(new THREE.Vector3(0, 0, 0.1));
      const spot = tagSpot(c, angle, 2.1);
      tagObj.position.copy(pod.worldToLocal(new THREE.Vector3(spot.x, 0, spot.z))).setY(0.4);
    }
    if (this.cam.zoom !== zoom) {
      this.cam.zoom = zoom;
      this.cam.updateProjectionMatrix();
    }
  }

  private fit() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const aspect = w / h;
    // The short line under each room name needs room beside the open office: on narrower stages only the speaker's tag shows who talks.
    this.host.dataset.roomsay = w >= ROOM_SAY_MIN_W ? "on" : "off";
    this.allRoomTags();
    // Tall stages (phones): look along the long side of the office, so it fills the height and the
    // people come out larger; 29 units across keeps the side desks and their labels inside the stage.
    this.base = aspect < 1 ? 0 : WIDE_ANGLE;
    this.sway = aspect < 1 ? 0.05 : 0.22;
    this.home.set(aspect < 1 ? PHONE_X : FLOOR_X, 0, 0);
    if (!this.host.dataset.focus) this.lookGoal.copy(this.home);
    const view = aspect < 1 ? PHONE_VIEW / aspect : VIEW;
    // The speaker strip covers the top of the stage and the status key its bottom left: frame the office between them.
    const top = Math.min(this.topInset, h * 0.4), bottom = Math.min(this.bottomInset, h * 0.2);
    const perPx = view / Math.max(1, h - top - bottom);
    const half = (view + (top + bottom) * perPx) * aspect / 2;
    Object.assign(this.cam, { left: -half, right: half, top: view / 2 + top * perPx, bottom: -view / 2 - bottom * perPx });
    this.cam.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    if (this.still) this.draw();
  }

  private draw() {
    if (this.disposed || !this.compiled) return;
    if (this.still && !this.view.moved) this.view.angle = this.base;
    if (this.still || !this.frame) this.look.copy(this.lookGoal);
    this.place();
    this.renderer.render(this.scene, this.cam);
    this.labels.render(this.scene, this.cam);
    this.layoutNames();
  }

  /** Set the height of the speaker strip over the top of the stage, and of the status key at its bottom, in pixels. */
  setTopInset(px: number, bottomPx = 0) {
    if (Math.abs(px - this.topInset) < 1 && Math.abs(bottomPx - this.bottomInset) < 1) return;
    this.topInset = px;
    this.bottomInset = bottomPx;
    this.fit();
    this.draw();
  }

  /** Executive names go above desk tags; name tags of seated executives that would overlap are nudged apart. */
  private layoutNames() {
    const names = [...this.execs.values()];
    for (const e of names) e.name.style.zIndex = "50000";
    if (names.length < 2) return;
    const host = this.host.getBoundingClientRect();
    const boxes = names.map(e => {
      const r = e.name.getBoundingClientRect();
      const dy = parseFloat(e.name.style.translate.split(" ")[1] || "0") || 0;
      return { left: r.left - host.left, right: r.right - host.left, top: r.top - host.top - dy, bottom: r.bottom - host.top - dy };
    });
    separateBoxes(boxes, 2, 0).forEach((dy, i) => { names[i].name.style.translate = dy ? `0 ${dy}px` : ""; });
    // The rooms barely move on screen: re-check their labels every few frames, not every frame, to keep frames cheap.
    if (this.still || this.roomLayoutTick++ % 6 === 0) this.layoutRoomLabels(host);
  }

  /**
   * Name tags of people in the rooms that would overlap are nudged apart (like the executives' tags), then each
   * room's name (and the short line under it) goes above the name tags under it and the room names placed before it, inside the stage.
   */
  private layoutRoomLabels(host: DOMRect) {
    const stage = { left: host.left, right: host.right, top: host.top, bottom: host.bottom };
    const people = [...this.rooms.values()].flatMap(room => [...room.names.values()]).filter(n => n.offsetParent !== null);
    const boxes = people.map(n => {
      const r = n.getBoundingClientRect();
      const dy = parseFloat(n.style.translate.split(" ")[1] || "0") || 0;
      return { left: r.left, right: r.right, top: r.top - dy, bottom: r.bottom - dy };
    });
    separateBoxes(boxes, 2, host.top).forEach((dy, i) => { people[i].style.translate = dy ? `0 ${dy}px` : ""; });
    const placed: Box[] = [];
    let crowded = false;
    // Desk names step clear of the executives' name tags and of each other (on medium stages the middle is tight).
    const execNames = [...this.execs.values()].map(e => e.name).filter(n => n.offsetParent !== null).map(n => n.getBoundingClientRect());
    const deskEls = [...this.pods.values()].map(p => p.tag).filter(t => t.offsetParent !== null);
    const desks: Box[] = [];
    // Between the speaker strip and the status key, so a desk name never steps under either.
    const floor = { ...stage, top: stage.top + this.topInset, bottom: stage.bottom - this.bottomInset };
    for (const el of deskEls) {
      const [px, py] = el.style.translate.split(" ").map(v => parseFloat(v) || 0);
      const r = el.getBoundingClientRect();
      const box = { left: r.left - (px || 0), right: r.right - (px || 0), top: r.top - (py || 0), bottom: r.bottom - (py || 0) };
      const { dx, dy } = roomLabelShift(box, [], floor, 2, [...execNames, ...desks]);
      el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
      desks.push({ left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy });
    }
    for (const room of this.rooms.values()) {
      const el = room.title;
      const [px, py] = el.style.translate.split(" ").map(v => parseFloat(v) || 0);
      const r = el.getBoundingClientRect();
      const label = { left: r.left - (px || 0), right: r.right - (px || 0), top: r.top - (py || 0), bottom: r.bottom - (py || 0) };
      // Above its own room's tags; clear of a neighbour's tags, the desk names and the room names placed before it.
      const own = new Set<Element>(room.names.values());
      const others = [...people.filter(n => !own.has(n)).map(n => n.getBoundingClientRect()), ...desks, ...placed];
      const { dx, dy, crowded: tight } = roomLabelShift(label, people.filter(n => own.has(n)).map(n => n.getBoundingClientRect()), stage, 2, others);
      crowded ||= tight;
      el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
      placed.push({ left: label.left + dx, right: label.right + dx, top: label.top + dy, bottom: label.bottom + dy });
    }
    // The board room's name: clear of the desk names and the executives' name tags round it, slid sideways at most its own width.
    if (this.boardTag) {
      const el = this.boardTag;
      const [px, py] = el.style.translate.split(" ").map(v => parseFloat(v) || 0);
      const r = el.getBoundingClientRect();
      const label = { left: r.left - (px || 0), right: r.right - (px || 0), top: r.top - (py || 0), bottom: r.bottom - (py || 0) };
      const { dx, dy, crowded: noSpot } = roomLabelShift(label, [], stage, 2, [...desks, ...execNames]);
      el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
      // No clear spot near the table: leave the name out rather than cover a desk or a person (the ring still marks the room).
      el.style.visibility = noSpot ? "hidden" : "";
    }
    // Too tight to name everyone in the rooms (three checks in a row, so a frame mid-resize does not count): show only who is talking (as on phones) until the stage grows or the camera comes closer.
    this.crowdedRuns = crowded ? this.crowdedRuns + 1 : 0;
    if (this.crowdedRuns >= 3 && this.host.dataset.roomtags !== "talking") {
      this.host.dataset.roomtags = "talking";
      this.compactZoom = this.view.zoom;
      this.roomLayoutTick = 0;
    }
  }

  /** Name everyone in the rooms again; the next room layout hides the listeners if it is still too tight. */
  private allRoomTags() {
    if (this.host.dataset.roomtags === "all") return;
    this.host.dataset.roomtags = "all";
    this.crowdedRuns = 0;
    this.roomLayoutTick = 0;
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

  /** An avatar drawn in code: a body in the person's colour, a round head with hair and eyes, a status ring on the floor. */
  private figure(color: number, scale: number, hair = 0x2b1d16): Figure {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.5, 4, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
    body.position.y = 0.66;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 14), new THREE.MeshStandardMaterial({ color: 0xfbe3cf, roughness: 0.6 }));
    head.position.y = 1.5;
    head.castShadow = true;
    // Hair: the top and back of the head, so from above every avatar has its own colour on top.
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.43, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: hair, roughness: 0.7 }));
    cap.position.set(0, 1.53, -0.04);
    cap.rotation.x = -0.35;
    const eyeGeo = new THREE.SphereGeometry(0.045, 8, 6);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1f1f1f });
    const eyes = [-0.13, 0.13].map(x => {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(x, 1.52, 0.37);
      return eye;
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 32), new THREE.MeshBasicMaterial({ color: 0x13a10e, transparent: true, opacity: 0 }));
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.03;
    group.add(body, head, cap, ...eyes, halo);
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
