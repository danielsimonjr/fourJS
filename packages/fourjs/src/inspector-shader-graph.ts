import { InspectorGraphCanvas } from "./inspector-graph-canvas.js";
import type { Camera, Node } from "@fourjs/scene";
import type { SceneRayHit } from "./scene-raycaster.js";
import {
  ShaderGraphScenePicker,
  type GraphPickingSurface,
} from "./inspector-graph-picker.js";
import {
  SHADER_VALUE_COMPONENTS,
  analyzeShaderGraph,
  freezeShaderGraph,
  forEachShaderNodeReference,
  type ShaderGraph,
  type ShaderNode,
} from "@fourjs/materials";
import {
  ParameterInspector,
  type ParameterElement,
} from "./inspector-parameters.js";
import type { InspectorStorage } from "./inspector-settings.js";

/** Per-draw uniform storage used by a graph owner, including a native NodeMaterial. */
export interface InspectorUniformBinding {
  /** Reads the current scalar or vector components in shader order. */
  getUniform(name: string): ArrayLike<number>;
  /** Applies the entire value for the next draw. */
  setUniform(name: string, value: readonly number[]): void;
}

interface Entry {
  graph: ShaderGraph;
  original: ShaderGraph;
  apply: (graph: ShaderGraph) => void;
  uniforms?: () => InspectorUniformBinding;
}
const storagePrefix = "fourjs-inspector-graph:";

function snapshot(graph: ShaderGraph): ShaderGraph {
  // Validate before taking ownership. Freezing a shared caller graph would freeze its nodes too.
  analyzeShaderGraph(graph);
  return freezeShaderGraph(structuredClone(graph));
}

/** Edits registered native shader graphs and publishes validated changes to their owners. */
export class ShaderGraphInspector {
  readonly #root: ParameterElement;
  readonly #canvas: InspectorGraphCanvas;
  readonly #controls: ParameterInspector;
  readonly #panel: ParameterElement;
  readonly #nodeInput: ParameterElement;
  readonly #graphInput: ParameterElement;
  readonly #status: ParameterElement;
  readonly #entries = new Map<string, Entry>();
  #selected = "";
  #node = 0;
  #list?: ParameterInspector;
  #nodes?: ParameterInspector;
  #disposed = false;
  #picker?: ShaderGraphScenePicker;

