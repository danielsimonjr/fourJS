import { materialXCoordinates } from "./materialx-coordinates.js";
import {
  materialXSampleOperation,
  type MaterialXExpression,
  type MaterialXImage,
} from "./materialx-expression.js";
import { materialXChannel, materialXRouting } from "./materialx-routing.js";
import { materialXNumeric } from "./materialx-numeric.js";
import { materialXVector } from "./materialx-vector.js";
import { readMaterialXArchive } from "./materialx-archive.js";
import { readBoundedBytes } from "./bounded-body.js";
import { resolveAssetUri } from "./asset-uri.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError, visitModelXml } from "./model-package.js";

export type { MaterialXImage } from "./materialx-expression.js";

/** A named MaterialX surface with its authored constant-valued inputs in linear space. */
export interface MaterialXSurface {
  readonly name: string;
  readonly shader: string;
  readonly category:
    "standard_surface" | "open_pbr_surface" | "gltf_pbr" | "surface_unlit";
  readonly inputs: ReadonlyMap<string, readonly number[]>;
  readonly images?: ReadonlyMap<string, MaterialXImage>;
  /** Per-fragment inputs, including their image samples and authored arithmetic. */
  readonly expressions?: ReadonlyMap<string, MaterialXExpression>;
}

const operations = new Map<string, (a: number, b: number) => number>([
  ["add", (a, b) => a + b],
  ["subtract", (a, b) => a - b],
  ["multiply", (a, b) => a * b],
  ["divide", (a, b) => a / b],
  ["modulo", (a, b) => a - b * Math.floor(a / b)],
  ["invert", (a, b) => b - a],
  ["min", Math.min],
  ["max", Math.max],
  ["power", Math.pow],
]);

