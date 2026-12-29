import type { Vector2 } from "@fourjs/math";
import { requireNonNegative } from "./numbers.js";
import {
  UIWidget,
  registerTrackedLayoutPrototype,
  type UIWidgetOptions,
} from "./widget.js";

/** Logical pixels or a percentage of the parent content box or grid cell. */
export type LayoutLength = number | `${number}%`;

/** Logical horizontal edges follow the parent panel's reading direction. */
export interface EdgeConstraints {
  /** Offset from the leading edge, before margin. */
  start?: LayoutLength;
  /** Offset from the trailing edge, before margin. */
  end?: LayoutLength;
  /** Offset from the top, before margin. */
  top?: LayoutLength;
  /** Offset from the bottom, before margin. */
  bottom?: LayoutLength;
  /** Requested box width. Opposing edges take precedence. */
  width?: LayoutLength;
  /** Requested box height. Opposing edges take precedence. */
  height?: LayoutLength;
}

type Length = number | { fraction: number };
type ResolvedEdges = { [K in keyof EdgeConstraints]?: Length };
function parse(value: LayoutLength): Length {
  if (typeof value === "number")
    return requireNonNegative("layout", "length", value);
  if (!/^\d+(?:\.\d+)?%$/.test(value))
    throw new RangeError("Expected a percentage.");
  return {
    fraction: requireNonNegative(
      "layout",
      "percentage",
      Number(value.slice(0, -1)) / 100,
    ),
  };
}
function resolve(length: Length | undefined, extent: number): number {
  if (length === undefined) return 0;
  return typeof length === "number"
    ? length
    : requireNonNegative("layout", "size", length.fraction * extent);
}

/** Layout from the backing buffer dimensions using the same pixel ratio as the renderer. */
export function layoutDevicePixels(
  root: UIWidget,
  width: number,
  height: number,
  ratio: number,
): void {
  if (!Number.isFinite(ratio) || ratio <= 0)
    throw new RangeError("Expected a positive finite pixel ratio.");
  const w = requireNonNegative("layout", "width", width / ratio);
  const h = requireNonNegative("layout", "height", height / ratio);
  root.width = w;
  root.height = h;
  root.layout();
}

/** Parent-edge constraints. Percentage lengths contribute zero during intrinsic measurement. */
export class ConstraintPanel extends UIWidget {
  readonly #edges = new WeakMap<UIWidget, ResolvedEdges>();
  #rtl: boolean;
  /** Mirror start/end placement while preserving physical margins. */
  get rtl(): boolean {
    return this.#rtl;
  }
  set rtl(value: boolean) {
    if (value === this.#rtl) return;
    this.#rtl = value;
    this.markUiDirty(true);
  }
  constructor(options: UIWidgetOptions & { rtl?: boolean } = {}) {
    super(options);
    this.#rtl = options.rtl ?? false;
  }
  /** Replace a child's constraints. The record is copied and remains local to this panel. */
  constrain(child: UIWidget, edges: EdgeConstraints): this {
    const record: ResolvedEdges = {};
    for (const key of [
      "start",
      "end",
      "top",
      "bottom",
      "width",
      "height",
    ] as const) {
      const length = edges[key];
      if (length !== undefined) record[key] = parse(length);
    }
    this.#edges.set(child, record);
    this.markUiDirty(true);
    return this;
  }
  /** Compute a minimum cell size from enabled children and fixed offsets. */
  override measureIntrinsic(out: Vector2): void {
    let width = 0,
      height = 0,
      count = 0;
    for (const child of this.children) {
      if (!(child instanceof UIWidget) || !child.enabled) continue;
      count++;
      const c = this.#edges.get(child);
      const w =
        typeof c?.width === "number"
          ? Math.max(child.minWidth, Math.min(child.maxWidth, c.width))
          : child.measuredWidth;
      const h =
        typeof c?.height === "number"
          ? Math.max(child.minHeight, Math.min(child.maxHeight, c.height))
          : child.measuredHeight;
      width = Math.max(
        width,
        w + child.margin.horizontal + resolve(c?.start, 0) + resolve(c?.end, 0),
      );
      height = Math.max(
        height,
        h + child.margin.vertical + resolve(c?.top, 0) + resolve(c?.bottom, 0),
      );
    }
    if (this instanceof GridPanel && count) {
      const rows = Math.ceil(count / this.columns);
      width = width * this.columns + this.gap * (this.columns - 1);
      height = height * rows + this.gap * (rows - 1);
    }
    out.set(width + this.padding.horizontal, height + this.padding.vertical);
  }
  /** Resolve the final cells before arranging nested widgets. */
  override arrange(): void {
    const grid = this instanceof GridPanel;
    const columns = grid ? this.columns : 1,
      gap = grid ? this.gap : 0;
    let count = 0;
    if (grid)
      for (const child of this.children)
        if (child instanceof UIWidget && child.enabled) count++;
    const rows = Math.max(1, Math.ceil(count / columns));
    const w = Math.max(0, this.contentWidth - gap * (columns - 1)) / columns;
    const h = Math.max(0, this.contentHeight - gap * (rows - 1)) / rows;
    let index = 0;
    for (const child of this.children) {
      if (!(child instanceof UIWidget) || !child.enabled) continue;
      const c = this.#edges.get(child);
      const start = resolve(c?.start, w),
        end = resolve(c?.end, w),
        top = resolve(c?.top, h),
        bottom = resolve(c?.bottom, h);
      const margin = child.margin;
      const fillX =
        (c?.start !== undefined && c.end !== undefined) ||
        (grid && c?.width === undefined && child.width === null);
      const fillY =
        (c?.top !== undefined && c.bottom !== undefined) ||
        (grid && c?.height === undefined && child.height === null);
      child.setMeasuredSize(
        fillX
          ? w - start - end - margin.horizontal
          : c?.width === undefined
            ? child.measuredWidth
            : resolve(c.width, w),
        fillY
          ? h - top - bottom - margin.vertical
          : c?.height === undefined
            ? child.measuredHeight
            : resolve(c.height, h),
      );
      const dx = (index % columns) * (w + gap);
      const dy = grid ? Math.floor(index / columns) * (h + gap) : 0;
      const offset =
        c?.start === undefined && c?.end !== undefined
          ? w -
            end -
            child.measuredWidth -
            (this.rtl ? margin.left : margin.right)
          : start + (this.rtl ? margin.right : margin.left);
      child.applyLayout(
        this.padding.left +
          (this.rtl
            ? this.contentWidth - dx - offset - child.measuredWidth
            : dx + offset),
        this.padding.top +
          dy +
          (c?.top === undefined && c?.bottom !== undefined
            ? h - bottom - child.measuredHeight - margin.bottom
            : top + margin.top),
      );
      index++;
    }
  }
}

registerTrackedLayoutPrototype(ConstraintPanel.prototype);

/** Equal columns and rows, packed in scene order. Auto-sized children fill each cell. */
export class GridPanel extends ConstraintPanel {
  /** Number of equal-width columns. */
  readonly columns: number;
  /** Gap between cells in logical pixels. */
  readonly gap: number;
  constructor(
    options: UIWidgetOptions & { columns: number; gap?: number; rtl?: boolean },
  ) {
    super(options);
    if (!Number.isSafeInteger(options.columns) || options.columns < 1)
      throw new RangeError("Expected a positive column count.");
    this.columns = options.columns;
    this.gap = requireNonNegative("grid", "gap", options.gap ?? 0);
  }
}
