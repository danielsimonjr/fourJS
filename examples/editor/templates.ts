import { object, type Project } from "./project.js";
import { initialSettings, type Vec, type Item } from "./types.js";
import { keyed } from "./motion.js";

function turn(item: Item, seconds: number) {
  const spin = keyed({ ...keyed(item, 0), rotation: [0, 360, 0] }, seconds);
  return { ...spin, rotation: item.rotation };
}
function gallery(): Project {
  const items: Item[] = [];
  for (const [i, material] of (
    ["physical", "standard", "phong", "toon", "normal", "basic"] as const
  ).entries()) {
    const item = object(
      "Sphere",
      [1.6 * ((i % 3) - 1), i < 3 ? 2.15 : 0.65, 0],
      "#cf6951",
      0.19,
      0.45,
    );
    items.push({ ...item, name: material, material });
  }
  return {
    items,
    name: "Material gallery",
    settings: { ...initialSettings, environment: "room" },
  };
}
function particles(): Project {
  const stars = object("Mesh", [0, 1.25, 0], "#efdbff");
  const positions: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < 5000; i++) {
    const t = i * 0.017;
    const r = 2.5 * Math.sqrt(i / 5000);
    const angle = r * 3.8 + (i * Math.PI) / 2 + 0.18 * Math.sin(t * 97);
    positions.push(
      r * Math.cos(angle),
      0.26 * Math.cos(t * 43),
      r * Math.sin(angle),
    );
    colors.push(0.8 + 0.2 * Math.sin(t), 0.6 + 0.3 * Math.cos(t), 1);
  }
  stars.mesh = { positions, colors, mode: "points" };
  stars.name = "Galaxy";
  return {
    name: "Particles",
    items: [turn(stars, 12)],
    settings: {
      ...initialSettings,
      background: "#151131",
      duration: 12,
      helpers: false,
    },
  };
}
function camera(): Project {
  const lens = object("Perspective Camera", [0, 1.2, 6]);
  const slide = keyed(
    { ...keyed(lens, 0), position: [1.1, 1.55, 4.2], rotation: [-5, 13, 0] },
    3,
  );
  const model = object("Torus Knot", [0, 1.2, 0], "#e96236", 0.18, 0.42);
  const items = [
    turn(model, 6),
    {
      ...lens,
      keyframes: keyed({ ...lens, keyframes: slide.keyframes }, 6).keyframes,
    },
  ];
  return {
    name: "Camera move",
    items,
    settings: { ...initialSettings, cameraId: lens.id, duration: 6 },
  };
}
function interactive(): Project {
  const beacon = object("Icosahedron", [0, 1.25, 0], "#619aff");
  beacon.name = "Click to reverse";
  beacon.scripts = [
    {
      name: "Reverse spin",
      source: `let speed = 1;
function pointerdown() { speed *= -1; }
function update(event) {
  this.rotation.y += speed * event.delta * 0.001;
  this.rotation.x += speed * event.delta * 0.0004;
}`,
    },
  ];
  return { name: "Interactive spin", items: [beacon] };
}

// The following scripts remain editable project data. They only run after Play and consent.
const steering = `const pulse = scene.getObjectByName("Pulse");
let left = false, right = false;
const clamp = x => Math.max(-1.97, Math.min(1.97, x));

function keydown(event) {
  if (event.code === "ArrowLeft" || event.code === "KeyA") left = true;
  if (event.code === "ArrowRight" || event.code === "KeyD") right = true;
  if (event.code === "Space" && !event.repeat) pulse.dispatchEvent({type: "serve"});
  if (event.code === "KeyR" && !event.repeat) pulse.dispatchEvent({type: "reset"});
}

function keyup(event) {
  if (event.code === "ArrowLeft" || event.code === "KeyA") left = false;
  if (event.code === "ArrowRight" || event.code === "KeyD") right = false;
}

function blur() { left = right = false; }

function pointermove(event) {
  this.position.x = clamp((event.nx - 0.5) * 8.4 * event.width / event.height);
}

function pointerdown(event) {
  pointermove.call(this, event);
  pulse.dispatchEvent({type: "serve"});
}

function update(event) {
  const direction = Number(right) - Number(left);
  this.position.x = clamp(this.position.x + direction * Math.min(event.delta, 100) * 0.006);
}`;

