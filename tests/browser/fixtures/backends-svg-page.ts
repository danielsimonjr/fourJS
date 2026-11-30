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
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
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
  return new SVGLoader().parse(svg).paths.map((ref, i) => {
    const { path, strokeStyle: style } = native[i];
    const source = ref.userData.style as ReturnType<
      typeof SVGLoader.getStrokeStyle
    >;
    const a = expandStroke(path.polylines(0.01), {
      ...style,
      tolerance: 0.01,
    }).positions;
    const b = SVGLoader.pointsToStroke(ref.subPaths[0].getPoints(), source);
    b.computeBoundingBox();
    const box = b.boundingBox!;
    const matches =
      style.width === source.strokeWidth &&
      style.lineCap === source.strokeLineCap &&
      style.lineJoin === source.strokeLineJoin &&
      style.miterLimit === source.strokeMiterLimit &&
      Math.abs(Math.min(...a.map((p) => p.x)) - box.min.x) < 1e-5 &&
      Math.abs(Math.max(...a.map((p) => p.x)) - box.max.x) < 1e-5 &&
      Math.abs(Math.min(...a.map((p) => p.y)) - box.min.y) < 1e-5 &&
      Math.abs(Math.max(...a.map((p) => p.y)) - box.max.y) < 1e-5;
    b.dispose();
    return matches;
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
  const oracle = new SVGLoader().parse(svg).paths[0].userData
    .gradients as Record<
    string,
    Record<string, unknown> & { gradientTransform: { elements: number[] } }
  >;
  return (
    [...native.gradients].every(([id, g]) => {
      const ref = oracle[id];
      return Object.entries(g).every(([key, value]) =>
        key === "gradientTransform"
          ? Array.from(g.gradientTransform!.elements).every(
              (v, i) => v === ref.gradientTransform.elements[i],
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
  const ref = new SVGLoader().parse(svg);
  const loader = SVGLoader as unknown as {
    createFillMaterial(path: unknown): {
      dispose(): void;
      map: {
        image: HTMLCanvasElement;
        matrix: { elements: number[] };
        dispose(): void;
      };
    };
  };
  return ref.paths.every((path, i) => {
    const material = loader.createFillMaterial(path),
      map = material.map;
    const { texture, matrix } = bakeSvgFillTexture(native, native.paths[i])!;
    const pixels = map.image
      .getContext("2d")!
      .getImageData(0, 0, map.image.width, map.image.height).data;
    const ok =
      texture.width === map.image.width &&
      texture.height === map.image.height &&
      texture.source.data!.every((v, j) => v === pixels[j]) &&
      Array.from(matrix.elements).every(
        (n, j) => Math.abs(n - map.matrix.elements[j]) < 1e-5,
      );
    texture.dispose();
    map.dispose();
    material.dispose();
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
    ref = new SVGLoader().parse(xml).paths;
  return (
    actual.length === 4 &&
    actual.length === ref.length &&
    ref.every((p, i) => {
      const a = actual[i].path.polylines()[0].points,
        b = p.subPaths[0].getPoints();
      return (
        actual[i].fill === (p.userData.style as { fill: string }).fill &&
        a.every(
          (v, j) =>
            Math.abs(v.x - b[j].x) < 1e-5 && Math.abs(v.y - b[j].y) < 1e-5,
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
    ref = new SVGLoader().parse(xml).paths;
  return (
    actual.length === 4 &&
    ref.every((path, i) => {
      const a = samplePathContours(actual[i].path, 9)[0],
        b = path.subPaths[0].getPoints(9);
      return (
        a.length === b.length &&
        a.every(
          (p, j) =>
            Math.abs(p.x - b[j].x) < 1e-4 && Math.abs(p.y - b[j].y) < 1e-4,
        )
      );
    })
  );
};

window.compareSvgSolidPaint = () => {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg"><style>.ink{fill-opacity:.25;stroke-opacity:.7}</style><g class="ink" opacity=".6" fill="#7d593d" stroke="#4dab9b"><line x2="4"/><line x2="4" opacity="0" fill-opacity="0"/><line x2="4" style="opacity:.8;stroke-opacity:1.2" fill="none"/></g></svg>`;
  const actual = parseSvgDocument(xml).paths,
    ref = new SVGLoader().parse(xml).paths;
  type RefMat = {
    color: { toArray(): number[] };
    opacity: number;
    side: number;
    depthWrite: boolean;
    transparent: boolean;
    dispose(): void;
  };
  const loader = SVGLoader as unknown as {
    createFillMaterial(p: unknown): RefMat | null;
    createStrokeMaterial(p: unknown): RefMat | null;
  };
  return ref.every((p, i) =>
    (["fill", "stroke"] as const).every((channel) => {
      const a = createSvgSolidPaintMaterial(actual[i], channel),
        b =
          channel === "fill"
            ? loader.createFillMaterial(p)
            : loader.createStrokeMaterial(p);
      if (!a || !b) return !a && !b;
      const ok =
        b.color.toArray().every((v, j) => Math.abs(v - a.color[j]) < 1e-6) &&
        a.opacity === b.opacity &&
        a.side === "double" &&
        b.side === 2 &&
        a.transparent === b.transparent &&
        a.depthWrite === b.depthWrite;
      a.dispose();
      b.dispose();
      return ok;
    }),
  );
};

window.compareSvgUnits = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><defs><rect id="shape" x=".5in" y="3pc" width="120px" height="60" rx="5mm"/></defs>
 <g stroke="red" stroke-width="12pt"><use href="#shape" x="1cm" y="1in"/><polygon points="1 2 120 15 4 115"/><path d="M10 3L35 15"/></g></svg>`;
  return (["px", "in", "mm", "cm", "pt", "pc"] as const).every((unit) => {
    const loader = new SVGLoader();
    loader.defaultDPI = 120;
    loader.defaultUnit = unit;
    const refs = loader.parse(svg).paths,
      actual = parseSvgDocument(svg, {
        defaultDPI: 120,
        defaultUnit: unit,
      }).paths;
    return (
      refs.length === 3 &&
      refs.every((p, i) => {
        const a = samplePathContours(actual[i].path, 6)[0],
          b = p.subPaths[0].getPoints(6);
        return (
          Math.abs(
            actual[i].strokeStyle.width -
              (p.userData.style as { strokeWidth: number }).strokeWidth,
          ) < 1e-5 &&
          b.every(
            (v, j) =>
              Math.abs(v.x - a[j].x) < 1e-4 && Math.abs(v.y - a[j].y) < 1e-4,
          )
        );
      })
    );
  });
};
