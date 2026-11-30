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
  readonly inputs: ReadonlyMap<string, readonly number[]>;
}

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
      interface Definition {
        kind: string;
        name: string;
        inputs: Map<string, Record<string, string>>;
      }
      const definitions = new Map<string, Definition>();
      let current: Definition | undefined;
      let depth = 0;
      visitModelXml(
        settings.decode(data),
        reject,
        (tag) => {
          depth++;
          if (depth === 1 && tag.name !== "materialx")
            reject("Expected a MaterialX document.");
          if (depth === 2 && tag.attrs.name) {
            const name = tag.attrs.name;
            if (definitions.has(name))
              reject("Duplicate MaterialX definition.");
            budget.take(96 + 2 * name.length);
            current = { kind: tag.name, name, inputs: new Map() };
            definitions.set(name, current);
          }
          if (depth === 3 && current && tag.name === "input") {
            const name = tag.attrs.name;
            if (!name || current.inputs.has(name))
              reject("Missing or duplicate MaterialX input name.");
            budget.take(
              96 +
                Object.values(tag.attrs).reduce(
                  (sum, v) => sum + 2 * v.length,
                  0,
                ),
            );
            current.inputs.set(name, tag.attrs);
          }
        },
        () => {
          if (depth === 2) current = undefined;
          depth--;
        },
      );
      const cache = new Map<string, Map<string, readonly number[]>>();
      const materials: MaterialXSurface[] = [];
      for (const material of definitions.values()) {
        if (material.kind !== "surfacematerial") continue;
        const ref = material.inputs.get("surfaceshader")?.nodename;
        const shader = ref && definitions.get(ref);
        if (!shader || shader.kind !== "standard_surface")
          reject("Expected a connected MaterialX standard_surface.");
        let inputs = cache.get(shader.name);
        if (!inputs) {
          inputs = new Map();
          for (const [name, input] of shader.inputs) {
            let source = input;
            if (input.nodename) {
              const node = definitions.get(input.nodename);
              const value = node?.inputs.get("value");
              if (node?.kind !== "constant" || !value)
                reject("Expected a MaterialX constant connection.");
              source = value;
            }
            if (source.value === undefined || !source.value.trim())
              reject("Missing MaterialX input value.");
            const parts = source.value.split(",").map((v) => v.trim());
            const numbers = parts.map((v) =>
              v === "true" ? 1 : v === "false" ? 0 : Number(v),
            );
            if (
              parts.some((v) => !v) ||
              numbers.some((v) => !Number.isFinite(v))
            )
              reject("Invalid MaterialX numeric value.");
            budget.take(numbers.length * 8);
            inputs.set(name, numbers);
          }
          cache.set(shader.name, inputs);
        }
        materials.push({ name: material.name, shader: shader.name, inputs });
      }
      return { materials };
    },
  };
}