const rally = `const rival = find("Rival");
const orbit = find("Orbit");
const boost = find("Double");
let bonus = false;

function resetBoard() {
  rival.position.x = 0;
}

function board(dt, lastY) {
  find("Goal").visible = false;
  orbit.position.x = 1.67 * Math.sin(clock * 1.6);
  if (lastY * p.y <= 0 && Math.abs(orbit.position.x - p.x) < 0.43) bonus = true;
  boost.visible = bonus;
  boost.position.x = p.x;
  boost.position.y = p.y;
  const target = p.x + Math.sin(clock * 4) * 0.38;
  rival.position.x += Math.max(-dt * 2.5, Math.min(dt * 2.5, target - rival.position.x));
  rival.position.x = Math.max(-1.97, Math.min(1.97, rival.position.x));
  if (dy > 0 && lastY < 2.41 && p.y >= 2.41) bounce(rival, -1);
  if (Math.abs(p.y) > 3) {
    const points = bonus ? 2 : 1;
    if (p.y > 0) score += points;
    else misses += points;
    finish(score >= 5, misses >= 5);
  }
}

function indicators() {
  find("Goal").visible = true;
  bonus = boost.visible = false;
  for (let i = 0; i < 5; i++) {
    find("Mint " + i).visible = i < score;
    find("Coral " + i).visible = i < misses;
  }
}`;

const cascade = `const gems = Array.from({length: 24}, (_, i) => find("Gem " + i));

function resetBoard() {
  for (const gem of gems) gem.visible = true;
}

function clear(i) {
  if (!gems[i].visible) return;
  gems[i].visible = false;
  score++;
}

function board(dt, lastY) {
  if (p.y > 2.93) { p.y = 2.93; dy = -Math.abs(dy); }
  if (p.y < -3) {
    misses++;
    finish(false, misses >= 3);
    return;
  }
  for (const [i, gem] of gems.entries()) {
    if (!gem.visible) continue;
    const x = p.x - gem.position.x, y = p.y - gem.position.y;
    if (Math.abs(x) >= 0.465 || Math.abs(y) >= 0.32) continue;
    // Gold gems also clear their two neighbors.
    clear(i);
    if (i % 6 === 2 + Math.floor(i / 6) % 2) {
      clear(i - 1);
      clear(i + 1);
    }
    if (Math.abs(x) - 0.465 > Math.abs(y) - 0.32) dx = (x < 0 ? -1 : 1) * Math.abs(dx);
    else dy = (y < 0 ? -1 : 1) * Math.abs(dy);
    if (score === gems.length) finish(true, false);
    break;
  }
}

function indicators() {
  for (let i = 0; i < 3; i++) find("Life " + i).visible = i < 3 - misses;
}`;

function playfield(gems: boolean) {
  return `const find = name => scene.getObjectByName(name);
const paddle = find("Glider");
const p = this.position;
let clock = 0, dx = 0, dy = 0, score = 0, misses = 0;
let moving = false, over = false;

${gems ? cascade : rally}

function finish(win, loss) {
  moving = false;
  over = win || loss;
  find("Pulse").visible = !over;
  find("Serve").visible = !over;
  find("Win").visible = win;
  find("Loss").visible = loss;
  indicators();
}

function reset() {
  score = misses = clock = 0;
  resetBoard();
  finish(false, false);
}

this.addEventListener("reset", reset);
this.addEventListener("serve", () => {
  if (moving) return;
  if (over) reset();
  p.x = paddle.position.x;
  p.y = -2.4;
  dx = (score + misses) % 2 ? -1.42 : 1.42;
  dy = 3.05;
  moving = true;
  find("Serve").visible = false;
});

function init() { reset(); }

function bounce(bat, direction) {
  const offset = p.x - bat.position.x;
  if (Math.abs(offset) > 0.79) return;
  dx = offset * 3.85 + dx * 0.24;
  dy = direction * Math.min(5.7, Math.abs(dy) + 0.13);
  p.y = -direction * 2.4;
}

function update(event) {
  // Short substeps preserve paddle contacts even on slower displays.
  let remaining = Math.min(event.delta, 100) / 1000;
  if (!moving) {
    p.x = paddle.position.x;
    p.y = -2.4;
    return;
  }
  while (remaining > 0 && moving) {
    const dt = Math.min(remaining, 1 / 120);
    remaining -= dt;
    clock += dt;
    const lastY = p.y;
    p.x += dx * dt;
    p.y += dy * dt;
    if (Math.abs(p.x) > 2.52) {
      p.x = Math.sign(p.x) * 2.52;
      dx *= -1;
    }
    if (dy < 0 && lastY > -2.41 && p.y <= -2.41) bounce(paddle, 1);
    board(dt, lastY);
  }
}`;
}

