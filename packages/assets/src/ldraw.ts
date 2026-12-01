import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError } from "./model-package.js";

/** One resolved LDraw colour, including its surface finish. Face and edge tuples contain linear red, green, blue and alpha. */
export interface LdrawColor {
  readonly name: string;
  readonly color: readonly [
    red: number,
    green: number,
    blue: number,
    alpha: number,
  ];
  readonly edge: readonly [
    red: number,
    green: number,
    blue: number,
    alpha: number,
  ];
  readonly finish: string;
  readonly luminance: number;
}
/** One native triangle, line or conditional-line batch in local LDraw units. */
export interface LdrawBatch {
  readonly mode: "triangles" | "lines" | "conditional";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly controls?: Float32Array;
  readonly color: LdrawColor;
}
/** An expanded part instance. Its affine transform is column-major relative to its parent. */
export interface LdrawPart {
  readonly name: string;
  readonly description: string;
  readonly matrix: Float32Array;
  readonly step: number;
  readonly batches: readonly LdrawBatch[];
  readonly children: readonly LdrawPart[];
}
/** LDraw model hierarchy and the resolved source filenames. */
export interface LdrawAsset {
  readonly root: LdrawPart;
  readonly files: readonly string[];
}
/** Optional local parts-library resolver. Return undefined to try another conventional LDraw filename. */
export interface LdrawOptions extends MeshLoaderOptions {
  readonly readPart?: (
    path: string,
  ) => Promise<Uint8Array | string | undefined>;
  readonly colors?: string;
  readonly smoothNormals?: boolean;
}
type Primitive = {
  kind: number;
  code: string;
  points: number[];
  ccw: boolean;
  double: boolean;
};
type Ref = {
  name: string;
  code: string;
  matrix: Float32Array;
  invert: boolean;
  step: number;
};
type ColorDef = {
  name: string;
  value: string;
  edge: string;
  alpha: number;
  finish: string;
  luminance: number;
};
type Part = {
  name: string;
  description: string;
  colors: Map<string, ColorDef>;
  primitive: boolean;
  primitives: Primitive[];
  refs: Ref[];
};
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const fail = (m: string): never => modelError("ldraw", m);
const basic = [
  "05131D",
  "0055BF",
  "237841",
  "008F9B",
  "C91A09",
  "C870A0",
  "583927",
  "9BA19D",
  "6D6E5C",
  "B4D2E3",
  "4B9F4A",
  "55A5AF",
  "F2705E",
  "FC97AC",
  "F2CD37",
  "FFFFFF",
];
function key(name: string) {
  const k = name.trim().replaceAll("\\", "/").toLowerCase();
  if (
    !k ||
    k.startsWith("/") ||
    k.includes(":") ||
    k.split("/").some((p) => !p || p === "." || p === "..")
  )
    fail("Invalid LDraw part path.");
  return k;
}
function rgb(hex: string, alpha: number): LdrawColor["color"] {
  if (!/^#[a-f\d]{6}$/i.test(hex)) fail("Invalid LDraw colour.");
  return [
    linearMeshChannel(parseInt(hex.slice(1, 3), 16) / 255),
    linearMeshChannel(parseInt(hex.slice(3, 5), 16) / 255),
    linearMeshChannel(parseInt(hex.slice(5), 16) / 255),
    alpha,
  ];
}
function numbers(words: string[], count: number) {
  if (words.length !== count) fail("Invalid LDraw field count.");
  const vals = words.map((x) => Number(x));
  if (!vals.every((x) => Number.isFinite(Math.fround(x))))
    fail("Invalid LDraw coordinate.");
  return vals;
}
function rgbaDef(w: string[]): ColorDef {
  const field = (k: string) => {
    const i = w.indexOf(k);
    return i < 0 ? undefined : w[i + 1];
  };
  const value = field("VALUE"),
    edge = field("EDGE");
  if (!value || !edge) return fail("Incomplete LDraw colour.");
  const alpha = Number(field("ALPHA") ?? 255),
    luminance = Number(field("LUMINANCE") ?? 0);
  if (
    ![alpha, luminance].every((x) => Number.isInteger(x) && x >= 0 && x <= 255)
  )
    fail("Invalid LDraw alpha or luminance.");
  return {
    name: w[2],
    value,
    edge,
    alpha,
    finish:
      w.find((x) =>
        [
          "CHROME",
          "RUBBER",
          "METAL",
          "MATTE_METALLIC",
          "PEARLESCENT",
          "MATERIAL",
        ].includes(x),
      ) ?? "",
    luminance,
  };
}
function parse(
  text: string,
  initial: string,
  files: Map<string, Part>,
  budget: ModelBudget,
) {
  let part: Part,
    active = true,
    first = true,
    cert = false,
    ccw = true,
    clip = true,
    invert = false,
    step = 0;
  function create(name: string): Part {
    return {
      name,
      description: "",
      colors: new Map(),
      primitive: false,
      primitives: [],
      refs: [],
    };
  }
  part = create(initial);
  let root = part;
  function store(p: Part) {
    const k = key(p.name);
    if (files.has(k)) fail("Duplicate LDraw part " + k);
    files.set(k, p);
  }
  for (const line of text.split(/\r\n?|\n/)) {
    const w = line.trim().split(/\s+/);
    if (!w[0]) continue;
    const type = Number(w[0]);
    if (type === 0 && w[1]?.toUpperCase() === "FILE") {
      const name = w.slice(2).join(" ");
      key(name);
      if (first && !part.primitives.length && !part.refs.length) {
        part.name = name;
        root = part;
      } else {
        if (active) store(part);
        part = create(name);
      }
      first = false;
      active = true;
      cert = false;
      clip = true;
      ccw = true;
      invert = false;
      step = 0;
      continue;
    }
    if (!active) continue;
    if (type === 0) {
      const cmd = w[1]?.toUpperCase();
      if (cmd === "NOFILE") {
        store(part);
        active = false;
      } else if (cmd === "!COLOUR" || cmd === "!COLOR") {
        const i = w.indexOf("CODE");
        if (i < 0 || !w[i + 1]) fail("Missing LDraw colour code.");
        part.colors.set(w[i + 1], rgbaDef(w));
        budget.take(96);
      } else if (cmd === "BFC")
        for (const flag of w.slice(2)) {
          if (flag === "CERTIFY" || flag === "NOCERTIFY") {
            cert = flag === "CERTIFY";
            ccw = true;
          } else if (flag === "CW" || flag === "CCW") ccw = flag === "CCW";
          else if (flag === "CLIP" || flag === "NOCLIP") clip = flag === "CLIP";
          else if (flag === "INVERTNEXT") invert = true;
        }
      else if (cmd === "!LDRAW_ORG")
        part.primitive = /primitive|subpart/i.test(w[2] ?? "");
      else if (cmd === "STEP" || cmd === "ROTSTEP") step++;
      else if (!part.description && w[1] && !/^[!/~]/.test(w[1]))
        part.description = w.slice(1).join(" ");
      continue;
    }
    if (type === 1) {
      const name = w.slice(14).join(" ");
      key(name);
      const [x, y, z, a, b, c, d, e, f, g, h, i] = numbers(w.slice(2, 14), 12);
      budget.take(192);
      part.refs.push({
        name,
        code: w[1],
        invert,
        step,
        matrix: new Float32Array([
          a,
          d,
          g,
          0,
          b,
          e,
          h,
          0,
          c,
          f,
          i,
          0,
          x,
          y,
          z,
          1,
        ]),
      });
      invert = false;
    } else if (type >= 2 && type <= 5 && Number.isInteger(type)) {
      const points = numbers(w.slice(2), type === 2 ? 6 : type === 3 ? 9 : 12);
      budget.take(80 + points.length * 8);
      part.primitives.push({
        kind: type,
        code: w[1],
        points,
        ccw,
        double: !cert || !clip,
      });
    } else fail("Unknown LDraw line type.");
  }
  if (active) store(part);
  return root;
}
function batches(
  part: Part,
  colors: Map<string, ColorDef>,
  main: LdrawColor,
  flip: boolean,
  mirrored: boolean,
  budget: ModelBudget,
  smooth: boolean,
  diagonalFlip: boolean,
) {
  type Batch = {
    mode: LdrawBatch["mode"];
    p: number[];
    n: number[];
    c: number[];
    color: LdrawColor;
  };
  const groups = new Map<string, Batch>(),
    palette = new Map<string, LdrawColor>();
  const sharp = new Set<string>(),
    normals = new Map<string, number[][]>();
  const vertex = (p: number[], i: number) => p.slice(i, i + 3).join(",");
  for (const p of part.primitives)
    if (p.kind === 2) {
      sharp.add(vertex(p.points, 0));
      sharp.add(vertex(p.points, 3));
    }
  function material(code: string): LdrawColor {
    if (code === "16" || code === "24") return main;
    const cached = palette.get(code);
    if (cached) return cached;
    const direct = /^0x2([\da-f]{6})$/i.exec(code),
      def = colors.get(code);
    const value = direct ? "#" + direct[1] : (def?.value ?? "#FF00FF");
    let edge = def?.edge ?? "#333333";
    let edgeAlpha = def?.alpha ?? 255;
    const seen = new Set<string>();
    while (!edge.startsWith("#")) {
      const target = colors.get(edge);
      if (!target || seen.has(edge))
        return fail("Invalid LDraw edge colour reference.");
      seen.add(edge);
      budget.take(32);
      edge = target.edge;
      edgeAlpha = target.alpha;
    }
    const color = {
      name: def?.name ?? code,
      color: rgb(value, (def?.alpha ?? 255) / 255),
      edge: rgb(edge, edgeAlpha / 255),
      finish: def?.finish ?? "",
      luminance: def?.luminance ?? 0,
    };
    palette.set(code, color);
    return color;
  }
  for (const p of part.primitives) {
    const mode =
        p.kind === 2 ? "lines" : p.kind === 5 ? "conditional" : "triangles",
      group = mode + ":" + p.code;
    let out = groups.get(group);
    if (!out) {
      out = { mode, p: [], n: [], c: [], color: material(p.code) };
      groups.set(group, out);
    }
    if (mode !== "triangles") {
      budget.take(mode === "conditional" ? 216 : 120);
      out.p.push(...p.points.slice(0, 6));
      if (mode === "conditional") out.c.push(...p.points.slice(6));
      continue;
    }
    const face = (reverse: boolean) => {
      const v = p.points,
        order = p.kind === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3];
      // Reverse the polygon before triangulating, as BFC CW also reverses the quad diagonal.
      const indices = order.map((i) => {
        const j = p.kind === 4 && diagonalFlip ? (i + 1) % 4 : i;
        return p.ccw ? j : p.kind - 1 - j;
      });
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = indices.slice(t, t + 3).map((i) => i * 3);
        const ux = v[b] - v[a],
          uy = v[b + 1] - v[a + 1],
          uz = v[b + 2] - v[a + 2],
          vx = v[c] - v[a],
          vy = v[c + 1] - v[a + 1],
          vz = v[c + 2] - v[a + 2];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx],
          length = Math.hypot(...n) || 1;
        for (let j = 0; j < 3; j++)
          n[j] = (n[j] / length) * (reverse !== flip ? -1 : 1);
        budget.take(432);
        for (const i of (reverse !== flip) !== mirrored
          ? [a, c, b]
          : [a, b, c]) {
          out.p.push(...v.slice(i, i + 3));
          out.n.push(...n);
          if (smooth && !sharp.has(vertex(v, i))) {
            const k = vertex(v, i);
            let list = normals.get(k);
            if (!list) {
              list = [];
              normals.set(k, list);
            }
            budget.take(list.length);
            if (!list.some((q) => q.every((x, j) => Math.abs(n[j] - x) < 1e-6)))
              list.push(n);
          }
        }
      }
    };
    face(false);
    if (p.double) face(true);
  }
  const result: LdrawBatch[] = [];
  for (const g of groups.values()) {
    if (smooth && g.mode === "triangles")
      for (let i = 0; i < g.n.length; i += 3) {
        const list = normals.get(vertex(g.p, i));
        if (!list || list.length < 2) continue;
        budget.take(list.length);
        const [x, y, z] = g.n.slice(i, i + 3),
          sum = [0, 0, 0];
        for (const q of list)
          if (q[0] * x + q[1] * y + q[2] * z > 0.25)
            for (let j = 0; j < 3; j++) sum[j] += q[j];
        const len = Math.hypot(...sum) || 1;
        for (let j = 0; j < 3; j++) g.n[i + j] = sum[j] / len;
      }
    result.push({
      mode: g.mode,
      color: g.color,
      positions: Float32Array.from(g.p),
      normals: g.n.length ? Float32Array.from(g.n) : undefined,
      controls: g.c.length ? Float32Array.from(g.c) : undefined,
    });
  }
  return { result, material };
}
/** Loads an LDraw part, model or multi-part document without implicit network access. */
export function createLdrawLoader(
  options: LdrawOptions = {},
): AssetLoader<LdrawAsset> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "LDraw",
  );
  return {
    name: "ldraw",
    async load(response, url) {
      const budget = new ModelBudget(maximumDecodedBytes, "ldraw"),
        files = new Map<string, Part>();
      let total = 0;
      function input(data: Uint8Array | string) {
        if (data.length > maximumBytes - total)
          fail("LDraw exceeds maximumBytes.");
        const length =
          typeof data === "string"
            ? new TextEncoder().encode(data).length
            : data.length;
        total += length;
        if (total > maximumBytes) fail("LDraw exceeds maximumBytes.");
        budget.take(length * 2);
        if (typeof data === "string") return data;
        if (!decode) return fail("Missing UTF-8 decoder.");
        return decode(data.slice().buffer);
      }
      const title = url.split(/[?#]/)[0].split("/").pop() || "model.ldr";
      const root = parse(
        input(
          new Uint8Array(
            await readBoundedBytes(response, maximumBytes, () =>
              fail("LDraw exceeds maximumBytes."),
            ),
          ),
        ),
        title,
        files,
        budget,
      );
      const defaults = new Map<string, ColorDef>();
      basic.forEach((v, i) =>
        defaults.set(String(i), {
          name: String(i),
          value: "#" + v,
          edge: "#333333",
          alpha: 255,
          finish: "",
          luminance: 0,
        }),
      );
      if (options.colors) {
        const palette = parse(
          input(options.colors),
          "LDConfig.ldr",
          new Map(),
          budget,
        );
        for (const [k, v] of palette.colors) defaults.set(k, v);
      }
      const missing = new Set<string>();
      async function resolve(name: string, parent: string) {
        const k = key(name),
          dir = key(parent).split("/").slice(0, -1).join("/");
        const paths = [
          ...new Set([
            k,
            ...(dir ? [dir + "/" + k] : []),
            "parts/" + k,
            "p/" + k,
            "models/" + k,
          ]),
        ];
        for (const path of paths) {
          const found = files.get(path);
          if (found) return found;
        }
        for (const path of paths) {
          if (!options.readPart || missing.has(path)) continue;
          budget.take(64 + path.length * 2);
          const data = await options.readPart(path);
          if (data === undefined) {
            missing.add(path);
            continue;
          }
          const found = parse(input(data), path, files, budget);
          files.set(path, found);
          return found;
        }
        return fail("Missing LDraw part " + name);
      }
      const building = new Set<Part>();
      async function instantiate(
        p: Part,
        matrix: Float32Array,
        step: number,
        parentColors: Map<string, ColorDef>,
        main: LdrawColor,
        flip: boolean,
        mirrored: boolean,
        diagonalFlip: boolean,
      ): Promise<LdrawPart> {
        if (building.has(p) || building.size > 128)
          fail("Cyclic or excessively nested LDraw parts.");
        building.add(p);
        budget.take(192);
        let colors = parentColors;
        if (p.colors.size) {
          budget.take((p.colors.size + colors.size) * 32);
          colors = new Map(parentColors);
          for (const [k, v] of p.colors) colors.set(k, v);
        }
        const own = batches(
            p,
            colors,
            main,
            flip,
            mirrored,
            budget,
            options.smoothNormals ?? true,
            diagonalFlip,
          ),
          children: LdrawPart[] = [];
        for (const ref of p.refs) {
          const m = ref.matrix,
            neg =
              m[0] * (m[5] * m[10] - m[9] * m[6]) -
                m[4] * (m[1] * m[10] - m[9] * m[2]) +
                m[8] * (m[1] * m[6] - m[5] * m[2]) <
              0;
          const child = await resolve(ref.name, p.name);
          children.push(
            await instantiate(
              child,
              m,
              ref.step,
              colors,
              own.material(ref.code),
              flip !== ref.invert,
              mirrored !== neg,
              child.primitive && (diagonalFlip !== neg) !== ref.invert,
            ),
          );
        }
        building.delete(p);
        return {
          name: p.name,
          description: p.description,
          matrix,
          step,
          batches: own.result,
          children,
        };
      }
      const model = await instantiate(
        root,
        new Float32Array(identity),
        0,
        defaults,
        {
          name: "Main",
          color: rgb("#FF8080", 1),
          edge: rgb("#333333", 1),
          finish: "",
          luminance: 0,
        },
        false,
        false,
        false,
      );
      return { root: model, files: [...files.keys()] };
    },
  };
}
