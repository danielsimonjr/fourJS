/**
 * The page `tests/browser/backends-svg.spec.ts` drives — the SVG backend
 * (`@fourjs/render-svg`, §62) against a real `<svg>` element. Bundled by the
 * spec with Vite's JavaScript API; not an example and not served.
 *
 * `fourSvgProbe(planes)` renders `planes` unit planes (two triangles each) on a
 * fresh `<svg>` twice, and reports the element counts and `outerHTML` of both
 * runs.
 */

import { bakeSvgFillTexture, createSvgSolidPaintMaterial } from "fourJS";
import {
  parseSvgDocument,
  samplePathContours,
  expandStroke,
  planeGeometry,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { SvgRenderer } from "@fourjs/render-svg";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import { replayCanvas, type CanvasCommand } from "./canvas-commands.js";
import recording from "./recorded/backends-svg-page.json" with { type: "json" };

const recorded = recordedPage(recording);

interface ReferencePath {
  fill: string;
  strokeWidth: number;
  points: [number, number][];
}

interface ReferenceStroke {
  width: number;
  lineCap: string;
  lineJoin: string;
  miterLimit: number;
  min: [number, number];
  max: [number, number];
}

interface ReferenceFill {
  width: number;
  height: number;
  /** What r187 drew on its gradient canvas. */
  commands: CanvasCommand[];
  matrix: number[];
}

interface Run {
  readonly elementCount: number;
  readonly outerHTML: string;
}

interface Probe {
  readonly runs: readonly [Run, Run];
  readonly polygons: number;
  readonly rects: number;
}

declare global {
  interface Window {
    compareSvgUnits(): boolean;
    compareSvgSolidPaint(): boolean;
    compareSvgRoundedRects(): boolean;
    compareSvgUses(): boolean;
    compareSvgGradientBake(): boolean;
    compareSvgGradientImport(): boolean;
    compareSvgStrokeImport(): boolean[];
    fourSvgProbe?: (planes: number) => Promise<Probe>;
  }
}

async function once(
  planes: number,
): Promise<Run & { polygons: number; rects: number }> {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  document.body.appendChild(svg);
  const renderer = new SvgRenderer();
  await renderer.initialize({ canvas: svg });
  renderer.resize(320, 240);
  const scene = new Scene();
  for (let i = 0; i < planes; i += 1) {
    const mesh = new Mesh(
      planeGeometry({ width: 2, height: 2 }),
      new UnlitMaterial({ color: [1, 0.25 * (i % 4), 0, 1] }),
    );
    mesh.position.set(-6 + i * 3, i % 2 === 0 ? 1 : -1, 0);
    scene.add(mesh);
  }
  const camera = new OrthographicCamera({
    left: -8,
    right: 8,
    bottom: -6,
    top: 6,
  });
  camera.transform.position.set(0, 0, 20);
  camera.updateProjectionMatrix();
  scene.add(camera);
  resolveWorldTransforms(scene);
  const view = createFullscreenViewport(camera);
  view.clearColor = [0, 0, 0, 1];
  renderer.render(scene, [view]);
  const result = {
    elementCount: svg.children.length,
    outerHTML: svg.outerHTML,
    polygons: svg.querySelectorAll("polygon").length,
    rects: svg.querySelectorAll("rect").length,
  };
  renderer.dispose();
  svg.remove();
  return result;
}

window.fourSvgProbe = async (planes: number): Promise<Probe> => {
  const a = await once(planes);
  const b = await once(planes);
  return { runs: [a, b], polygons: a.polygons, rects: a.rects };
};
document.body.dataset["svgReady"] = "1";

window.compareSvgStrokeImport = () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" stroke="red" stroke-width="9" style="stroke-width:2px;stroke-linecap:square" stroke-linecap="butt" stroke-linejoin="bevel" stroke-miterlimit="3"><defs><style>.first,.other{stroke-width:5px;stroke-linecap:butt}.second{stroke-width:7px}#upper{stroke-width:4px}</style></defs><g transform="scale(4,1)"><line id="upper" class="second first" x1="1" y1="2" x2="4" y2="2"/><g transform="scale(-2,2)" stroke-width="1px" style="stroke-width:.2in"><line x2="4" class="other" stroke-linejoin="bevel" style="stroke-linecap:butt;stroke-linejoin:miter"/></g></g></svg>';
  const native = parseSvgDocument(svg).paths;
  const reference: ReferenceStroke[] = recorded("strokes");
  return reference.map((source, i) => {
    const { path, strokeStyle: style } = native[i];
    const a = expandStroke(path.polylines(0.01), {
      ...style,
      tolerance: 0.01,
    }).positions;
    return (
      style.width === source.width &&
      style.lineCap === source.lineCap &&
      style.lineJoin === source.lineJoin &&
      style.miterLimit === source.miterLimit &&
      Math.abs(Math.min(...a.map((p) => p.x)) - source.min[0]) < 1e-5 &&
      Math.abs(Math.max(...a.map((p) => p.x)) - source.max[0]) < 1e-5 &&
      Math.abs(Math.min(...a.map((p) => p.y)) - source.min[1]) < 1e-5 &&
      Math.abs(Math.max(...a.map((p) => p.y)) - source.max[1]) < 1e-5
    );
  });
};

