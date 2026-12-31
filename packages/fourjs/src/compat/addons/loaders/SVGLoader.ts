import {
  textLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import {
  expandStroke,
  parseSvgDocument,
  type PathCommand,
  type StrokeLineCap,
  type StrokeLineJoin,
} from "@fourjs/geometry";
import { Color, DoubleSide, MeshBasicMaterial } from "../../basic.js";
import { Loader } from "../../file-loader.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { ShapePath, type Shape } from "../../shapes.js";

/** Style metadata attached to each {@link ShapePath} produced by {@link SVGLoader.parse}. */
export interface SVGStrokeStyle {
  strokeColor?: string;
  strokeWidth?: number;
  strokeLineJoin?: StrokeLineJoin;
  strokeLineCap?: StrokeLineCap;
  strokeMiterLimit?: number;
  strokeOpacity?: number;
  fill?: string;
  fillOpacity?: number;
  fillRule?: string;
  stroke?: string;
  opacity?: number;
}

/** Parsed SVG document result matching Three.js r187 `SVGLoader.parse`. */
export interface SVGResult {
  paths: ShapePath[];
  xml: unknown;
}

type XY = { readonly x: number; readonly y: number };

function applyCommands(target: ShapePath, commands: readonly PathCommand[]) {
  let subpathStartX = 0;
  let subpathStartY = 0;
  for (const cmd of commands) {
    switch (cmd.kind) {
      case "move":
        subpathStartX = cmd.x;
        subpathStartY = cmd.y;
        target.moveTo(cmd.x, cmd.y);
        break;
      case "line":
        target.lineTo(cmd.x, cmd.y);
        break;
      case "quadratic":
        target.quadraticCurveTo(cmd.controlX, cmd.controlY, cmd.x, cmd.y);
        break;
      case "cubic":
        target.bezierCurveTo(
          cmd.control1X,
          cmd.control1Y,
          cmd.control2X,
          cmd.control2Y,
          cmd.x,
          cmd.y,
        );
        break;
      case "arc":
        if (!target.currentPath) {
          const sx =
            cmd.centerX +
            Math.cos(cmd.rotation) * cmd.radiusX * Math.cos(cmd.startAngle) -
            Math.sin(cmd.rotation) * cmd.radiusY * Math.sin(cmd.startAngle);
          const sy =
            cmd.centerY +
            Math.sin(cmd.rotation) * cmd.radiusX * Math.cos(cmd.startAngle) +
            Math.cos(cmd.rotation) * cmd.radiusY * Math.sin(cmd.startAngle);
          target.moveTo(sx, sy);
        }
        target.currentPath!.absellipse(
          cmd.centerX,
          cmd.centerY,
          cmd.radiusX,
          cmd.radiusY,
          cmd.startAngle,
          cmd.startAngle + cmd.deltaAngle,
          cmd.deltaAngle < 0,
          cmd.rotation,
        );
        break;
      case "close":
        if (target.currentPath) {
          if (
            target.currentPath.currentPoint.x !== subpathStartX ||
            target.currentPath.currentPoint.y !== subpathStartY
          ) {
            target.lineTo(subpathStartX, subpathStartY);
          }
          target.currentPath.autoClose = true;
        }
        break;
    }
  }
}

function strokeTolerance(width: number, arcDivisions: number): number {
  const divisions = Math.max(2, Math.floor(arcDivisions));
  const halfAngle = Math.PI / (2 * divisions);
  const radius = Math.max(width * 0.5, 1e-4);
  return Math.max(radius * (1 - Math.cos(halfAngle)), 1e-5);
}

function normalizeLineJoin(value?: string): StrokeLineJoin {
  return value === "round" || value === "bevel" ? value : "miter";
}

function normalizeLineCap(value?: string): StrokeLineCap {
  return value === "round" || value === "square" ? value : "butt";
}

function filterPoints(points: readonly XY[], minDistance: number): XY[] {
  if (points.length < 2) return [];
  const minSq = minDistance * minDistance;
  const out: XY[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length; i++) {
    const prev = out[out.length - 1];
    const p = points[i];
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    if (dx * dx + dy * dy >= minSq) out.push({ x: p.x, y: p.y });
  }
  return out;
}

/**
 * Loads SVG documents into compatibility {@link ShapePath}s and stroke meshes
 * using the bounded `@fourjs/geometry` SVG parser and stroke expander.
 */
export class SVGLoader extends Loader<SVGResult> {
  defaultDPI = 90;
  defaultUnit: "px" | "mm" | "cm" | "in" | "pt" | "pc" = "px";

  parse(text: string): SVGResult {
    const doc = parseSvgDocument(text, {
      defaultDPI: this.defaultDPI,
      defaultUnit: this.defaultUnit,
    });
    const paths: ShapePath[] = [];
    for (const entry of doc.paths) {
      const shapePath = new ShapePath();
      applyCommands(shapePath, entry.path.commands);
      const fill = entry.fill ?? "#000000";
      if (fill !== "none" && !fill.startsWith("url(")) {
        try {
          shapePath.color.setStyle(fill);
        } catch {
          // Leave default black color if style syntax is unrecognized.
        }
      }
      shapePath.userData = {
        style: {
          fill: entry.fill ?? "#000000",
          fillOpacity: entry.fillOpacity ?? 1,
          fillRule: entry.path.fillRule === "even-odd" ? "evenodd" : "nonzero",
          stroke: entry.stroke ?? "none",
          strokeOpacity: entry.strokeOpacity ?? 1,
          strokeWidth: entry.strokeStyle.width,
          strokeLineJoin: entry.strokeStyle.lineJoin,
          strokeLineCap: entry.strokeStyle.lineCap,
          strokeMiterLimit: entry.strokeStyle.miterLimit,
          opacity: entry.opacity ?? 1,
        },
      };
      paths.push(shapePath);
    }
    let xml: unknown = null;
    const Parser = (
      globalThis as {
        DOMParser?: new () => {
          parseFromString(
            text: string,
            type: string,
          ): { documentElement: unknown };
        };
      }
    ).DOMParser;
    if (typeof Parser === "function") {
      try {
        xml = new Parser().parseFromString(
          text,
          "image/svg+xml",
        ).documentElement;
      } catch {
        xml = null;
      }
    }
    return { paths, xml };
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<SVGResult> {
    const text = await assets.load(url, textLoader, options);
    return this.parse(text);
  }

  static createShapes(shapePath: ShapePath): Shape[] {
    return shapePath.toShapes(shapePath.userData?.style?.fillRule ?? "nonzero");
  }

  static getStrokeStyle(
    width = 1,
    color = "#000",
    lineJoin: StrokeLineJoin = "miter",
    lineCap: StrokeLineCap = "butt",
    miterLimit = 4,
  ): SVGStrokeStyle {
    return {
      strokeColor: color,
      strokeWidth: width,
      strokeLineJoin: lineJoin,
      strokeLineCap: lineCap,
      strokeMiterLimit: miterLimit,
    };
  }

  static pointsToStroke(
    points: readonly XY[],
    style: SVGStrokeStyle,
    arcDivisions = 12,
    minDistance = 0.001,
  ): BufferGeometry | null {
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const count = SVGLoader.pointsToStrokeWithBuffers(
      points,
      style,
      arcDivisions,
      minDistance,
      vertices,
      normals,
      uvs,
      0,
    );
    if (count === 0) return null;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(vertices), 3),
    );
    geometry.setAttribute(
      "normal",
      new BufferAttribute(new Float32Array(normals), 3),
    );
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    return geometry;
  }

  static pointsToStrokeWithBuffers(
    points: readonly XY[],
    style: SVGStrokeStyle,
    arcDivisions = 12,
    minDistance = 0.001,
    vertices: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    vertexOffset = 0,
  ): number {
    const width = style.strokeWidth ?? 1;
    if (!(width > 0) || !Number.isFinite(width)) return 0;
    const filtered = filterPoints(points, Math.max(0, minDistance));
    if (filtered.length < 2) return 0;
    const first = filtered[0];
    const last = filtered[filtered.length - 1];
    const closed =
      filtered.length > 2 &&
      Math.hypot(last.x - first.x, last.y - first.y) <=
        Math.max(minDistance, 1e-6);
    const polyPoints = closed ? filtered.slice(0, -1) : filtered;
    if (polyPoints.length < 2) return 0;

    const mesh = expandStroke([{ points: polyPoints, closed }], {
      width,
      tolerance: strokeTolerance(width, arcDivisions),
      lineJoin: normalizeLineJoin(style.strokeLineJoin),
      lineCap: normalizeLineCap(style.strokeLineCap),
      miterLimit: Math.max(1, style.strokeMiterLimit ?? 4),
    });
    if (mesh.indices.length === 0) return 0;

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of mesh.positions) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;

    let vCursor = vertexOffset * 3;
    let uvCursor = vertexOffset * 2;
    for (let i = 0; i < mesh.indices.length; i++) {
      const p = mesh.positions[mesh.indices[i]];
      vertices[vCursor] = p.x;
      vertices[vCursor + 1] = p.y;
      vertices[vCursor + 2] = 0;
      normals[vCursor] = 0;
      normals[vCursor + 1] = 0;
      normals[vCursor + 2] = 1;
      vCursor += 3;
      uvs[uvCursor] = (p.x - minX) / spanX;
      uvs[uvCursor + 1] = (p.y - minY) / spanY;
      uvCursor += 2;
    }
    return mesh.indices.length;
  }

  static createFillMaterial(style: SVGStrokeStyle): MeshBasicMaterial {
    const color = new Color();
    if (style.fill && style.fill !== "none" && !style.fill.startsWith("url(")) {
      color.setStyle(style.fill);
    }
    const opacity = (style.opacity ?? 1) * (style.fillOpacity ?? 1);
    return new MeshBasicMaterial({
      color,
      opacity,
      transparent: opacity < 1,
      side: DoubleSide,
      depthWrite: false,
    });
  }

  static createStrokeMaterial(style: SVGStrokeStyle): MeshBasicMaterial {
    const color = new Color();
    const css = style.strokeColor ?? style.stroke;
    if (css && css !== "none" && !css.startsWith("url(")) {
      color.setStyle(css);
    }
    const opacity = (style.opacity ?? 1) * (style.strokeOpacity ?? 1);
    return new MeshBasicMaterial({
      color,
      opacity,
      transparent: opacity < 1,
      side: DoubleSide,
      depthWrite: false,
    });
  }
}