function arcade(gems: boolean): Project {
  const name = gems ? "Prism garden" : "Orbit relay";
  const items: Item[] = [];
  const mint = "#60eed1",
    coral = "#ff6d89",
    honey = "#ffcb52",
    white = "#f8f6ff";
  const field = gems ? "#241650" : "#102547";
  const wall = gems ? "#7655cb" : "#38649e";
  function add(
    kind: Item["kind"],
    label: string,
    position: Vec,
    color: string,
    geometry: Item["geometry"],
    lit = false,
  ) {
    const it = object(kind, position, color, 0.32, 0.08);
    it.name = label;
    it.geometry = geometry;
    if (!lit) it.material = "basic";
    items.push(it);
    return it;
  }
  function box(
    label: string,
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    z = -0.25,
  ) {
    return add("Box", label, [x, y, z], color, { width, height, depth: 0.08 });
  }
  function label(
    id: string,
    text: string,
    y: number,
    size: number,
    color = white,
  ) {
    return add("Text", id, [0, y, 0.34], color, {
      text,
      size,
      depth: 0.025,
      curveSegments: 2,
    });
  }
  function paddle(id: string, y: number, color: string) {
    const it = add(
      "Capsule",
      id,
      [0, y, 0.08],
      color,
      { height: 1.1, radius: 0.14 },
      true,
    );
    it.emissive = color;
    it.surface = { emissiveIntensity: 0.46 };
    it.rotation[2] = 90;
    return it;
  }
  function pip(id: string, x: number, y: number, color: string, on: boolean) {
    add("Ring", id + " socket", [x, y, -0.05], wall, {
      innerRadius: 0.08,
      outerRadius: 0.108,
    });
    add("Circle", id, [x, y, 0.05], color, { radius: 0.072 }).visible = on;
  }
  const player = paddle("Glider", -2.66, mint);
  player.scripts = [{ name: "Steer and launch", source: steering }];
  const pulse = add(
    "Sphere",
    "Pulse",
    [0, -2.4, 0.12],
    white,
    { radius: 0.115 },
    true,
  );
  pulse.emissive = white;
  pulse.surface = { emissiveIntensity: 0.85 };
  pulse.scripts = [
    {
      name: gems ? "Crystal cascades" : "Double-point gate",
      source: playfield(gems),
    },
  ];
  box("Court", 0, 0, 5.4, 6.18, field, -0.45);
  for (const side of [-1, 1]) {
    box("Side rail " + side, 2.69 * side, 0, 0.068, 6.22, wall);
    box("End rail " + side, 0, 3.08 * side, 5.42, 0.036, wall);
    for (const end of [-1, 1]) {
      box(
        "Corner " + side + " " + end,
        2.69 * side,
        2.87 * end,
        0.07,
        0.42,
        end === 1 ? coral : mint,
        -0.14,
      );
    }
  }
  if (gems) {
    const rowColors = ["#37cbc9", "#8d6aff", "#f05894", "#ff8052"];
    for (let i = 0; i < 24; i++) {
      const row = Math.floor(i / 6),
        col = i % 6;
      const catalyst = col === 2 + (row % 2);
      const it = add(
        catalyst ? "Icosahedron" : "Dodecahedron",
        "Gem " + i,
        [(col - 2.5) * 0.84, 0.45 + row * 0.62, 0.08],
        catalyst ? honey : rowColors[row],
        { radius: 0.348 },
        true,
      );
      it.scale[1] = 0.68;
      it.rotation = [-12, 8 * col, 0];
    }
    for (let i = 0; i < 3; i++)
      pip("Life " + i, (i - 1) * 0.32, 2.82, mint, true);
  } else {
    paddle("Rival", 2.66, coral);
    for (let i = 0; i < 5; i++) {
      pip("Mint " + i, (i - 2) * 0.31, -3.37, mint, false);
      pip("Coral " + i, (i - 2) * 0.31, 3.37, coral, false);
    }
    for (let i = -7; i <= 7; i++)
      box("Dash " + i, i * 0.34, 0, 0.18, 0.027, wall);
    add("Ring", "Orbit", [0, 0, -0.03], honey, {
      innerRadius: 0.4,
      outerRadius: 0.452,
    });
    add("Ring", "Double", [0, 0, 0.25], honey, {
      innerRadius: 0.15,
      outerRadius: 0.19,
    }).visible = false;
  }
  label("Title", name.toUpperCase(), 3.77, 0.39);
  label("Serve", "TAP OR SPACE TO SERVE", -1.33, 0.205, mint);
  label("Win", "YOU WIN  /  TAP FOR MORE", -1.33, 0.215, honey).visible = false;
  label("Loss", "TRY AGAIN  /  TAP TO RESET", -1.33, 0.205, coral).visible =
    false;
  label("Controls", "ARROWS OR DRAG    /    R RESET", -3.8, 0.19);
  label(
    "Goal",
    gems ? "GOLD CLEARS NEIGHBORS" : "GOLD GATE SCORES DOUBLE",
    gems ? 3.32 : -0.75,
    0.16,
    honey,
  );
  const lens = object("Orthographic Camera", [0, 0, 12]);
  lens.name = "Court camera";
  lens.camera = { size: 8.4 };
  items.push(lens);
  return {
    name,
    items,
    settings: {
      ...initialSettings,
      background: gems ? "#100c2e" : "#07152b",
      shadows: false,
      helpers: false,
      cameraId: lens.id,
      duration: 600,
    },
  };
}

/** Editable starter projects for lighting, animation, scripting and points. */
export const templates: [string, () => Project][] = [
  ["Camera move", camera],
  ["Material gallery", gallery],
  ["Particles", particles],
  ["Interactive spin", interactive],
  ["Orbit relay", () => arcade(false)],
  ["Prism garden", () => arcade(true)],
];
