import {
  forEachShaderNodeReference,
  type ShaderGraph,
} from "@fourjs/materials";
import type { ParameterElement } from "./inspector-parameters.js";

interface PointerSample {
  pointerId: number;
  clientX: number;
  clientY: number;
}
interface DrawingContext {
  fillStyle: string;
  strokeStyle: string;
  font: string;
  lineWidth: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  bezierCurveTo(
    a: number,
    b: number,
    c: number,
    d: number,
    x: number,
    y: number,
  ): void;
  stroke(): void;
}
interface Canvas extends ParameterElement {
  width: number;
  height: number;
  getContext?(kind: "2d"): DrawingContext | null;
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  setPointerCapture?(pointer: number): void;
}
interface Card {
  x: number;
  y: number;
  inputs: number[];
  title: string;
}
const width = 128,
  height = 34,
  padding = 12,
  column = 183,
  row = 52;
function layout(graph: ShaderGraph): Card[] {
  const cards: Card[] = [],
    depths: number[] = [],
    counts: number[] = [];
  for (const [id, node] of graph.nodes.entries()) {
    const inputs: number[] = [];
    let depth = 0;
    forEachShaderNodeReference(node, (source) => {
      inputs.push(source);
      depth = Math.max(depth, depths[source] + 1);
    });
    const index = counts[depth] ?? 0;
    counts[depth] = index + 1;
    depths.push(depth);
    cards.push({
      x: padding + depth * column,
      y: padding + index * row,
      inputs,
      title: `${id} · ${"op" in node ? node.op : node.kind}`,
    });
  }
  return cards;
}

