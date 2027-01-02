import { analyzeShaderGraph, type ShaderGraph } from "@fourjs/materials";

/** Serialized inspector TSL shader graph entry managed by {@link TSLGraphLoader}. */
export interface TSLGraphRecord {
  id?: string;
  name?: string;
  nodes?: unknown[];
  edges?: unknown[];
  code?: string;
  shaderGraph?: ShaderGraph;
  [key: string]: unknown;
}

/** Parsed graphs and generated code map returned by {@link TSLGraphLoader.parse}. */
export interface TSLGraphBundle {
  graphs: Record<string, TSLGraphRecord>;
  codes: Record<string, string>;
}

interface MaterialLike {
  name?: string;
  uuid?: string;
  userData?: Record<string, unknown>;
}

const graphRegistry = new Map<string, TSLGraphRecord>();
const codeRegistry = new Map<string, string>();

function validateGraph(graph: TSLGraphRecord): TSLGraphRecord {
  if (graph.shaderGraph) {
    analyzeShaderGraph(graph.shaderGraph);
  }
  return structuredClone(graph);
}

function isMaterialList(
  value:
    | readonly MaterialLike[]
    | {
        traverse?(
          cb: (obj: { material?: MaterialLike | MaterialLike[] }) => void,
        ): void;
      },
): value is readonly MaterialLike[] {
  return Array.isArray(value);
}

/** Static registry and parser for inspector TSL shader graphs and native ShaderGraph payloads. */
export class TSLGraphLoader {
  static clearGraphs(): void {
    graphRegistry.clear();
    codeRegistry.clear();
  }

  static deleteGraph(id: string): boolean {
    codeRegistry.delete(id);
    return graphRegistry.delete(id);
  }

  static getGraph(id: string): TSLGraphRecord | undefined {
    const found = graphRegistry.get(id);
    return found ? structuredClone(found) : undefined;
  }

  static hasGraphs(): boolean {
    return graphRegistry.size > 0;
  }

  static setGraph(id: string, graph: TSLGraphRecord): void {
    const copy = validateGraph(graph);
    graphRegistry.set(id, copy);
    if (typeof copy.code === "string") {
      codeRegistry.set(id, copy.code);
    } else codeRegistry.delete(id);
  }

  static setGraphs(graphs: Record<string, TSLGraphRecord>): void {
    for (const [id, graph] of Object.entries(graphs)) {
      TSLGraphLoader.setGraph(id, graph);
    }
  }

  static getCodes(): Record<string, string> {
    return Object.fromEntries(codeRegistry.entries());
  }

  static setCodes(codes: Record<string, string>): void {
    for (const [id, code] of Object.entries(codes)) {
      codeRegistry.set(id, String(code));
    }
  }

  /** Loads a JSON graph bundle from a `data:` URL or via `fetch`. */
  load(
    url: string,
    onLoad?: (bundle: TSLGraphBundle) => void,
    _onProgress?: (event: unknown) => void,
    onError?: (error: unknown) => void,
  ): Promise<TSLGraphBundle> | TSLGraphBundle {
    if (url.startsWith("data:")) {
      try {
        const comma = url.indexOf(",");
        if (comma === -1) throw new URIError("Invalid graph data URL.");
        let payload = decodeURIComponent(url.slice(comma + 1));
        if (url.slice(0, comma).toLowerCase().endsWith(";base64")) {
          const binary = atob(payload);
          payload = new TextDecoder("utf-8", { fatal: true }).decode(
            Uint8Array.from(binary, (char) => char.charCodeAt(0)),
          );
        }
        const parsed = this.parse(payload);
        onLoad?.(parsed);
        return parsed;
      } catch (error) {
        onError?.(error);
        throw error;
      }
    }
    return fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        const parsed = this.parse(text);
        onLoad?.(parsed);
        return parsed;
      })
      .catch((error) => {
        onError?.(error);
        throw error;
      });
  }

  /** Parses a JSON string or object into graphs/codes and registers them. */
  parse(input: string | Partial<TSLGraphBundle>): TSLGraphBundle {
    const raw =
      typeof input === "string"
        ? (JSON.parse(input) as Partial<TSLGraphBundle>)
        : input;
    const graphs: Record<string, TSLGraphRecord> = {};
    const codes: Record<string, string> = {};
    if (raw.graphs && typeof raw.graphs === "object") {
      for (const [id, graph] of Object.entries(raw.graphs)) {
        const copy = validateGraph(graph);
        graphs[id] = copy;
        TSLGraphLoader.setGraph(id, copy);
      }
    }
    if (raw.codes && typeof raw.codes === "object") {
      for (const [id, code] of Object.entries(raw.codes)) {
        codes[id] = String(code);
      }
      TSLGraphLoader.setCodes(codes);
    }
    return { graphs, codes };
  }

  /** Resolves and binds a registered TSL graph to a single material. */
  parseMaterial(
    material: MaterialLike,
    id?: string,
  ): { id: string | null; graph: TSLGraphRecord | null; code: string | null } {
    const key =
      id ??
      (typeof material.userData?.tslGraphId === "string"
        ? material.userData.tslGraphId
        : material.name || material.uuid || "");
    const graph = key ? (TSLGraphLoader.getGraph(key) ?? null) : null;
    const code = key ? (codeRegistry.get(key) ?? graph?.code ?? null) : null;
    if (graph) {
      material.userData ??= {};
      material.userData.tslGraph = graph;
    }
    return { id: graph ? key : null, graph, code };
  }

  /** Resolves registered TSL graphs across an array of materials or a scene object. */
  parseMaterials(
    materialsOrScene:
      | readonly MaterialLike[]
      | {
          traverse?(
            cb: (obj: { material?: MaterialLike | MaterialLike[] }) => void,
          ): void;
        },
  ): Array<{
    id: string | null;
    graph: TSLGraphRecord | null;
    code: string | null;
  }> {
    const list: MaterialLike[] = [];
    if (isMaterialList(materialsOrScene)) {
      list.push(...materialsOrScene);
    } else if (
      materialsOrScene &&
      "traverse" in materialsOrScene &&
      typeof materialsOrScene.traverse === "function"
    ) {
      materialsOrScene.traverse((obj) => {
        if (!obj.material) return;
        if (Array.isArray(obj.material)) list.push(...obj.material);
        else list.push(obj.material);
      });
    }
    return list.map((mat) => this.parseMaterial(mat));
  }
}