  constructor(
    host: ParameterElement,
    private readonly storage?: InspectorStorage,
  ) {
    const doc = host.ownerDocument;
    this.#root = doc.createElement("section");
    this.#root.setAttribute("aria-label", "Shader graph editor");
    host.append(this.#root);
    this.#panel = doc.createElement("div");
    this.#canvas = new InspectorGraphCanvas(this.#root, (id) => {
      this.#node = id;
      this.#refreshNodes();
    });
    this.#root.append(this.#panel);
    this.#nodeInput = doc.createElement("textarea");
    this.#nodeInput.setAttribute("aria-label", "Shader node JSON");
    this.#graphInput = doc.createElement("textarea");
    this.#graphInput.setAttribute("aria-label", "Shader graph JSON");
    this.#status = doc.createElement("output");
    this.#status.setAttribute("aria-live", "polite");
    this.#controls = new ParameterInspector(this.#root, "Shader graph");
    this.#controls.addAction("Replace node", () =>
      this.#run(() => {
        this.#replaceNode(
          JSON.parse(this.#nodeInput.value ?? "") as ShaderNode,
        );
      }),
    );
    this.#controls.addAction("Append node", () =>
      this.#run(() => {
        const node = JSON.parse(this.#nodeInput.value ?? "") as ShaderNode;
        const index = this.graph.nodes.length;
        this.setGraph({ ...this.graph, nodes: [...this.graph.nodes, node] });
        this.#node = index;
        this.#refreshNodes();
      }),
    );
    this.#controls.addAction("Apply graph JSON", () =>
      this.#run(() => this.importGraph(this.#graphInput.value ?? "")),
    );
    this.#controls.addAction("Reset graph", () =>
      this.#run(() => this.reset()),
    );
    this.#root.append(this.#nodeInput, this.#graphInput, this.#status);
  }
  /** Registers a graph and optionally resolves its current material or effect uniform storage after each edit. */
  add(
    name: string,
    graph: ShaderGraph,
    apply: (graph: ShaderGraph) => void,
    uniforms?: () => InspectorUniformBinding,
  ): void {
    if (this.#disposed) throw new Error("Shader graph editor is disposed.");
    if (!name || this.#entries.has(name))
      throw new RangeError("Shader graph names must be nonempty and unique.");
    const original = snapshot(graph);
    let current = original;
    try {
      const saved = this.storage?.getItem(storagePrefix + name);
      if (saved) current = snapshot(JSON.parse(saved) as ShaderGraph);
    } catch {
      // Invalid or unavailable storage leaves the registered graph in place.
    }
    if (current !== original && current.domain === original.domain)
      apply(current);
    else current = original;
    this.#entries.set(name, { original, graph: current, apply, uniforms });
    if (!this.#selected) this.#selected = name;
    this.#refreshList();
  }
  /** Selects an independently editable graph by its registered name. */
  select(name?: string): void {
    if (this.#disposed) throw new Error("Shader graph editor is disposed.");
    if (name !== undefined && !this.#entries.has(name))
      throw new RangeError("Unknown shader graph.");
    this.#picker?.clearHighlight();
    this.#selected = name ?? "";
    this.#node = 0;
    this.#refreshList();
  }
  /** Connects scene picking to this editor. Return the registered graph name for each editable hit. */
  listenToScene(
    surface: GraphPickingSurface,
    getView: () => { scene: Node; camera: Camera } | null,
    graphForHit: (hit: SceneRayHit) => string | undefined,
  ): ShaderGraphScenePicker {
    if (this.#disposed) throw new Error("Shader graph editor is disposed.");
    this.#picker?.dispose();
    this.#picker = new ShaderGraphScenePicker(
      (name) => this.select(name),
      surface,
      getView,
      graphForHit,
    );
    return this.#picker;
  }
  /** Name of the active graph, or undefined after clearing the selection. */
  get selectedName(): string | undefined {
    return this.#selected || undefined;
  }
  /** The immutable graph for the current selection. */
  get graph(): ShaderGraph {
    return this.#entry().graph;
  }
  #entry(): Entry {
    const entry = this.#entries.get(this.#selected);
    if (!entry) throw new Error("Select a registered shader graph first.");
    return entry;
  }
  /** Applies a new graph of the selected domain. A rejected edit preserves the active graph. */
  setGraph(graph: ShaderGraph): void {
    const entry = this.#entry();
    if (graph.domain !== entry.original.domain)
      throw new RangeError(
        "The shader graph domain must match its material or effect.",
      );
    const copy = snapshot(graph);
    entry.apply(copy);
    entry.graph = copy;
    try {
      this.storage?.setItem(
        storagePrefix + this.#selected,
        JSON.stringify(copy),
      );
    } catch {
      /* Editing still works with storage unavailable. */
    }
    this.#refreshNodes();
  }
  /** Parses and applies an exported native graph. */
  importGraph(json: string): void {
    this.setGraph(JSON.parse(json) as ShaderGraph);
  }
  /** Serializes the active native graph. */
  exportGraph(): string {
    return JSON.stringify(this.graph, null, 2);
  }
  /** Restores the graph supplied at registration and clears its saved edits. */
  reset(): void {
    const entry = this.#entry();
    entry.apply(entry.original);
    entry.graph = entry.original;
    try {
      this.storage?.removeItem(storagePrefix + this.#selected);
    } catch {
      /* Optional persistence. */
    }
    this.#refreshNodes();
  }
  #replaceNode(node: ShaderNode): void {
    const graph = this.graph,
      nodes = graph.nodes.slice();
    nodes[this.#node] = node;
    this.setGraph({ ...graph, nodes });
  }
  #run(action: () => void): void {
    try {
      action();
      this.#status.textContent = "";
    } catch (error) {
      this.#status.textContent = String(error);
    }
  }
  #refreshList(): void {
    this.#list?.dispose();
    this.#list = new ParameterInspector(this.#panel, "Graphs");
    this.#list.addChoice(
      "Active graph",
      new Map([...this.#entries.keys()].map((name) => [name, name])),
      () => this.#selected,
      (name) => this.select(name),
    );
    if (!this.#selected) {
      this.#canvas.show(undefined);
      this.#nodes?.dispose();
      this.#nodes = undefined;
      this.#nodeInput.value = "";
      this.#graphInput.value = "";
      this.#status.textContent = "";
      return;
    }
    this.#refreshNodes();
  }
  #refreshNodes(): void {
    this.#nodes?.dispose();
    const graph = this.graph;
    this.#node = Math.min(this.#node, graph.nodes.length - 1);
    this.#canvas.show(graph, this.#node);
    this.#nodes = new ParameterInspector(this.#panel, "Nodes");
    const labels = graph.nodes.map(
      (node, i) => [`${i} · ${node.kind}`, i] as const,
    );
    this.#nodes.addChoice(
      "Selected node",
      new Map(labels),
      () => this.#node,
      (i) => {
        this.#node = i;
        this.#refreshNodes();
      },
    );
    const { nodeTypes, reflection } = analyzeShaderGraph(graph);
    this.#nodes.addChoice(
      "Fragment color",
      new Map(labels.filter(([, i]) => nodeTypes[i] === "vec4")),
      () => graph.color,
      (i) => this.#run(() => this.setGraph({ ...graph, color: i })),
    );
    const selected = graph.nodes[this.#node];
    if (selected.kind === "constant") {
      selected.value.forEach((value, i) =>
        this.#nodes!.addNumber(
          "Component " + (i + 1),
          () => value,
          (v) =>
            this.#run(() => {
              const updated = selected.value.slice();
              updated[i] = v;
              this.#replaceNode({ ...selected, value: updated });
            }),
        ),
      );
    } else {
      const earlier = new Map(labels.slice(0, this.#node));
      const fields: Record<string, unknown> = { ...selected };
      forEachShaderNodeReference(selected, (source, field, index) => {
        const name = field[0].toUpperCase() + field.slice(1);
        const label =
          index === undefined
            ? name + " input"
            : (field === "grad" ? "Gradient" : name.slice(0, -1)) +
              " " +
              (index + 1);
        const value = fields[field];
        this.#nodes!.addChoice(
          label,
          earlier,
          () => source,
          (id) =>
            this.#run(() => {
              const updated = Array.isArray(value)
                ? value.map((old: unknown, i: number) =>
                    i === index ? id : old,
                  )
                : id;
              this.#replaceNode({ ...selected, [field]: updated });
            }),
        );
      });
    }
    const binding = this.#entry().uniforms;
    if (binding) {
      for (const { name, type } of reflection.uniforms) {
        const count = SHADER_VALUE_COMPONENTS[type];
        for (let i = 0; i < count; i++) {
          let label = name;
          if (type.startsWith("mat")) {
            const width = Math.sqrt(count);
            label += `[${Math.floor(i / width)}][${i % width}]`;
          } else if (count > 1) label += "." + "xyzw"[i];
          this.#nodes.addNumber(
            label,
            () => binding().getUniform(name)[i],
            (value) =>
              this.#run(() => {
                const target = binding();
                const components = Array.from(target.getUniform(name));
                components[i] = value;
                target.setUniform(name, components);
              }),
          );
        }
      }
    }
    this.#nodeInput.value = JSON.stringify(graph.nodes[this.#node], null, 2);
    this.#graphInput.value = this.exportGraph();
    this.#status.textContent = "";
  }
  /** Reads the selected graph's current values into the live controls after an application-side edit. */
  refresh(): void {
    this.#nodes?.refresh();
  }
  /** Disconnects the editor's controls. Registered graphs and materials remain owned by the application. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#picker?.dispose();
    this.#canvas.dispose();
    this.#nodes?.dispose();
    this.#list?.dispose();
    this.#controls.dispose();
    this.#entries.clear();
    this.#root.remove();
  }
}
