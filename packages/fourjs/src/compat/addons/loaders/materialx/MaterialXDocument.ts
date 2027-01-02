import {
  createImageLoader,
  probeImage,
  type ImageBitmapLike,
} from "@fourjs/assets";
import { MeshBasicMaterial } from "../../../basic.js";
import { MeshPhysicalMaterial } from "../../../standard.js";
import { nativeTslNode, uv, type TslNode } from "../../../tsl.js";
import { Texture } from "../../../texture.js";
import { materialXConstant, materialXExpression } from "./MaterialXConstant.js";
import type { MaterialXImageInput } from "./MaterialXNodeLibrary.js";
import { getComponentCountForType } from "./MaterialXUtils.js";
import type { MaterialXArchiveResource } from "./MaterialXArchive.js";
import { MaterialXLog, MaterialXLogCodes } from "./MaterialXLog.js";
import type { MaterialXNodeDef } from "./MaterialXNodeDefs.js";
import {
  applyDisplacement,
  getSurfaceMapper,
  type MaterialXSurfaceValue,
} from "./MaterialXSurfaceMappings.js";
import {
  compileNodeFromRegistry,
  createMaterialXCompileRegistry,
  type MaterialXCompileRegistry,
} from "./compile/MaterialXCompileRegistry.js";
import {
  parseMaterialXNodeTree,
  parseMaterialXText,
  type MaterialXNodeTree,
  type MaterialXParsedNode,
  type MaterialXParsedPort,
  type MaterialXXmlElement,
} from "./parse/MaterialXParser.js";

/** Configuration options for constructing a {@link MaterialXDocument}. */
export interface MaterialXDocumentOptions {
  readonly basePath?: string;
  readonly archiveResolver?: (
    uri: string,
  ) => MaterialXArchiveResource | undefined;
  readonly log?: MaterialXLog;
  readonly compileRegistry?: MaterialXCompileRegistry;
}

function parseNumericValue(
  value: string | undefined,
  type: string | undefined,
): MaterialXSurfaceValue {
  if (type === "boolean") return value === "true" || value === "1";
  const parts = (value ?? "0")
    .split(",")
    .map((s) => Number(s.trim()))
    .map((n) => (Number.isFinite(n) ? n : 0));
  return parts.length === 1 ? parts[0] : parts;
}

/**
 * Stateful MaterialX document model managing parsed graphs, scopes, interface
 * inputs, node compilation cache, texture URI resolution, and material creation.
 */
