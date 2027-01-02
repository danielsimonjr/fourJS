/* oxlint-disable import/no-default-export -- Three.js r187 TSLGraphEditor.js exports default only. */
import {
  analyzeShaderGraph,
  NodeMaterial,
  SHADER_VALUE_COMPONENTS,
  type ShaderGraph,
} from "@fourjs/materials";
import { MeshMaterialView } from "../../../../basic.js";
import { TSLGraphLoader, type TSLGraphRecord } from "./TSLGraphLoader.js";

interface MaterialLike {
  name?: string;
  uuid?: string;
  userData?: Record<string, unknown>;
  needsUpdate?: boolean;
}

const graphFields = ["tslGraph", "tslGraphApplied"] as const;

interface MaterialSnapshot {
  fields: Map<(typeof graphFields)[number], unknown>;
  shaderGraph?: ShaderGraph;
}

function evaluateColor(
  graph: ShaderGraph,
  inputs: Record<string, unknown>,
): readonly number[] {
  const analysis = analyzeShaderGraph(graph);
  const values: Array<readonly number[]> = [];
  graph.nodes.forEach((node, index) => {
    if (!analysis.colorReachable[index]) return;
    switch (node.kind) {
      case "constant":
        values[index] = [...node.value];
        return;
      case "uniform": {
        const input = Object.hasOwn(inputs, node.name)
          ? inputs[node.name]
          : undefined;
        const count = SHADER_VALUE_COMPONENTS[node.type];
        const value: unknown[] =
          input === undefined
            ? Array<number>(count).fill(0)
            : typeof input === "number"
              ? [input]
              : Array.isArray(input)
                ? (input as unknown[])
                : [];
        if (
          value.length !== count ||
          !value.every((part): part is number => Number.isFinite(part))
        )
          throw new TypeError("Invalid graph uniform: " + node.name);
        values[index] = [...value];
        return;
      }
      case "compose":
        values[index] = node.parts.flatMap((part) => values[part]);
        return;
      case "swizzle":
        values[index] = Array.from(
          node.pattern,
          (axis) => values[node.source]["xyzw".indexOf(axis)],
        );
        return;
      case "select":
        values[index] =
          values[graph.defines?.[node.define] ? node.then : node.otherwise];
        return;
      default:
        throw new TypeError(
          "Unsupported shader node for CPU evaluation: " + node.kind,
        );
    }
  });
  return values[graph.color];
}

interface EditorMessage {
  id?: string;
  command: string;
  payload?: Record<string, unknown>;
}

interface EditorResponse {
  id?: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

/** Visual TSL shader graph inspector extension compatible with Three.js r187. */
export default class TSLGraphEditor {
  readonly name = "TSL Graph";
  inspector: unknown = null;
  material: MaterialLike | null = null;
  #activeId: string | null = null;
  readonly #graphs = new Map<string, TSLGraphRecord>();
  readonly #codes = new Map<string, string>();
  readonly #originals = new WeakMap<MaterialLike, MaterialSnapshot>();
  readonly #shaderEdits = new WeakSet<MaterialLike>();
  readonly #eventListeners = new Map<string, Set<(payload: unknown) => void>>();
  readonly #responseListeners = new Set<(response: EditorResponse) => void>();

  /** Attaches this extension to an inspector host. */
  init(inspector: unknown): void {
    this.inspector = inspector;
    this.#emit("init", { inspector });
  }

