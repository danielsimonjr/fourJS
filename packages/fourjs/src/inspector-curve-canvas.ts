import type { ParameterElement } from "./inspector-parameters.js";
import type {
  InspectorCurveChannel,
  InspectorCurvePoint,
} from "./inspector-grade-stages.js";

type Point = { x: number; y: number };
interface Pointer {
  clientX: number;
  clientY: number;
  pointerId: number;
  button: number;
  preventDefault(): void;
}
interface PlotContext {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  arc(x: number, y: number, r: number, a: number, b: number): void;
  fill(): void;
}
interface Canvas extends ParameterElement {
  width: number;
  height: number;
  ownerDocument: ParameterElement["ownerDocument"] & {
    defaultView?: {
      devicePixelRatio: number;
      ResizeObserver?: new (fn: () => void) => {
        observe(target: object): void;
        disconnect(): void;
      };
    };
  };
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  getContext(kind: "2d"): PlotContext | null;
  focus(): void;
}
const colors = {
  rgb: "#e0e0e0",
  red: "#ff4d4d",
  green: "#4dff4d",
  blue: "#4d88ff",
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Mounts the pointer editor when the host provides a 2D canvas. Numeric controls remain usable on other hosts. */
export function mountCurveCanvas(
  host: ParameterElement,
  channel: InspectorCurveChannel,
  read: () => Point[],
  compile: (points: readonly InspectorCurvePoint[]) => (x: number) => number,
  write: (points: Point[]) => void,
) {
  const canvas = host.ownerDocument.createElement("canvas") as Canvas;
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return;
  canvas.setAttribute(
    "aria-label",
    "Edit " + (channel === "rgb" ? "master RGB" : channel) + " curve",
  );
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute(
    "style",
    "display:block;width:100%;height:130px;touch-action:none;cursor:crosshair",
  );
  host.append(canvas);
  let drag: number | undefined,
    selected = -1,
    snapshot: Point[] | undefined;
  const dpr = () => canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
  const width = () => Math.max(1, canvas.width - 38),
    height = () => Math.max(1, canvas.height - 26);
  const px = (x: number) => 28 + x * width(),
    py = (y: number) => 10 + (1 - y) * height();
  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    const w = Math.round(rect.width * dpr()),
      h = Math.round(rect.height * dpr());
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.fillStyle = "#171a20";
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = dpr();
    ctx.strokeStyle = "#48515b";
    ctx.beginPath();
    for (let i = 0; i <= 4; i++) {
      const v = i / 4;
      ctx.moveTo(px(v), py(0));
      ctx.lineTo(px(v), py(1));
      ctx.moveTo(px(0), py(v));
      ctx.lineTo(px(1), py(v));
    }
    ctx.stroke();
    const points = read(),
      sample = compile(points);
    ctx.lineWidth = 2 * dpr();
    ctx.strokeStyle = colors[channel];
    ctx.beginPath();
    ctx.moveTo(px(0), py(sample(0)));
    for (let i = 1; i <= width(); i++)
      ctx.lineTo(px(i / width()), py(sample(i / width())));
    ctx.stroke();
    points.forEach((p, i) => {
      ctx.fillStyle = i === selected ? "#fff" : colors[channel];
      ctx.beginPath();
      ctx.arc(
        px(p.x),
        py(p.y),
        (i === selected ? 5 : 3.5) * dpr(),
        0,
        2 * Math.PI,
      );
      ctx.fill();
    });
  };
  function position(e: Pointer) {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * canvas.width) / r.width,
      y: ((e.clientY - r.top) * canvas.height) / r.height,
    };
  }
  const normalized = (p: Point) => ({
    x: clamp((p.x - 28) / width()),
    y: clamp(1 - (p.y - 10) / height()),
  });
  function hit(p: Point) {
    let radius = 16 * dpr(),
      index = -1;
    read().forEach((k, i) => {
      const d = Math.hypot(p.x - px(k.x), p.y - py(k.y));
      if (d <= radius) {
        radius = d;
        index = i;
      }
    });
    return index;
  }
  const onDown = (e: Pointer) => {
    if (e.button !== 0 || drag !== undefined) return;
    e.preventDefault();
    canvas.focus();
    draw();
    const p = position(e),
      k = normalized(p),
      points = read();
    selected = hit(p);
    snapshot = points;
    if (selected < 0) {
      // Strictly increasing inputs keep interpolation defined even at the canvas edges.
      selected = points.findIndex((point) => point.x === k.x);
      if (selected < 0) {
        const next = [...points, k].sort((a, b) => a.x - b.x);
        selected = next.indexOf(k);
        write(next);
      }
    }
    drag = e.pointerId;
    canvas.setPointerCapture?.(drag);
    draw();
  };
  const onMove = (e: Pointer) => {
    if (drag !== e.pointerId || selected < 0) return;
    const points = read(),
      k = normalized(position(e));
    if (
      selected === 0 ||
      selected === points.length - 1 ||
      points.some((p, i) => i !== selected && p.x === k.x)
    )
      k.x = points[selected].x;
    const next = points
      .map((p, i) => (i === selected ? k : p))
      .sort((a, b) => a.x - b.x);
    selected = next.indexOf(k);
    write(next);
  };
  const onUp = (e: Pointer) => {
    if (drag === e.pointerId) drag = undefined;
  };
  const remove = (i: number) => {
    const points = read();
    if (i <= 0 || i >= points.length - 1) return;
    selected = -1;
    drag = undefined;
    snapshot = undefined;
    write(points.filter((_, j) => i !== j));
  };
  const onKey = (e: { key: string; preventDefault(): void }) => {
    if (e.key === "Escape" && snapshot) {
      e.preventDefault();
      const restored = snapshot;
      selected = -1;
      drag = undefined;
      snapshot = undefined;
      write(restored);
    }
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      selected > 0 &&
      selected < read().length - 1
    ) {
      e.preventDefault();
      remove(selected);
    }
  };
  const clear = () => {
    selected = -1;
    drag = undefined;
    snapshot = undefined;
    draw();
  };
  const handlers: [string, (event: never) => void][] = [
    ["pointerdown", onDown],
    ["pointermove", onMove],
    ["pointerup", onUp],
    ["pointercancel", onUp],
    ["dblclick", (e: Pointer) => remove(hit(position(e)))],
    ["keydown", onKey],
    ["blur", clear],
  ];
  for (const [name, fn] of handlers)
    canvas.addEventListener(name, fn as () => void);
  const Observer = canvas.ownerDocument.defaultView?.ResizeObserver;
  const observer = Observer && new Observer(draw);
  observer?.observe(canvas);
  draw();
  return {
    draw,
    dispose() {
      observer?.disconnect();
      for (const [name, fn] of handlers)
        canvas.removeEventListener(name, fn as () => void);
      canvas.remove();
    },
  };
}
