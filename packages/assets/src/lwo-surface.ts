import type { LwoReader } from "./lwo-reader.js";
import { ModelBudget, modelError } from "./model-package.js";

/** Direct image connection on a LightWave shader input. Wrapping codes are reset/repeat/mirror/edge (0–3). */
export interface LwoImageMap {
  readonly path: string;
  readonly uvMap?: string;
  readonly wrapS?: number;
  readonly wrapT?: number;
}
/** Static values from the shader linked to the surface's Material socket. */
export interface LwoSurface {
  color: [number, number, number];
  roughness?: number;
  metalness?: number;
  opacity: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  emissive: [number, number, number];
  bumpScale?: number;
  maps: ReadonlyMap<string, LwoImageMap>;
  uvMaps: readonly string[];
  side: "front" | "back" | "double";
}

type Value = number | [number, number, number];
type ShaderNode = {
  name: string;
  values: Map<string, Value>;
  maps: Map<string, LwoImageMap>;
  path?: string;
  uvMap?: string;
  wrapS?: number;
  wrapT?: number;
};
function value(r: LwoReader): Value | undefined {
  r.take(8);
  const type = r.str();
  if (type === "int") return r.u32();
  if (type === "double") return r.double();
  if (type === "vparam" || type === "vparam3") {
    r.take(24);
    return type === "vparam"
      ? r.double()
      : [r.double(), r.double(), r.double()];
  }
}
const containers = new Set([
  "FORM NDTA",
  "FORM ATTR",
  "FORM SATR",
  "FORM META",
  "FORM ADAT",
  "FORM IIMG",
  "FORM CLIP",
  "FORM STIL",
]);
function readNode(
  r: LwoReader,
  budget: ModelBudget,
  clips: ReadonlyMap<number, string>,
): ShaderNode {
  const node: ShaderNode = { name: "", values: new Map(), maps: new Map() };
  function visit(records: LwoReader, depth: number, insideImage: boolean) {
    if (depth > 12) modelError("lwo", "Excessive surface node nesting.");
    for (const [tag, v] of records.records()) {
      budget.take(32);
      if (containers.has(tag))
        visit(v, depth + 1, insideImage || tag === "FORM STIL");
      else if (tag === "NNME") node.name = v.str();
      else if (tag === "FNAM" || (insideImage && tag === "    "))
        node.path = v.str();
      else if (tag === "IUVI") node.uvMap = v.str();
      else if (tag === "IUTL") node.wrapS = v.u32();
      else if (tag === "IVTL") node.wrapT = v.u32();
      else if (tag === "FORM ENTR") {
        let key = "",
          entry: Value | undefined;
        for (const [field, p] of v.records()) {
          if (field === "NAME") key = p.str();
          else if (field === "FORM VALU") {
            entry = value(p);
            if (entry !== undefined)
              for (const [tag, texture] of p.records())
                if (tag === "FORM TXTR") {
                  for (const [tag, block] of texture.records())
                    if (tag === "FORM BLOK") {
                      let path, uvMap, wrapS, wrapT;
                      for (const [tag, field] of block.records()) {
                        if (tag === "IMAG") path = clips.get(field.vx());
                        else if (tag === "VMAP") uvMap = field.str();
                        else if (tag === "WRAP") {
                          wrapS = field.u16();
                          wrapT = field.u16();
                        }
                      }
                      if (path && !node.maps.has(key))
                        node.maps.set(key, { path, uvMap, wrapS, wrapT });
                    }
                }
          }
        }
        if (key && entry !== undefined) {
          budget.take(64 + key.length * 2);
          node.values.set(key, entry);
        }
      }
    }
  }
  visit(r, 0, false);
  return node;
}

/** Resolves the output connection before selecting attribute and image nodes by their authored reference names. */
export function readLwoSurface(
  r: LwoReader,
  budget: ModelBudget,
  clips: ReadonlyMap<number, string>,
): LwoSurface {
  const nodes = new Map<string, ShaderNode>(),
    links: { target: string; socket: string; source: string }[] = [];
  let side: LwoSurface["side"] = "back";
  for (const [tag, graph] of r.records()) {
    if (tag === "SIDE") {
      const value = graph.u16();
      side = value === 2 ? "front" : value === 3 ? "double" : "back";
    }
    if (tag === "FORM NODS")
      for (const [part, data] of graph.records()) {
        if (part === "FORM NNDS") {
          for (const [tag, node] of data.records())
            if (tag === "FORM NTAG") {
              const shader = readNode(node, budget, clips);
              nodes.set(shader.name, shader);
            }
        } else if (part === "FORM NCON") {
          let target = "",
            socket = "";
          for (const [field, p] of data.records()) {
            if (field === "INME") target = p.str();
            else if (field === "IINM") socket = p.str();
            else if (field === "IINN") {
              budget.take(96);
              links.push({ target, socket, source: p.str() });
              target = socket = "";
            }
          }
        }
      }
  }
  const output = links.find(
    (l) => l.target === "Surface" && l.socket === "Material",
  );
  const attrs = output && nodes.get(output.source)?.values;
  const scalar = (name: string) => {
    const v = attrs?.get(name);
    return typeof v === "number" ? v : undefined;
  };
  const rgb = (
    name: string,
    fallback: [number, number, number],
  ): [number, number, number] => {
    const v = attrs?.get(name);
    return Array.isArray(v) ? v : fallback;
  };
  const maps = new Map(output && nodes.get(output.source)?.maps);
  for (const link of links)
    if (link.target === output?.source) {
      const n = nodes.get(link.source);
      if (n?.path)
        maps.set(link.socket, {
          path: n.path,
          uvMap: n.uvMap,
          wrapS: n.wrapS,
          wrapT: n.wrapT,
        });
    }
  const color = rgb("Color", [1, 1, 1]),
    diffuse = scalar("Diffuse") ?? 1;
  const emission = rgb("Luminous Color", color),
    strength = scalar("Luminous") ?? scalar("Luminosity") ?? 0;
  const gloss = scalar("Clearcoat Gloss"),
    bump = scalar("Bump Height");
  return {
    color: [color[0] * diffuse, color[1] * diffuse, color[2] * diffuse],
    opacity: 1 - (scalar("Transparency") ?? 0),
    roughness: scalar("Roughness"),
    metalness: scalar("Metallic"),
    clearcoat: scalar("Clearcoat"),
    clearcoatRoughness: gloss === undefined ? undefined : 0.5 * (1 - gloss),
    emissive: [
      emission[0] * strength,
      emission[1] * strength,
      emission[2] * strength,
    ],
    bumpScale: bump === undefined ? undefined : 0.1 * bump,
    maps,
    side,
    uvMaps: [
      ...new Set(
        [...maps.values()].flatMap((map) => (map.uvMap ? [map.uvMap] : [])),
      ),
    ],
  };
}