window.compareSvgGradientImport = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
    <rect fill="url(#rad)" width="4" height="8"/><defs>
    <radialGradient id="rad" xlink:href="#line" cx="30%" fx=".1" spreadMethod="repeat"/>
    <linearGradient id="line" x1="-1in" x2="75%" gradientUnits="userSpaceOnUse" gradientTransform="translate(3 5) scale(2)">
      <stop offset="1" stop-color="blue"/><stop offset=".2" style="stop-color:red;stop-opacity:.5"/>
    </linearGradient></defs></svg>`;
  const native = parseSvgDocument(svg);
  const oracle = recorded("gradients");
  return (
    [...native.gradients].every(([id, g]) => {
      const ref = oracle[id];
      return Object.entries(g).every(([key, value]) =>
        key === "gradientTransform"
          ? Array.from(g.gradientTransform!.elements).every(
              (v, i) => v === ref.gradientTransform[i],
            )
          : JSON.stringify(value) === JSON.stringify(ref[key]),
      );
    }) && native.gradients.size === Object.keys(oracle).length
  );
};

window.compareSvgGradientBake = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><defs>
 <linearGradient id="a" x2="80%" gradientTransform="skewY(24)" spreadMethod="repeat"><stop stop-color="blue"/><stop offset="1" stop-color="red" stop-opacity=".5"/></linearGradient>
 <radialGradient id="b" href="#a" fx=".3" fy=".45" spreadMethod="reflect" gradientTransform="translate(.1 -.1)"/>
 </defs><g transform="translate(15 3) scale(2 3)"><rect width="8" height="5" fill="url(#a)"/><rect x="2" width="4" height="3" fill="url(#b)"/></g></svg>`;
  const native = parseSvgDocument(svg);
  const reference: ReferenceFill[] = recorded("gradient fills");
  return reference.every((map, i) => {
    const { texture, matrix } = bakeSvgFillTexture(native, native.paths[i])!;
    const pixels = replayCanvas(map.width, map.height, map.commands);
    const ok =
      texture.width === map.width &&
      texture.height === map.height &&
      texture.source.data!.every((v, j) => v === pixels[j]) &&
      Array.from(matrix.elements).every(
        (n, j) => Math.abs(n - map.matrix[j]) < 1e-5,
      );
    texture.dispose();
    return ok;
  });
};