export class MaterialXDocument {
  readonly basePath: string;
  readonly log: MaterialXLog;
  readonly compileRegistry: MaterialXCompileRegistry;
  readonly #archiveResolver?: (
    uri: string,
  ) => MaterialXArchiveResource | undefined;
  readonly #scopeStack: string[] = [];
  readonly #nodes = new Map<string, MaterialXParsedNode>();
  readonly #nodegraphs = new Map<string, MaterialXParsedNode>();
  readonly #materials = new Map<string, MaterialXParsedNode>();
  readonly #shaders = new Map<string, MaterialXParsedNode>();
  readonly #nodeDefs = new Map<string, MaterialXNodeDef>();
  readonly #compiledCache = new Map<string, TslNode>();
  readonly #materialCache = new Map<
    string,
    MeshPhysicalMaterial | MeshBasicMaterial
  >();
  #pendingResources = new Set<Promise<void>>();
  #images = new WeakMap<
    TslNode,
    { texture: Texture; channel: number | undefined }
  >();
  readonly #activePorts = new Set<Partial<MaterialXParsedPort>>();
  #tree?: MaterialXNodeTree;

  constructor(options: MaterialXDocumentOptions = {}) {
    this.basePath = options.basePath ?? "";
    this.log = options.log ?? new MaterialXLog();
    this.compileRegistry =
      options.compileRegistry ?? createMaterialXCompileRegistry();
    this.#archiveResolver = options.archiveResolver;
  }

  #scopedKey(name: string, scope = this.getScope()): string {
    return scope ? `${scope}/${name}` : name;
  }

  /** Replaces the parsed document. Materials previously returned to callers remain usable. */
  parse(source: string | MaterialXXmlElement): MaterialXNodeTree {
    const root =
      typeof source === "string" ? parseMaterialXText(source) : source;
    const tree = parseMaterialXNodeTree(root);
    this.#nodes.clear();
    this.#nodegraphs.clear();
    this.#materials.clear();
    this.#shaders.clear();
    this.#nodeDefs.clear();
    this.#compiledCache.clear();
    this.#materialCache.clear();
    this.#pendingResources = new Set();
    this.#images = new WeakMap();
    this.#tree = tree;
    this.indexImplementations();
    return tree;
  }

  indexImplementations(): void {
    const tree = this.#tree;
    if (!tree) return;
    for (const def of tree.nodedefs) {
      if (!def.name) continue;
      this.#nodeDefs.set(def.name, {
        name: def.name,
        category: def.attributes.node ?? def.category,
        type: def.type || "float",
        inputs: def.inputs.map((i) => ({
          name: i.name,
          type: i.type,
          ...(i.value !== undefined ? { defaultValue: i.value } : {}),
        })),
        outputs: def.outputs.map((o) => ({ name: o.name, type: o.type })),
      });
    }
    for (const graph of tree.nodegraphs) {
      if (!graph.name) continue;
      this.#nodegraphs.set(graph.name, graph);
      this.#nodes.set(this.#scopedKey(graph.name, ""), graph);
      for (const child of graph.children) {
        if (child.name) {
          this.#nodes.set(this.#scopedKey(child.name, graph.name), child);
        }
      }
    }
    for (const shader of tree.shaders) {
      if (shader.name) {
        this.#shaders.set(shader.name, shader);
        this.#nodes.set(this.#scopedKey(shader.name, ""), shader);
      }
    }
    for (const material of tree.materials) {
      if (material.name) {
        this.#materials.set(material.name, material);
        this.#nodes.set(this.#scopedKey(material.name, ""), material);
      }
    }
    for (const node of tree.nodes) {
      if (node.name && !this.#nodes.has(this.#scopedKey(node.name, ""))) {
        this.#nodes.set(this.#scopedKey(node.name, ""), node);
      }
    }
  }

  getDocumentNodeDefs(): Map<string, MaterialXNodeDef> {
    return this.#nodeDefs;
  }

  getScope(): string {
    return this.#scopeStack[this.#scopeStack.length - 1] ?? "";
  }

  isInScope(scope: string): boolean {
    return this.#scopeStack.includes(scope);
  }

  withScope<T>(scope: string, callback: () => T): T {
    this.#scopeStack.push(scope);
    try {
      return callback();
    } finally {
      this.#scopeStack.pop();
    }
  }

  addMaterialXNode(
    name: string,
    node: MaterialXParsedNode,
    scope = this.getScope(),
  ): void {
    this.#nodes.set(this.#scopedKey(name, scope), node);
  }

  getMaterialXNode(
    name: string,
    scope = this.getScope(),
  ): MaterialXParsedNode | undefined {
    return (
      this.#nodes.get(this.#scopedKey(name, scope)) ??
      this.#nodes.get(this.#scopedKey(name, ""))
    );
  }

  getCachedNode(name: string, scope = this.getScope()): TslNode | undefined {
    return this.#compiledCache.get(this.#scopedKey(name, scope));
  }

  setCachedNode(
    name: string,
    value: TslNode,
    scope = this.getScope(),
  ): TslNode {
    this.#compiledCache.set(this.#scopedKey(name, scope), value);
    return value;
  }

  getInterfaceInput(
    name: string,
    scope = this.getScope(),
  ): MaterialXParsedPort | undefined {
    if (!scope) return undefined;
    const graph = this.#nodegraphs.get(scope);
    return graph?.inputs.find((input) => input.name === name);
  }

  getInterfaceNode(name: string, scope = this.getScope()): TslNode | undefined {
    const port = this.getInterfaceInput(name, scope);
    if (!port) return undefined;
    return this.withScope(scope, () => this.#resolvePort(port));
  }

  getGraphOutput(graphName: string, outputName?: string): TslNode | undefined {
    const graph = this.#nodegraphs.get(graphName);
    if (!graph) return undefined;
    const output =
      outputName === undefined
        ? graph.outputs[0]
        : graph.outputs.find((out) => out.name === outputName);
    if (!output) return undefined;
    return this.withScope(graphName, () => this.#resolvePort(output));
  }

  #resolvePort(port: Partial<MaterialXParsedPort>): TslNode | undefined {
    if (this.#activePorts.has(port) || this.#activePorts.size >= 128) {
      const message = "Cyclic or deeply nested MaterialX graph.";
      this.log.add("error", MaterialXLogCodes.CYCLIC_GRAPH, message, {
        scope: this.getScope(),
        port: port.name,
      });
      throw new Error(message);
    }
    this.#activePorts.add(port);
    try {
      return this.#compilePort(port);
    } finally {
      this.#activePorts.delete(port);
    }
  }

  #compilePort(port: Partial<MaterialXParsedPort>): TslNode | undefined {
    if (port.nodegraph) {
      return this.getGraphOutput(port.nodegraph, port.output);
    }
    if (port.interfacename) {
      return this.getInterfaceNode(port.interfacename);
    }
    if (port.nodename) {
      const target = this.getMaterialXNode(port.nodename);
      if (target) return this.parseNode(target);
      this.log.add(
        "warning",
        MaterialXLogCodes.UNKNOWN_NODE,
        `Referenced MaterialX node "${port.nodename}" was not found in scope "${this.getScope()}".`,
        { nodename: port.nodename, scope: this.getScope() },
      );
      return undefined;
    }
    if (port.value !== undefined) {
      return compileNodeFromRegistry(
        this.compileRegistry,
        {
          category: "constant",
          type: port.type,
          inputs: [
            { name: "value", type: port.type ?? "float", value: port.value },
          ],
        },
        { log: this.log },
      );
    }
    return undefined;
  }

  parseNode(node: MaterialXParsedNode): TslNode {
    const cacheKey = node.name || `${node.category}:${node.type}`;
    const cached = this.getCachedNode(cacheKey);
    if (cached) return cached;
    const compiled = compileNodeFromRegistry(this.compileRegistry, node, {
      log: this.log,
      resolveInput: (port) => this.#resolvePort(port),
      resolveImage: (input) => this.#loadImage(input),
    });
    return this.setCachedNode(cacheKey, compiled);
  }

  resolveImplementationShader(
    materialName: string,
  ): MaterialXParsedNode | undefined {
    const material = this.#materials.get(materialName);
    if (material) {
      const shaderPort = material.inputs.find(
        (input) => input.name === "surfaceshader",
      );
      if (shaderPort?.nodename) {
        return this.#shaders.get(shaderPort.nodename);
      }
    }
    return this.#shaders.get(materialName);
  }

  setImplementationMaterial(
    name: string,
    material: MeshPhysicalMaterial | MeshBasicMaterial,
  ): void {
    this.#materialCache.set(name, material);
  }

  compileImplementation(
    name: string,
  ): MeshPhysicalMaterial | MeshBasicMaterial {
    const existing = this.#materialCache.get(name);
    if (existing) return existing;
    const shader = this.resolveImplementationShader(name);
    if (!shader) {
      this.log.add(
        "warning",
        MaterialXLogCodes.UNKNOWN_NODE,
        `MaterialX implementation "${name}" not found; returning default MeshPhysicalMaterial.`,
        { name },
      );
      const fallback = new MeshPhysicalMaterial();
      this.#materialCache.set(name, fallback);
      return fallback;
    }

    const material =
      shader.category === "surface_unlit"
        ? new MeshBasicMaterial()
        : new MeshPhysicalMaterial();
    material.name = name;

    const evaluated: Record<string, MaterialXSurfaceValue> = Object.create(
      null,
    ) as Record<string, MaterialXSurfaceValue>;
    const mapper = getSurfaceMapper(shader.category);
    try {
      for (const input of shader.inputs) {
        if (input.nodename || input.nodegraph || input.interfacename) {
          const node = this.#resolvePort(input);
          const image = node && this.#images.get(node);
          const baseColor =
            input.name === "base_color" ||
            (shader.category === "surface_unlit" &&
              input.name === "emission_color");
          if (baseColor && image && image.channel !== undefined) {
            image.texture.channel = image.channel;
            material.map = image.texture;
            evaluated[input.name] = [1, 1, 1];
            continue;
          }
          const value = node && !image ? materialXConstant(node) : undefined;
          if (value) {
            evaluated[input.name] =
              input.type === "boolean"
                ? Boolean(value[0])
                : value.length === 1
                  ? value[0]
                  : value;
          } else {
            this.log.add(
              "warning",
              MaterialXLogCodes.UNSUPPORTED_FEATURE,
              "Unsupported MaterialX expression for surface input " +
                input.name +
                ".",
              { shader: shader.name, input: input.name },
            );
          }
        } else if (input.value !== undefined) {
          evaluated[input.name] = parseNumericValue(input.value, input.type);
        }
      }
      if (mapper) mapper(material, evaluated);
    } catch (error) {
      material.dispose();
      throw error;
    }

    const materialNode = this.#materials.get(name);
    const dispPort = materialNode?.inputs.find(
      (i) => i.name === "displacementshader",
    );
    if (dispPort?.nodename) {
      const dispShader = this.#shaders.get(dispPort.nodename);
      if (dispShader) {
        const dispInputs: Record<string, MaterialXSurfaceValue> = Object.create(
          null,
        ) as Record<string, MaterialXSurfaceValue>;
        for (const inp of dispShader.inputs) {
          if (inp.value !== undefined) {
            dispInputs[inp.name] = parseNumericValue(inp.value, inp.type);
          }
        }
        applyDisplacement(material, dispInputs);
        this.log.add(
          "warning",
          MaterialXLogCodes.UNSUPPORTED_FEATURE,
          "MaterialX displacement is unsupported by compatibility materials. The authored values are retained as metadata.",
          { shader: dispShader.name, material: name },
        );
      }
    }

    this.#materialCache.set(name, material);
    return material;
  }

  resolveTextureURI(uri: string): string {
    if (!uri) return uri;
    const archived = this.#archiveResolver?.(uri);
    if (archived) return archived.url;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri)) return uri;
    const prefix = this.#tree?.fileprefix ?? "";
    const joined = prefix ? `${prefix}${uri}` : uri;
    if (!this.basePath) return joined;
    try {
      return new URL(joined, this.basePath).href;
    } catch {
      return `${this.basePath.replace(/\/+$/, "")}/${joined.replace(/^\/+/, "")}`;
    }
  }

  #loadImage(input: MaterialXImageInput): TslNode {
    const texture = new Texture();
    const colorspace = (
      input.colorspace ??
      this.#tree?.colorspace ??
      ""
    ).toLowerCase();
    if (colorspace === "srgb_texture" || colorspace === "srgb")
      texture.colorSpace = "srgb";
    const coord = input.texcoord ?? uv();
    const expression = materialXExpression(coord);
    const uvNode = expression.graph.nodes[expression.output];
    const channel =
      uvNode.kind === "attribute"
        ? uvNode.name === "uv"
          ? 0
          : uvNode.name === "uv1"
            ? 1
            : undefined
        : undefined;
    const components = getComponentCountForType(input.type);
    const node = nativeTslNode((builder) => {
      const sample = builder.texture(texture.native, coord.build(builder));
      return components > 0 && components < 4
        ? sample.swizzle("xyzw".slice(0, components))
        : sample;
    });
    this.#images.set(node, { texture, channel });
    const resource = this.#archiveResolver?.(input.file);
    const uri = resource?.url ?? this.resolveTextureURI(input.file);
    const pending = this.#pendingResources;
    const job: Promise<void> = (async () => {
      const response = resource
        ? new Response(Uint8Array.from(await resource.readBytes()))
        : await fetch(uri);
      if (!response.ok) throw new Error("HTTP " + response.status);
      const loader = createImageLoader(
        (data) => {
          const decode = (
            globalThis as {
              createImageBitmap?: (blob: Blob) => Promise<ImageBitmapLike>;
            }
          ).createImageBitmap;
          if (!decode)
            throw new Error(
              "MaterialX image decoding requires createImageBitmap.",
            );
          return decode(new Blob([data]));
        },
        { name: "materialx-image", probe: probeImage, requireProbe: true },
      );
      const { bitmap } = await loader.load(response, uri);
      texture.image = bitmap;
      texture.needsUpdate = true;
    })()
      .catch((error: unknown) => {
        this.log.add(
          "warning",
          MaterialXLogCodes.MISSING_RESOURCE,
          "Could not load MaterialX image " + input.file + ".",
          { uri, error: String(error) },
        );
      })
      .finally(() => {
        pending.delete(job);
      });
    pending.add(job);
    return node;
  }

  async waitForResources(): Promise<void> {
    await Promise.all(this.#pendingResources);
  }
}