/** Reads named MaterialX surface materials, including shared shaders and constant nodes. */
export function createMaterialXLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<{
  readonly materials: readonly MaterialXSurface[];
  readonly documentPath?: string;
}> {
  const settings = meshLoaderSettings(options, "MaterialX");
  function reject(message: string): never {
    return modelError("materialx", message);
  }
  return {
    name: "materialx",
    async load(response, url) {
      const data = await readBoundedBytes(response, settings.maximumBytes, () =>
        reject("MaterialX exceeds maximumBytes."),
      );

      if (!settings.decode) reject("MaterialX requires a text decoder.");
      const budget = new ModelBudget(settings.maximumDecodedBytes, "MaterialX");
      const bytes = new Uint8Array(data);
      const archive =
        (bytes[0] === 0x50 && bytes[1] === 0x4b) ||
        /\.mtlx\.zip$/i.test(url.split(/[?#]/, 1)[0])
          ? await readMaterialXArchive(bytes, settings.decode, budget)
          : undefined;
      type Port = Record<string, string>;
      interface Definition {
        kind: string;
        name: string;
        scope: string;
        attrs: Port;
        prefix: string;
        inputs: Map<string, Port>;
        outputs: Map<string, Port>;
      }
      const definitions = new Map<string, Definition>();
      const prefixes: string[] = [];
      let documentColorSpace = "lin_rec709";
      const stack: (Definition | undefined)[] = [];
      function key(scope: string, name: string) {
        return scope + "/" + name;
      }
      visitModelXml(
        archive?.text ?? settings.decode(data),
        reject,
        (tag) => {
          const parent = stack.at(-1);
          const prefix = (prefixes.at(-1) ?? "") + (tag.attrs.fileprefix ?? "");
          prefixes.push(prefix);
          const { name } = tag.attrs;
          let node: Definition | undefined;
          if (!stack.length && tag.name !== "materialx")
            reject("Expected a MaterialX document.");
          if (!stack.length)
            documentColorSpace = tag.attrs.colorspace ?? "lin_rec709";
          if (parent && (tag.name === "input" || tag.name === "output")) {
            const ports = tag.name === "input" ? parent.inputs : parent.outputs;
            if (!name || ports.has(name))
              reject("Missing or duplicate MaterialX port name.");
            budget.take(
              96 +
                Object.values(tag.attrs).reduce(
                  (sum, v) => sum + 2 * v.length,
                  0,
                ),
            );
            ports.set(name, tag.attrs);
          } else if (
            name &&
            (stack.length === 1 || parent?.kind === "nodegraph")
          ) {
            const scope = parent?.name ?? "";
            const path = key(scope, name);
            if (definitions.has(path))
              reject("Duplicate MaterialX definition.");
            budget.take(96 + 2 * path.length);
            node = {
              kind: tag.name,
              name,
              scope,
              attrs: tag.attrs,
              prefix,
              inputs: new Map(),
              outputs: new Map(),
            };
            definitions.set(path, node);
          }
          stack.push(node);
        },
        () => {
          stack.pop();
          prefixes.pop();
        },
      );
      const values = new Map<Port, readonly number[]>();
      const active = new Set<Port>();
      const sampled = new Map<Port, MaterialXExpression>();
      const imageNodes = new Map<Definition, MaterialXImage>();
      const imageValues = new Map<Port, MaterialXImage>();
      function evaluate(
        port: Port | undefined,
        scope: string,
      ): readonly number[] {
        if (!port) reject("Missing MaterialX input.");
        const cached = values.get(port);
        if (cached) return cached;
        if (active.has(port) || active.size >= 128)
          reject("Cyclic or deeply nested MaterialX graph.");
        active.add(port);
        let value: readonly number[];
        let image: MaterialXImage | undefined;
        let expression: MaterialXExpression | undefined;
        function inherit(other: Port | undefined, otherScope: string) {
          const result = evaluate(other, otherScope);
          image = imageValues.get(other!);
          expression = sampled.get(other!);
          return result;
        }
        if (port.nodegraph) {
          const graph = definitions.get(key("", port.nodegraph));
          value = inherit(
            graph?.outputs.get(port.output ?? "out"),
            port.nodegraph,
          );
        } else if (port.interfacename) {
          const graph = definitions.get(key("", scope));
          value = inherit(graph?.inputs.get(port.interfacename), "");
        } else if (port.nodename) {
          const node = definitions.get(key(scope, port.nodename));
          if (!node) reject("Unknown MaterialX node.");
          if (node.kind === "constant")
            value = inherit(node.inputs.get("value"), scope);
          else if (node.kind === "time" || node.kind === "frame") {
            if (node.attrs.type !== "float")
              reject("MaterialX time and frame require a float output.");
            value = [0];
            expression = { kind: node.kind, components: 1 };
          } else if (node.kind === "texcoord") {
            const index = Number(node.inputs.get("index")?.value ?? 0);
            if (index !== 0 && index !== 1)
              reject("Unsupported MaterialX texture coordinate set.");
            value = [0, 0];
            expression = { kind: "uv", components: 2, index };
          } else if (node.kind === "image") {
            const filename = node.inputs.get("file")?.value;
            if (!filename) reject("Missing MaterialX image filename.");
            const coords = node.inputs.get("texcoord");
            const uv = coords && definitions.get(key(scope, coords.nodename));
            let coordinate: MaterialXExpression | undefined;
            if (coords && uv?.kind !== "texcoord") {
              if (uv?.kind !== "place2d")
                reject("Unsupported MaterialX texture coordinate input.");
              evaluate(coords, scope);
              coordinate = sampled.get(coords);
            }
            const index = Number(uv?.inputs.get("index")?.value ?? 0);
            if (index !== 0 && index !== 1)
              reject("Unsupported MaterialX texture coordinate set.");
            const uri = node.prefix + filename;
            image = imageNodes.get(node) ?? {
              ...(archive?.image(uri) ?? { url: resolveAssetUri(url, uri) }),
              colorSpace:
                node.inputs.get("file")?.colorspace ?? node.attrs.colorspace,
              texCoord: index,
            };
            imageNodes.set(node, image);
            const width =
              node.attrs.type === "float"
                ? 1
                : Number(
                    /^(?:color|vector)([234])$/.exec(node.attrs.type)?.[1] ?? 3,
                  );
            value = Array<number>(width).fill(1);
            expression = {
              kind: "image",
              image,
              components: width,
              ...(coordinate ? { uv: coordinate } : {}),
              ...(node.inputs.get("file")?.colorspace === "srgb_texture" &&
              documentColorSpace === "lin_rec709"
                ? { decodeSrgb: true }
                : {}),
            };
            if (coordinate) image = undefined;
          } else if (
            (expression = materialXCoordinates(
              node.kind,
              node.attrs.type,
              (name) => {
                const source = node.inputs.get(name);
                if (!source) return;
                const numeric = evaluate(source, scope);
                return (
                  sampled.get(source) ?? {
                    kind: "constant",
                    components: numeric.length,
                    value: numeric,
                  }
                );
              },
            ))
          ) {
            budget.take(320);
            value = Array<number>(expression.components).fill(1);
          } else {
            const sources = new Map<
              string,
              { value: readonly number[]; expression?: MaterialXExpression }
            >();
            const read = (name: string) => {
              const source = node.inputs.get(name);
              if (!source) return;
              const components = evaluate(source, scope);
              sources.set(name, {
                value: components,
                expression: sampled.get(source),
              });
              return components;
            };
            const vector =
              materialXNumeric(node, (key, fallback) => {
                const authored = read(key);
                if (authored) return authored;
                sources.set(key, { value: fallback });
                return fallback;
              }) ??
              materialXVector(node.kind, node.attrs.type, read) ??
              materialXRouting(
                node.kind,
                node.attrs.type,
                node.attrs.nodedef,
                node.inputs.get("in")?.type,
                read,
              );
            if (vector) value = vector;
            else {
              const op = operations.get(node.kind);
              if (!op) reject("Unsupported MaterialX node " + node.kind + ".");
              const first = node.kind === "invert" ? "in" : "in1",
                second = node.kind === "invert" ? "amount" : "in2";
              let a = read(first),
                b = read(second);
              if (
                (!a || !b) &&
                [
                  "add",
                  "subtract",
                  "multiply",
                  "divide",
                  "modulo",
                  "power",
                  "invert",
                ].includes(node.kind)
              ) {
                // Numeric node definitions use zero for in1 and the arithmetic identity for in2.
                const type = node.attrs.type;
                const width =
                  type === "float"
                    ? 1
                    : Number(/^(?:color|vector)([234])$/.exec(type)?.[1]);
                if (width) {
                  if (!a) {
                    a = Array<number>(width).fill(0);
                    sources.set(first, { value: a });
                  }
                  if (!b) {
                    b = [
                      node.kind === "add" || node.kind === "subtract" ? 0 : 1,
                    ];
                    sources.set(second, { value: b });
                  }
                }
              }
              if (!a || !b) reject("Missing MaterialX input.");
              const aImage = imageValues.get(node.inputs.get("in1")!),
                bImage = imageValues.get(node.inputs.get("in2")!);
              if (node.kind === "multiply") {
                if (aImage && !sources.get("in2")?.expression) image = aImage;
                if (bImage && !sources.get("in1")?.expression) image = bImage;
              }
              const length = Math.max(a.length, b.length);
              if (
                (a.length !== 1 && a.length !== length) ||
                (b.length !== 1 && b.length !== length)
              )
                reject("Incompatible MaterialX component counts.");
              value = Array.from({ length }, (_, i) =>
                op(a[a.length === 1 ? 0 : i], b[b.length === 1 ? 0 : i]),
              );
            }
            if (
              Array.from(sources.values()).some((source) => source.expression)
            ) {
              budget.take(320);
              expression = materialXSampleOperation(
                node.kind,
                value.length,
                sources,
              );
              if (!image) value = Array<number>(value.length).fill(1);
            }
          }
          const separate = /^separate[234]$/.test(node.kind);
          const output = port.output ?? (separate ? "outx" : "out");
          if (output !== "out" || separate) {
            value = materialXChannel(value, output);
            if (expression) {
              const index = "xyzwrgba".indexOf(output.slice(3)) % 4;
              expression = {
                kind: "channel",
                components: 1,
                source: expression,
                index,
              };
              image = undefined;
            }
          }
        } else {
          if (port.value === undefined || !port.value.trim())
            reject("Missing MaterialX input value.");
          const parts = port.value.split(",").map((v) => v.trim());
          if (parts.some((v) => !v)) reject("Invalid MaterialX numeric value.");
          value = parts.map((v) =>
            v === "true" ? 1 : v === "false" ? 0 : Number(v),
          );
        }
        if (value.some((v) => !Number.isFinite(v)))
          reject("Invalid MaterialX numeric value.");
        budget.take(value.length * 8);
        active.delete(port);
        values.set(port, value);
        if (image) imageValues.set(port, image);
        if (expression) sampled.set(port, expression);
        return value;
      }
      const cache = new Map<string, Map<string, readonly number[]>>();
      const materials: MaterialXSurface[] = [];
      for (const material of definitions.values()) {
        if (material.kind !== "surfacematerial") continue;
        const ref = material.inputs.get("surfaceshader")?.nodename;
        const shader = ref && definitions.get(key("", ref));
        if (
          !shader ||
          (shader.kind !== "standard_surface" &&
            shader.kind !== "open_pbr_surface" &&
            shader.kind !== "gltf_pbr" &&
            shader.kind !== "surface_unlit")
        )
          reject("Expected a supported connected MaterialX surface shader.");
        let inputs = cache.get(shader.name);
        if (!inputs) {
          inputs = new Map();
          for (const [name, input] of shader.inputs) {
            const value = evaluate(input, shader.scope);
            if (!sampled.has(input) || imageValues.has(input))
              inputs.set(name, value);
          }
          cache.set(shader.name, inputs);
        }
        const images = new Map<string, MaterialXImage>();
        const expressions = new Map<string, MaterialXExpression>();
        for (const [name, port] of shader.inputs) {
          const image = imageValues.get(port);
          if (image) images.set(name, image);
          const graph = sampled.get(port);
          if (graph) expressions.set(name, graph);
        }
        materials.push({
          images,
          ...(expressions.size ? { expressions } : {}),
          name: material.name,
          shader: shader.name,
          category: shader.kind,
          inputs,
        });
      }
      return archive
        ? { materials, documentPath: archive.documentPath }
        : { materials };
    },
  };
}
