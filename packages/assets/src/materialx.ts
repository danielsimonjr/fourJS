import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError, visitModelXml } from "./model-package.js";

/** A named MaterialX surface with its authored constant-valued inputs in linear space. */
export interface MaterialXSurface {
  readonly name: string;
  readonly shader: string;
  readonly category: "standard_surface" | "open_pbr_surface" | "gltf_pbr";
  readonly inputs: ReadonlyMap<string, readonly number[]>;
}

const operations = new Map<string, (a: number, b: number) => number>([
  ["add", (a, b) => a + b],
  ["subtract", (a, b) => a - b],
  ["multiply", (a, b) => a * b],
  ["divide", (a, b) => a / b],
  ["min", Math.min],
  ["max", Math.max],
  ["power", Math.pow],
]);

/** Reads named MaterialX surface materials, including shared shaders and constant nodes. */
export function createMaterialXLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<{ readonly materials: readonly MaterialXSurface[] }> {
  const settings = meshLoaderSettings(options, "MaterialX");
  function reject(message: string): never {
    return modelError("materialx", message);
  }
  return {
    name: "materialx",
    async load(response) {
      const data = await response.arrayBuffer();
      if (data.byteLength > settings.maximumBytes)
        reject("MaterialX exceeds maximumBytes.");
      if (!settings.decode) reject("MaterialX requires a text decoder.");
      const budget = new ModelBudget(settings.maximumDecodedBytes, "MaterialX");
      type Port = Record<string, string>;
      interface Definition {
        kind: string;
        name: string;
        scope: string;
        inputs: Map<string, Port>;
        outputs: Map<string, Port>;
      }
      const definitions = new Map<string, Definition>();
      const stack: (Definition | undefined)[] = [];
      function key(scope: string, name: string) {
        return scope + "/" + name;
      }
      visitModelXml(
        settings.decode(data),
        reject,
        (tag) => {
          const parent = stack.at(-1);
          const { name } = tag.attrs;
          let node: Definition | undefined;
          if (!stack.length && tag.name !== "materialx")
            reject("Expected a MaterialX document.");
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
              inputs: new Map(),
              outputs: new Map(),
            };
            definitions.set(path, node);
          }
          stack.push(node);
        },
        () => {
          stack.pop();
        },
      );
      const values = new Map<Port, readonly number[]>();
      const active = new Set<Port>();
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
        if (port.nodegraph) {
          const graph = definitions.get(key("", port.nodegraph));
          value = evaluate(
            graph?.outputs.get(port.output ?? "out"),
            port.nodegraph,
          );
        } else if (port.interfacename) {
          const graph = definitions.get(key("", scope));
          value = evaluate(graph?.inputs.get(port.interfacename), "");
        } else if (port.nodename) {
          const node = definitions.get(key(scope, port.nodename));
          if (!node) reject("Unknown MaterialX node.");
          if (node.kind === "constant")
            value = evaluate(node.inputs.get("value"), scope);
          else {
            const op = operations.get(node.kind);
            if (!op) reject("Unsupported MaterialX node " + node.kind + ".");
            const a = evaluate(node.inputs.get("in1"), scope),
              b = evaluate(node.inputs.get("in2"), scope);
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
            shader.kind !== "gltf_pbr")
        )
          reject("Expected a supported connected MaterialX surface shader.");
        let inputs = cache.get(shader.name);
        if (!inputs) {
          inputs = new Map();
          for (const [name, input] of shader.inputs) {
            inputs.set(name, evaluate(input, shader.scope));
          }
          cache.set(shader.name, inputs);
        }
        materials.push({
          name: material.name,
          shader: shader.name,
          category: shader.kind,
          inputs,
        });
      }
      return { materials };
    },
  };
}