window.compareSvgUses = () => {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
 <g transform="translate(7 3)"><use href="#badge" transform="scale(2 3)" x=".2in" y="4" fill="blue"/>
 <use xlink:href="#badge" x="5" fill="green"/></g>
 <defs><g id="badge"><use href="#art" y="2"/></g><symbol id="art"><g transform="translate(1 4)">
 <path d="M1 2L7 4L3 9Z"/><line x2="3" fill="red"/></g></symbol></defs></svg>`;
  const actual = parseSvgDocument(xml).paths,
    ref: ReferencePath[] = recorded("uses");
  return (
    actual.length === 4 &&
    actual.length === ref.length &&
    ref.every(({ fill, points: b }, i) => {
      const a = actual[i].path.polylines()[0].points;
      return (
        actual[i].fill === fill &&
        a.every(
          (v, j) =>
            Math.abs(v.x - b[j][0]) < 1e-5 && Math.abs(v.y - b[j][1]) < 1e-5,
        )
      );
    })
  );
};

window.compareSvgRoundedRects = () => {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg"><g transform="translate(7 3) skewX(32) scale(1.2 2) skewY(-17)">
 <rect x="1mm" y="2pt" width="1in" height="2cm" rx="3mm" ry="2px"/>
 <rect width="8" height="6" ry="1"/><rect width="4" height="3" rx="3"/>
 <rect width="4" height="3" rx="0" ry="1"/></g></svg>`;
  const actual = parseSvgDocument(xml).paths,
    ref: ReferencePath[] = recorded("rounded rectangles");
  return (
    actual.length === 4 &&
    ref.every(({ points: b }, i) => {
      const a = samplePathContours(actual[i].path, 9)[0];
      return (
        a.length === b.length &&
        a.every(
          (p, j) =>
            Math.abs(p.x - b[j][0]) < 1e-4 && Math.abs(p.y - b[j][1]) < 1e-4,
        )
      );
    })
  );
};

interface ReferencePaint {
  color: number[];
  opacity: number;
  side: number;
  depthWrite: boolean;
  transparent: boolean;
}

window.compareSvgSolidPaint = () => {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg"><style>.ink{fill-opacity:.25;stroke-opacity:.7}</style><g class="ink" opacity=".6" fill="#7d593d" stroke="#4dab9b"><line x2="4"/><line x2="4" opacity="0" fill-opacity="0"/><line x2="4" style="opacity:.8;stroke-opacity:1.2" fill="none"/></g></svg>`;
  const actual = parseSvgDocument(xml).paths,
    ref: Record<"fill" | "stroke", ReferencePaint | null>[] =
      recorded("solid paints");
  return ref.every((paints, i) =>
    (["fill", "stroke"] as const).every((channel) => {
      const a = createSvgSolidPaintMaterial(actual[i], channel),
        b = paints[channel];
      if (!a || !b) return !a && !b;
      const ok =
        b.color.every((v, j) => Math.abs(v - a.color[j]) < 1e-6) &&
        a.opacity === b.opacity &&
        a.side === "double" &&
        b.side === 2 &&
        a.transparent === b.transparent &&
        a.depthWrite === b.depthWrite;
      a.dispose();
      return ok;
    }),
  );
};

window.compareSvgUnits = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><defs><rect id="shape" x=".5in" y="3pc" width="120px" height="60" rx="5mm"/></defs>
 <g stroke="red" stroke-width="12pt"><use href="#shape" x="1cm" y="1in"/><polygon points="1 2 120 15 4 115"/><path d="M10 3L35 15"/></g></svg>`;
  return (["px", "in", "mm", "cm", "pt", "pc"] as const).every((unit) => {
    const refs: ReferencePath[] = recorded(`paths in ${unit}`),
      actual = parseSvgDocument(svg, {
        defaultDPI: 120,
        defaultUnit: unit,
      }).paths;
    return (
      refs.length === 3 &&
      refs.every(({ strokeWidth, points: b }, i) => {
        const a = samplePathContours(actual[i].path, 6)[0];
        return (
          Math.abs(actual[i].strokeStyle.width - strokeWidth) < 1e-5 &&
          b.every(
            (v, j) =>
              Math.abs(v[0] - a[j].x) < 1e-4 && Math.abs(v[1] - a[j].y) < 1e-4,
          )
        );
      })
    );
  });
};