/** Draws native graph connections in dependency order. The DOM node controls provide keyboard equivalents. */
export class InspectorGraphCanvas {
  readonly #canvas: Canvas;
  readonly #ctx: DrawingContext | null;
  #graph?: ShaderGraph;
  #cards: Card[] = [];
  #selected = 0;
  #x = 0;
  #y = 0;
  #maxX = 0;
  #maxY = 0;
  #pointer?: {
    id: number;
    x: number;
    y: number;
    originX: number;
    originY: number;
    moved: boolean;
  };
  constructor(
    host: ParameterElement,
    private readonly select: (node: number) => void,
  ) {
    this.#canvas = host.ownerDocument.createElement("canvas") as Canvas;
    this.#ctx = this.#canvas.getContext?.("2d") ?? null;
    if (!this.#ctx) return;
    this.#canvas.width = 640;
    this.#canvas.height = 220;
    this.#canvas.setAttribute("role", "img");
    this.#canvas.setAttribute("aria-label", "Shader graph connections");
    this.#canvas.setAttribute(
      "style",
      "max-width:100%;height:auto;touch-action:none",
    );
    host.append(this.#canvas);
    this.#canvas.addEventListener("pointerdown", this.#down);
    this.#canvas.addEventListener("pointermove", this.#move);
    this.#canvas.addEventListener("pointerup", this.#up);
    this.#canvas.addEventListener("pointercancel", this.#cancel);
    this.#canvas.addEventListener("lostpointercapture", this.#cancel);
  }
  show(graph: ShaderGraph | undefined, selected = 0): void {
    if (!this.#ctx) return;
    if (graph !== this.#graph) {
      this.#cards = graph ? layout(graph) : [];
      this.#graph = graph;
      this.#maxX = 0;
      this.#maxY = 0;
      for (const card of this.#cards) {
        this.#maxX = Math.max(
          this.#maxX,
          card.x + width + padding - this.#canvas.width,
        );
        this.#maxY = Math.max(
          this.#maxY,
          card.y + height + padding - this.#canvas.height,
        );
      }
      this.#x = Math.min(this.#x, this.#maxX);
      this.#y = Math.min(this.#y, this.#maxY);
    }
    this.#selected = selected;
    const card = this.#cards[selected];
    if (card) {
      if (card.x < this.#x || card.x + width > this.#x + this.#canvas.width)
        this.#x = Math.min(this.#maxX, card.x - padding);
      if (card.y < this.#y || card.y + height > this.#y + this.#canvas.height)
        this.#y = Math.min(this.#maxY, card.y - padding);
    }
    this.#draw();
  }
  #draw(): void {
    const ctx = this.#ctx!;
    const w = this.#canvas.width,
      h = this.#canvas.height;
    ctx.fillStyle = "#17212a";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#8da5b5";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const target of this.#cards) {
      const x = target.x - this.#x,
        y = target.y + height / 2 - this.#y;
      if (x + width < 0 || x > w || y + height < 0 || y - height > h) continue;
      for (const sourceId of target.inputs) {
        const source = this.#cards[sourceId],
          sx = source.x + width - this.#x,
          sy = source.y + height / 2 - this.#y;
        const mid = (sx + x) / 2;
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(mid, sy, mid, y, x, y);
      }
    }
    ctx.stroke();
    ctx.font = "14px system-ui";
    for (const [id, card] of this.#cards.entries()) {
      const x = card.x - this.#x,
        y = card.y - this.#y;
      if (x + width < 0 || x > w || y + height < 0 || y > h) continue;
      ctx.fillStyle = id === this.#selected ? "#325363" : "#243342";
      ctx.fillRect(x, y, width, height);
      ctx.strokeStyle = id === this.#selected ? "#a9e5df" : "#728694";
      ctx.strokeRect(x, y, width, height);
      ctx.fillStyle = "#f0f5f7";
      ctx.fillText(card.title, x + 8, y + 22, width - 16);
    }
  }
  #point(e: PointerSample) {
    const b = this.#canvas.getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0) return;
    return {
      x: ((e.clientX - b.left) * this.#canvas.width) / b.width,
      y: ((e.clientY - b.top) * this.#canvas.height) / b.height,
    };
  }
  readonly #down = (event?: unknown) => {
    const e = event as PointerSample,
      p = this.#point(e);
    if (!p || this.#pointer) return;
    this.#pointer = {
      id: e.pointerId,
      ...p,
      originX: this.#x,
      originY: this.#y,
      moved: false,
    };
    this.#canvas.setPointerCapture?.(e.pointerId);
  };
  readonly #move = (event?: unknown) => {
    const e = event as PointerSample,
      drag = this.#pointer;
    if (!drag || drag.id !== e.pointerId) return;
    const p = this.#point(e);
    if (!p) return;
    const dx = p.x - drag.x,
      dy = p.y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    this.#x = Math.min(this.#maxX, Math.max(0, drag.originX - dx));
    this.#y = Math.min(this.#maxY, Math.max(0, drag.originY - dy));
    this.#draw();
  };
  readonly #up = (event?: unknown) => {
    const e = event as PointerSample,
      drag = this.#pointer;
    if (!drag || drag.id !== e.pointerId) return;
    this.#move(e);
    this.#pointer = undefined;
    const p = this.#point(e);
    if (!p || drag.moved) return;
    const x = this.#x + p.x,
      y = this.#y + p.y;
    const id = this.#cards.findIndex(
      (c) => x >= c.x && x <= c.x + width && y >= c.y && y <= c.y + height,
    );
    if (id >= 0) this.select(id);
  };
  readonly #cancel = (event?: unknown) => {
    if (this.#pointer?.id === (event as PointerSample).pointerId)
      this.#pointer = undefined;
  };
  dispose(): void {
    this.#canvas.removeEventListener("pointerdown", this.#down);
    this.#canvas.removeEventListener("pointermove", this.#move);
    this.#canvas.removeEventListener("pointerup", this.#up);
    this.#canvas.removeEventListener("pointercancel", this.#cancel);
    this.#canvas.removeEventListener("lostpointercapture", this.#cancel);
    this.#canvas.remove();
  }
}