  /** Selects a target material and snapshots its graph fields for restore. */
  setMaterial(material: MaterialLike | null): void {
    if (material && !this.#originals.has(material)) {
      const fields: MaterialSnapshot["fields"] = new Map();
      const userData = material.userData;
      for (const key of graphFields) {
        if (userData && Object.hasOwn(userData, key))
          fields.set(key, userData[key]);
      }
      const rendered: unknown =
        material instanceof MeshMaterialView
          ? material.renderMaterial
          : undefined;
      this.#originals.set(material, {
        fields,
        shaderGraph:
          rendered instanceof NodeMaterial ? rendered.graph : undefined,
      });
    }
    this.material = material;
    this.#emit("material", { material });
  }

  /** Restores the target material's pre-edit state. */
  restoreMaterial(material: MaterialLike | null = this.material): void {
    if (!material) return;
    const saved = this.#originals.get(material);
    if (saved) {
      if (
        this.#shaderEdits.delete(material) &&
        material instanceof MeshMaterialView
      ) {
        material.setInspectorShaderGraph(saved.shaderGraph);
      }
      if (saved.fields.size > 0) material.userData ??= {};
      if (material.userData) {
        for (const key of graphFields) {
          if (saved.fields.has(key))
            material.userData[key] = saved.fields.get(key);
          else delete material.userData[key];
        }
      }
    }
    material.needsUpdate = true;
    this.#emit("restore", { material });
  }

  /** Loads and registers a graph record (or looks up an existing id in {@link TSLGraphLoader}). */
  loadGraph(graphOrId: string | TSLGraphRecord): TSLGraphRecord | null {
    const graph =
      typeof graphOrId === "string"
        ? (this.#graphs.get(graphOrId) ??
          TSLGraphLoader.getGraph(graphOrId) ??
          null)
        : structuredClone(graphOrId);
    if (!graph) return null;
    const id = graph.id ?? graph.name ?? `graph-${this.#graphs.size + 1}`;
    graph.id = id;
    TSLGraphLoader.setGraph(id, graph);
    this.#graphs.set(id, graph);
    if (typeof graph.code === "string") this.#codes.set(id, graph.code);
    else this.#codes.delete(id);
    this.#activeId = id;
    this.#emit("loadGraph", { id, graph });
    return structuredClone(graph);
  }

  /** Returns true when at least one graph is loaded in this editor or the shared loader. */
  hasGraphs(): boolean {
    return this.#graphs.size > 0 || TSLGraphLoader.hasGraphs();
  }

  /** Returns the graph record for `id` (or the active graph). */
  getGraph(id: string | null = this.#activeId): TSLGraphRecord | undefined {
    if (!id) return undefined;
    const local = this.#graphs.get(id);
    return local ? structuredClone(local) : TSLGraphLoader.getGraph(id);
  }

  /** Returns the generated source string for `id` (or the active graph). */
  getCode(id: string | null = this.#activeId): string | undefined {
    if (!id) return undefined;
    return (
      this.#codes.get(id) ??
      this.#graphs.get(id)?.code ??
      TSLGraphLoader.getCodes()[id]
    );
  }

  /** Returns a map of all stored graph source strings. */
  getCodes(): Record<string, string> {
    return {
      ...TSLGraphLoader.getCodes(),
      ...Object.fromEntries(this.#codes.entries()),
    };
  }

  /**
   * Returns a safe, sandbox-free evaluator function for the registered graph
   * (no `eval` or `new Function`, complying with fourJS §96 security rules).
   */
  getTSLFunction(
    id: string | null = this.#activeId,
  ): (inputs?: Record<string, unknown>) => Record<string, unknown> {
    const graph = this.getGraph(id);
    return (inputs: Record<string, unknown> = {}) => {
      if (!graph) return { ...inputs };
      if (graph.shaderGraph)
        return { ...inputs, color: evaluateColor(graph.shaderGraph, inputs) };
      const result: Record<string, unknown> = { ...inputs };
      if (Array.isArray(graph.nodes)) {
        for (const node of graph.nodes) {
          if (
            node &&
            typeof node === "object" &&
            "id" in node &&
            "value" in node &&
            typeof (node as { id?: unknown }).id === "string"
          ) {
            result[(node as { id: string }).id] = (
              node as { value: unknown }
            ).value;
          }
        }
      }
      return result;
    };
  }

  /** Applies a graph to the specified (or active) material and emits an `apply` event. */
  apply(
    material: MaterialLike | null = this.material,
    graphOrId?: string | TSLGraphRecord,
  ): boolean {
    const graph =
      graphOrId !== undefined
        ? this.loadGraph(graphOrId)
        : (this.getGraph(this.#activeId) ?? null);
    if (!material || !graph) return false;
    if (
      graph.shaderGraph &&
      (!(material instanceof MeshMaterialView) ||
        graph.shaderGraph.domain !== "surface")
    ) {
      throw new TypeError(
        "Native surface graphs require a supported mesh material.",
      );
    }
    if (!this.#originals.has(material)) {
      this.setMaterial(material);
    }
    if (material instanceof MeshMaterialView && graph.shaderGraph) {
      material.setInspectorShaderGraph(graph.shaderGraph);
      this.#shaderEdits.add(material);
    } else if (
      this.#shaderEdits.delete(material) &&
      material instanceof MeshMaterialView
    ) {
      material.setInspectorShaderGraph(
        this.#originals.get(material)?.shaderGraph,
      );
    }
    material.userData ??= {};
    material.userData.tslGraph = structuredClone(graph);
    material.userData.tslGraphApplied = true;
    material.needsUpdate = true;
    this.#emit("apply", { material, graph });
    return true;
  }

  /** Dispatches a structured editor command and returns its result. */
  command(name: string, payload: Record<string, unknown> = {}): unknown {
    if (name === "getGraph") {
      return this.getGraph(
        typeof payload.id === "string" ? payload.id : this.#activeId,
      );
    }
    if (name === "getCode") {
      return this.getCode(
        typeof payload.id === "string" ? payload.id : this.#activeId,
      );
    }
    if (name === "getCodes") return this.getCodes();
    if (name === "hasGraphs") return this.hasGraphs();
    if (name === "loadGraph" && payload.graph) {
      return this.loadGraph(payload.graph as TSLGraphRecord);
    }
    if (name === "apply") {
      return this.apply(
        this.material,
        payload.graph as TSLGraphRecord | undefined,
      );
    }
    if (name === "restoreMaterial") {
      this.restoreMaterial();
      return true;
    }
    return undefined;
  }

  /** Subscribes a listener to an editor lifecycle event (`init`, `apply`, `loadGraph`, `restore`). */
  onEvent(event: string, listener: (payload: unknown) => void): () => void {
    let set = this.#eventListeners.get(event);
    if (!set) {
      set = new Set();
      this.#eventListeners.set(event, set);
    }
    set.add(listener);
    return () => set?.delete(listener);
  }

  /** Handles an incoming RPC-style editor message and notifies response listeners. */
  onMessage(message: EditorMessage): EditorResponse {
    try {
      const result = this.command(message.command, message.payload ?? {});
      const response: EditorResponse = {
        ...(message.id !== undefined && { id: message.id }),
        ok: true,
        result,
      };
      for (const listener of this.#responseListeners) listener(response);
      return response;
    } catch (error) {
      const response: EditorResponse = {
        ...(message.id !== undefined && { id: message.id }),
        ok: false,
        error: String(error),
      };
      for (const listener of this.#responseListeners) listener(response);
      return response;
    }
  }

  /** Registers a response listener (or forwards a response object to existing listeners). */
  onResponse(
    listenerOrResponse: ((response: EditorResponse) => void) | EditorResponse,
  ): (() => void) | void {
    if (typeof listenerOrResponse === "function") {
      this.#responseListeners.add(listenerOrResponse);
      return () => this.#responseListeners.delete(listenerOrResponse);
    }
    for (const listener of this.#responseListeners) {
      listener(listenerOrResponse);
    }
  }

  #emit(event: string, payload: unknown): void {
    const set = this.#eventListeners.get(event);
    if (!set) return;
    for (const listener of set) listener(payload);
  }
}
