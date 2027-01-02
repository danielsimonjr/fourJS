/**
 * Visual DAG node graph editor widget for `@fourjs/ui` — suited to shader/TSL,
 * material, compositor, and behavior graph authoring in 2D/3D studio tools.
 */

import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";

import { idSequence, suppliedIds } from "./authoring-ids.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Direction of a {@link NodeGraphPort}. */
export type NodeGraphPortDirection = "input" | "output";

/** Typed input or output port on a {@link NodeGraphNode}. */
export interface NodeGraphPort {
  /** Port identifier, unique within its owning node. */
  readonly id: string;
  /** Display label for the port. */
  readonly label: string;
  /** Whether the port receives (`"input"`) or produces (`"output"`) data. */
  readonly direction: NodeGraphPortDirection;
  /** Semantic value type string (e.g. `"float"`, `"vec3"`, `"texture"`, `"any"`). */
  readonly dataType: string;
  /** Whether an input port accepts multiple incoming connections. Default `false`. */
  readonly multiple?: boolean;
}

/** Node inside a {@link NodeGraphWidget}. */
export interface NodeGraphNode {
  /** Unique node identifier. */
  readonly id: string;
  /** Display title of the node. */
  title: string;
  /** Semantic node kind/type key (e.g. `"sampler"`, `"math"`, `"surface"`). */
  readonly kind: string;
  /** Graph-space X coordinate. */
  x: number;
  /** Graph-space Y coordinate. */
  y: number;
  /** Graph-space node width. */
  width: number;
  /** Graph-space node height. */
  height: number;
  /** Declared input ports. */
  readonly inputs: readonly NodeGraphPort[];
  /** Declared output ports. */
  readonly outputs: readonly NodeGraphPort[];
  /** Optional user data supported by the structured clone algorithm. */
  data?: Record<string, unknown>;
  /** Whether the node body is visually collapsed. */
  collapsed: boolean;
}

/** Initializer passed to {@link NodeGraphWidget.addNode} or {@link NodeGraphWidgetOptions.nodes}. */
export interface NodeGraphNodeInit {
  /** Optional explicit node identifier (auto-generated when omitted). */
  readonly id?: string;
  /** Display title of the node. */
  readonly title: string;
  /** Semantic node kind/type key. */
  readonly kind: string;
  /** Initial graph-space X coordinate. */
  readonly x: number;
  /** Initial graph-space Y coordinate. */
  readonly y: number;
  /** Initial width in graph units. Default `180`. */
  readonly width?: number;
  /** Initial height in graph units. Default `96`. */
  readonly height?: number;
  /** Input port declarations. */
  readonly inputs?: readonly NodeGraphPort[];
  /** Output port declarations. */
  readonly outputs?: readonly NodeGraphPort[];
  /** Optional user data supported by the structured clone algorithm. */
  readonly data?: Record<string, unknown>;
  /** Whether the node starts collapsed. Default `false`. */
  readonly collapsed?: boolean;
}

/** Directed connection between an output port and an input port in a {@link NodeGraphWidget}. */
export interface NodeGraphEdge {
  /** Unique edge identifier. */
  readonly id: string;
  /** Source node identifier. */
  readonly fromNodeId: string;
  /** Source output port identifier. */
  readonly fromPortId: string;
  /** Target node identifier. */
  readonly toNodeId: string;
  /** Target input port identifier. */
  readonly toPortId: string;
}

/** Visual comment/backdrop group frame inside a {@link NodeGraphWidget}. */
export interface NodeGraphGroup {
  /** Unique group identifier. */
  readonly id: string;
  /** Group header title. */
  title: string;
  /** Graph-space X coordinate. */
  x: number;
  /** Graph-space Y coordinate. */
  y: number;
  /** Graph-space width. */
  width: number;
  /** Graph-space height. */
  height: number;
}

/** Initializer for {@link NodeGraphWidget.addGroup}. */
export interface NodeGraphGroupInit {
  /** Optional explicit group identifier. */
  readonly id?: string;
  /** Group title. */
  readonly title: string;
  /** Graph-space X coordinate. */
  readonly x: number;
  /** Graph-space Y coordinate. */
  readonly y: number;
  /** Graph-space width. */
  readonly width: number;
  /** Graph-space height. */
  readonly height: number;
}

/** Pan/zoom transform of a {@link NodeGraphWidget} viewport. */
export interface NodeGraphViewport {
  /** Screen-space horizontal pan offset. */
  panX: number;
  /** Screen-space vertical pan offset. */
  panY: number;
  /** Scale factor (`screen = graph * zoom + pan`). */
  zoom: number;
}

/** Plain 2D point returned by coordinate conversion helpers. */
export interface NodeGraphPoint {
  /** Horizontal coordinate. */
  readonly x: number;
  /** Vertical coordinate. */
  readonly y: number;
}

/** Serializable graph state used for undo/redo and persistence. */
export interface NodeGraphSnapshot {
  /** Cloned nodes. */
  readonly nodes: readonly NodeGraphNode[];
  /** Cloned edges. */
  readonly edges: readonly NodeGraphEdge[];
  /** Cloned groups. */
  readonly groups: readonly NodeGraphGroup[];
  /** Cloned viewport transform. */
  readonly viewport: NodeGraphViewport;
}

/** Event payload emitted whenever a {@link NodeGraphWidget} mutates. */
export interface NodeGraphChangeEvent {
  /** Current nodes in insertion order. */
  readonly nodes: readonly NodeGraphNode[];
  /** Current directed edges. */
  readonly edges: readonly NodeGraphEdge[];
  /** Currently selected node identifiers. */
  readonly selectedNodeIds: readonly string[];
  /** Current viewport pan and zoom. */
  readonly viewport: NodeGraphViewport;
}

/** Type-compatibility predicate between an output port type and an input port type. */
export type NodeGraphTypeMatcher = (
  fromType: string,
  toType: string,
) => boolean;

/** Configuration options for {@link NodeGraphWidget}. */
export interface NodeGraphWidgetOptions extends UIWidgetOptions {
  /** Initial nodes. */
  readonly nodes?: readonly NodeGraphNodeInit[];
  /** Initial edges (validated without firing change notifications). */
  readonly edges?: readonly NodeGraphEdge[];
  /** Initial group frames. */
  readonly groups?: readonly NodeGraphGroupInit[];
  /** Grid snapping increment in graph units (`0` disables snapping). Default `0`. */
  readonly snapToGrid?: number;
  /** Whether cyclic connections are allowed. Default `false`. */
  readonly allowCycles?: boolean;
  /** Minimum allowed viewport zoom. Default `0.1`. */
  readonly minZoom?: number;
  /** Maximum allowed viewport zoom. Default `4`. */
  readonly maxZoom?: number;
  /** Custom port type compatibility checker (default allows equal types or `"any"`). */
  readonly canConnect?: NodeGraphTypeMatcher;
  /** Maximum undo stack depth. Default `100`. */
  readonly maxHistory?: number;
  /** Optional callback invoked after mutations. */
  readonly onChange?: (event: NodeGraphChangeEvent) => void;
}

const DEFAULT_WIDTH = 480;
const DEFAULT_HEIGHT = 320;
const DEFAULT_NODE_WIDTH = 180;
const DEFAULT_NODE_HEIGHT = 96;

function defaultCanConnect(fromType: string, toType: string): boolean {
  return fromType === toType || fromType === "any" || toType === "any";
}

function cloneNode(node: NodeGraphNode): NodeGraphNode {
  return {
    id: node.id,
    title: node.title,
    kind: node.kind,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    inputs: node.inputs.map((p) => ({ ...p })),
    outputs: node.outputs.map((p) => ({ ...p })),
    data: node.data ? structuredClone(node.data) : undefined,
    collapsed: node.collapsed,
  };
}

function cloneEdge(edge: NodeGraphEdge): NodeGraphEdge {
  return { ...edge };
}

function cloneGroup(group: NodeGraphGroup): NodeGraphGroup {
  return { ...group };
}

function connectionInput(
  edge: Omit<NodeGraphEdge, "id">,
  fromNode: NodeGraphNode | undefined,
  toNode: NodeGraphNode | undefined,
  canConnect: NodeGraphTypeMatcher,
): NodeGraphPort | undefined {
  const output = fromNode?.outputs.find(
    (port) => port.id === edge.fromPortId && port.direction === "output",
  );
  const input = toNode?.inputs.find(
    (port) => port.id === edge.toPortId && port.direction === "input",
  );
  return output && input && canConnect(output.dataType, input.dataType)
    ? input
    : undefined;
}

function sameConnection(
  a: Omit<NodeGraphEdge, "id">,
  b: Omit<NodeGraphEdge, "id">,
): boolean {
  return (
    a.fromNodeId === b.fromNodeId &&
    a.fromPortId === b.fromPortId &&
    a.toNodeId === b.toNodeId &&
    a.toPortId === b.toPortId
  );
}

function topologicalOrder(
  nodes: readonly NodeGraphNode[],
  edges: readonly NodeGraphEdge[],
): readonly string[] | null {
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of edges) {
    const targets = outgoing.get(edge.fromNodeId);
    if (targets && inDegree.has(edge.toNodeId)) {
      targets.push(edge.toNodeId);
      inDegree.set(edge.toNodeId, (inDegree.get(edge.toNodeId) ?? 0) + 1);
    }
  }
  const queue: string[] = [];
  for (const node of nodes) {
    if ((inDegree.get(node.id) ?? 0) === 0) queue.push(node.id);
  }
  const order: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (id === undefined) continue;
    order.push(id);
    for (const target of outgoing.get(id) ?? []) {
      const nextDeg = (inDegree.get(target) ?? 1) - 1;
      inDegree.set(target, nextDeg);
      if (nextDeg === 0) queue.push(target);
    }
  }
  return order.length === nodes.length ? order : null;
}

/**
 * Retained-mode visual node graph widget supporting typed ports, DAG cycle
 * rejection, topological sorting, marquee selection, groups, pan/zoom framing,
 * keyboard shortcuts, and deterministic undo/redo snapshots.
 */
export class NodeGraphWidget extends UIWidget {
  #nodes: NodeGraphNode[] = [];
  #edges: NodeGraphEdge[] = [];
  #groups: NodeGraphGroup[] = [];
  readonly #selected = new Set<string>();
  #viewport: NodeGraphViewport = { panX: 0, panY: 0, zoom: 1 };
  #undoStack: NodeGraphSnapshot[] = [];
  #redoStack: NodeGraphSnapshot[] = [];
  readonly #nextNodeId = idSequence("node-");
  readonly #nextEdgeId = idSequence("edge-");
  readonly #nextGroupId = idSequence("group-");

  readonly #snapToGrid: number;
  readonly #allowCycles: boolean;
  readonly #minZoom: number;
  readonly #maxZoom: number;
  readonly #canConnect: NodeGraphTypeMatcher;
  readonly #maxHistory: number;
  readonly #onChange?: (event: NodeGraphChangeEvent) => void;

  constructor(options: NodeGraphWidgetOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "application",
        label: "Node graph",
        ...options.accessibility,
      },
    });
    this.#snapToGrid = Math.max(0, options.snapToGrid ?? 0);
    this.#allowCycles = options.allowCycles ?? false;
    this.#minZoom = Math.max(0.01, options.minZoom ?? 0.1);
    this.#maxZoom = Math.max(this.#minZoom, options.maxZoom ?? 4);
    this.#canConnect = options.canConnect ?? defaultCanConnect;
    this.#maxHistory = Math.max(1, options.maxHistory ?? 100);
    this.#onChange = options.onChange;

    const nodes = options.nodes ?? [];
    const nodeIds = suppliedIds(nodes);
    this.#nodes = nodes.map((init) => {
      const id = init.id ?? this.#nextNodeId((value) => nodeIds.has(value));
      return this.#buildNode(init, id);
    });
    const edges = options.edges ?? [];
    this.#validateEdges(this.#nodes, edges);
    this.#edges = edges.map(cloneEdge);
    const groups = options.groups ?? [];
    const groupIds = suppliedIds(groups);
    this.#groups = groups.map((init) => {
      const id = init.id ?? this.#nextGroupId((value) => groupIds.has(value));
      return this.#buildGroup(init, id);
    });

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKeyDown(event);
      }),
    );
  }

  /** Read-only list of graph nodes. */
  get nodes(): readonly NodeGraphNode[] {
    return this.#nodes;
  }

  /** Read-only list of directed edges. */
  get edges(): readonly NodeGraphEdge[] {
    return this.#edges;
  }

  /** Read-only list of group frames. */
  get groups(): readonly NodeGraphGroup[] {
    return this.#groups;
  }

  /** Currently selected node identifiers. */
  get selectedNodeIds(): readonly string[] {
    return [...this.#selected];
  }

  /** Current viewport pan/zoom transform. */
  get viewport(): NodeGraphViewport {
    return { ...this.#viewport };
  }

  /** Whether an undo snapshot is available. */
  get canUndo(): boolean {
    return this.#undoStack.length > 0;
  }

  /** Whether a redo snapshot is available. */
  get canRedo(): boolean {
    return this.#redoStack.length > 0;
  }

  /** Adds a node to the graph and returns it. */
  addNode(init: NodeGraphNodeInit): NodeGraphNode {
    if (init.id !== undefined && this.getNode(init.id)) {
      throw new RangeError("Duplicate node ID: " + init.id);
    }
    const id =
      init.id ?? this.#nextNodeId((value) => this.getNode(value) !== undefined);
    const node = this.#buildNode(init, id);
    this.#pushUndo();
    this.#nodes.push(node);
    this.#emitChange();
    return node;
  }

  /** Returns the node matching `nodeId`, or `undefined`. */
  getNode(nodeId: string): NodeGraphNode | undefined {
    return this.#nodes.find((n) => n.id === nodeId);
  }

  /** Removes a node, its connected edges, and any selection entry. */
  removeNode(nodeId: string): boolean {
    const index = this.#nodes.findIndex((n) => n.id === nodeId);
    if (index === -1) return false;
    this.#pushUndo();
    this.#nodes.splice(index, 1);
    this.#edges = this.#edges.filter(
      (e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId,
    );
    this.#selected.delete(nodeId);
    this.#emitChange();
    return true;
  }

  /** Moves a single node to `(x, y)` (applying grid snapping when configured). */
  moveNode(nodeId: string, x: number, y: number): boolean {
    const node = this.getNode(nodeId);
    if (!node) return false;
    const nextX = this.#snap(x);
    const nextY = this.#snap(y);
    if (node.x === nextX && node.y === nextY) return false;
    this.#pushUndo();
    node.x = nextX;
    node.y = nextY;
    this.#emitChange();
    return true;
  }

  /** Translates all currently selected nodes by `(dx, dy)` in one undoable step. */
  moveSelection(dx: number, dy: number): number {
    if (this.#selected.size === 0) return 0;
    this.#pushUndo();
    let moved = 0;
    for (const node of this.#nodes) {
      if (!this.#selected.has(node.id)) continue;
      node.x = this.#snap(node.x + dx);
      node.y = this.#snap(node.y + dy);
      moved++;
    }
    this.#emitChange();
    return moved;
  }

  /** Toggles a node's collapsed flag. */
  setNodeCollapsed(nodeId: string, collapsed: boolean): boolean {
    const node = this.getNode(nodeId);
    if (!node) return false;
    if (node.collapsed === collapsed) return true;
    this.#pushUndo();
    node.collapsed = collapsed;
    this.#emitChange();
    return true;
  }

  /**
   * Connects an output port on `fromNodeId` to an input port on `toNodeId`.
   * Returns the created {@link NodeGraphEdge} or `null` if rejected (missing
   * endpoint, invalid direction, incompatible port types, duplicate edge, or
   * cycle when `allowCycles` is `false`).
   */
  connect(
    fromNodeId: string,
    fromPortId: string,
    toNodeId: string,
    toPortId: string,
  ): NodeGraphEdge | null {
    const endpoints = { fromNodeId, fromPortId, toNodeId, toPortId };
    const input = connectionInput(
      endpoints,
      this.getNode(fromNodeId),
      this.getNode(toNodeId),
      this.#canConnect,
    );
    if (!input || this.#edges.some((edge) => sameConnection(edge, endpoints)))
      return null;

    const remaining = input.multiple
      ? this.#edges
      : this.#edges.filter(
          (edge) => edge.toNodeId !== toNodeId || edge.toPortId !== toPortId,
        );
    if (
      !this.#allowCycles &&
      this.#createsCycle(fromNodeId, toNodeId, remaining)
    )
      return null;

    const edge: NodeGraphEdge = {
      id: this.#nextEdgeId((value) =>
        this.#edges.some((current) => current.id === value),
      ),
      ...endpoints,
    };
    this.#pushUndo();
    this.#edges = [...remaining, edge];
    this.#emitChange();
    return edge;
  }

  /** Removes a single edge by identifier. */
  disconnect(edgeId: string): boolean {
    const index = this.#edges.findIndex((e) => e.id === edgeId);
    if (index === -1) return false;
    this.#pushUndo();
    this.#edges.splice(index, 1);
    this.#emitChange();
    return true;
  }

  /** Removes all edges attached to `(nodeId, portId)` and returns the count removed. */
  disconnectPort(nodeId: string, portId: string): number {
    const before = this.#edges.length;
    const remaining = this.#edges.filter(
      (e) =>
        !(
          (e.fromNodeId === nodeId && e.fromPortId === portId) ||
          (e.toNodeId === nodeId && e.toPortId === portId)
        ),
    );
    const removed = before - remaining.length;
    if (removed === 0) return 0;
    this.#pushUndo();
    this.#edges = remaining;
    this.#emitChange();
    return removed;
  }

  /**
   * Computes a deterministic topological evaluation order of node identifiers
   * using Kahn's algorithm, or returns `null` when the graph contains a cycle.
   */
  topologicalOrder(): readonly string[] | null {
    return topologicalOrder(this.#nodes, this.#edges);
  }

  /** Selects `nodeId` (toggling when `additive` is `true`). */
  selectNode(nodeId: string, additive = false): void {
    if (!this.getNode(nodeId)) return;
    if (!additive) {
      this.#selected.clear();
      this.#selected.add(nodeId);
    } else if (this.#selected.has(nodeId)) {
      this.#selected.delete(nodeId);
    } else {
      this.#selected.add(nodeId);
    }
    this.#emitChange();
  }

  /** Selects all nodes overlapping the graph-space rectangle `(x, y, width, height)`. */
  selectNodesInRect(
    x: number,
    y: number,
    width: number,
    height: number,
    additive = false,
  ): readonly string[] {
    const minX = Math.min(x, x + width);
    const maxX = Math.max(x, x + width);
    const minY = Math.min(y, y + height);
    const maxY = Math.max(y, y + height);
    if (!additive) this.#selected.clear();
    for (const node of this.#nodes) {
      const overlaps =
        node.x <= maxX &&
        node.x + node.width >= minX &&
        node.y <= maxY &&
        node.y + node.height >= minY;
      if (overlaps) this.#selected.add(node.id);
    }
    this.#emitChange();
    return this.selectedNodeIds;
  }

  /** Clears the current node selection. */
  clearSelection(): void {
    if (this.#selected.size === 0) return;
    this.#selected.clear();
    this.#emitChange();
  }

  /** Deletes all selected nodes and their incident edges in one undoable step. */
  deleteSelection(): number {
    if (this.#selected.size === 0) return 0;
    this.#pushUndo();
    const removed = this.#selected.size;
    this.#nodes = this.#nodes.filter((n) => !this.#selected.has(n.id));
    this.#edges = this.#edges.filter(
      (e) =>
        !this.#selected.has(e.fromNodeId) && !this.#selected.has(e.toNodeId),
    );
    this.#selected.clear();
    this.#emitChange();
    return removed;
  }

  /** Adds a backdrop group box to the graph. */
  addGroup(init: NodeGraphGroupInit): NodeGraphGroup {
    const occupied = (id: string) =>
      this.#groups.some((group) => group.id === id);
    if (init.id !== undefined && occupied(init.id))
      throw new RangeError("Duplicate group ID: " + init.id);
    const group = this.#buildGroup(
      init,
      init.id ?? this.#nextGroupId(occupied),
    );
    this.#pushUndo();
    this.#groups.push(group);
    this.#emitChange();
    return group;
  }

  /** Removes a group box by identifier. */
  removeGroup(groupId: string): boolean {
    const index = this.#groups.findIndex((g) => g.id === groupId);
    if (index === -1) return false;
    this.#pushUndo();
    this.#groups.splice(index, 1);
    this.#emitChange();
    return true;
  }

  /** Pans the viewport by `(dx, dy)` screen units. */
  pan(dx: number, dy: number): void {
    this.#viewport.panX += dx;
    this.#viewport.panY += dy;
    this.#emitChange();
  }

  /** Sets viewport zoom, optionally preserving the graph point under `(pivotScreenX, pivotScreenY)`. */
  setZoom(zoom: number, pivotScreenX = 0, pivotScreenY = 0): void {
    const nextZoom = Math.min(this.#maxZoom, Math.max(this.#minZoom, zoom));
    const ratio = nextZoom / this.#viewport.zoom;
    this.#viewport.panX =
      pivotScreenX - (pivotScreenX - this.#viewport.panX) * ratio;
    this.#viewport.panY =
      pivotScreenY - (pivotScreenY - this.#viewport.panY) * ratio;
    this.#viewport.zoom = nextZoom;
    this.#emitChange();
  }

  /** Converts a screen-space point to graph-space coordinates. */
  screenToGraph(screenX: number, screenY: number): NodeGraphPoint {
    return {
      x: (screenX - this.#viewport.panX) / this.#viewport.zoom,
      y: (screenY - this.#viewport.panY) / this.#viewport.zoom,
    };
  }

  /** Converts a graph-space point to screen-space coordinates. */
  graphToScreen(graphX: number, graphY: number): NodeGraphPoint {
    return {
      x: graphX * this.#viewport.zoom + this.#viewport.panX,
      y: graphY * this.#viewport.zoom + this.#viewport.panY,
    };
  }

  /** Fits all nodes into `(viewWidth, viewHeight)` with `padding`. */
  frameAll(viewWidth: number, viewHeight: number, padding = 24): void {
    this.#frameNodes(this.#nodes, viewWidth, viewHeight, padding);
  }

  /** Fits the currently selected nodes into `(viewWidth, viewHeight)` with `padding`. */
  frameSelection(viewWidth: number, viewHeight: number, padding = 24): void {
    const chosen = this.#nodes.filter((n) => this.#selected.has(n.id));
    this.#frameNodes(chosen, viewWidth, viewHeight, padding);
  }

  /** Reverts the last undoable graph edit. */
  undo(): boolean {
    const prev = this.#undoStack.at(-1);
    if (!prev) return false;
    this.#redoStack.push(this.toSnapshot());
    this.#undoStack.pop();
    this.#applySnapshot(prev);
    this.#emitChange();
    return true;
  }

  /** Reapplies the last undone graph edit. */
  redo(): boolean {
    const next = this.#redoStack.at(-1);
    if (!next) return false;
    this.#undoStack.push(this.toSnapshot());
    this.#redoStack.pop();
    this.#applySnapshot(next);
    this.#emitChange();
    return true;
  }

  /** Captures a deep serializable snapshot of the graph. */
  toSnapshot(): NodeGraphSnapshot {
    return {
      nodes: this.#nodes.map(cloneNode),
      edges: this.#edges.map(cloneEdge),
      groups: this.#groups.map(cloneGroup),
      viewport: { ...this.#viewport },
    };
  }

  /** Restores graph state from a snapshot and clears selection. */
  loadSnapshot(snapshot: NodeGraphSnapshot): void {
    suppliedIds(snapshot.nodes);
    suppliedIds(snapshot.groups);
    this.#validateEdges(snapshot.nodes, snapshot.edges);
    const copy = {
      nodes: snapshot.nodes.map(cloneNode),
      edges: snapshot.edges.map(cloneEdge),
      groups: snapshot.groups.map(cloneGroup),
      viewport: { ...snapshot.viewport },
    };
    this.#pushUndo();
    this.#applySnapshot(copy);
    this.#emitChange();
  }

  override measureIntrinsic(out: Vector2): void {
    out.set(this.width ?? DEFAULT_WIDTH, this.height ?? DEFAULT_HEIGHT);
  }

  #buildNode(init: NodeGraphNodeInit, id: string): NodeGraphNode {
    return {
      id,
      title: init.title,
      kind: init.kind,
      x: this.#snap(init.x),
      y: this.#snap(init.y),
      width: init.width ?? DEFAULT_NODE_WIDTH,
      height: init.height ?? DEFAULT_NODE_HEIGHT,
      inputs: (init.inputs ?? []).map((p) => ({ ...p })),
      outputs: (init.outputs ?? []).map((p) => ({ ...p })),
      data: init.data ? structuredClone(init.data) : undefined,
      collapsed: init.collapsed ?? false,
    };
  }

  #buildGroup(init: NodeGraphGroupInit, id: string): NodeGraphGroup {
    return {
      id,
      title: init.title,
      x: init.x,
      y: init.y,
      width: init.width,
      height: init.height,
    };
  }

  #snap(value: number): number {
    if (this.#snapToGrid <= 0) return value;
    return Math.round(value / this.#snapToGrid) * this.#snapToGrid;
  }

  #validateEdges(
    nodes: readonly NodeGraphNode[],
    edges: readonly NodeGraphEdge[],
  ): void {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const paths = new Set<string>();
    const connectedInputs = new Set<string>();
    suppliedIds(edges);
    for (const edge of edges) {
      const input = connectionInput(
        edge,
        byId.get(edge.fromNodeId),
        byId.get(edge.toNodeId),
        this.#canConnect,
      );
      const target = JSON.stringify([edge.toNodeId, edge.toPortId]);
      const path = JSON.stringify([
        edge.fromNodeId,
        edge.fromPortId,
        edge.toNodeId,
        edge.toPortId,
      ]);
      if (
        !input ||
        paths.has(path) ||
        (!input.multiple && connectedInputs.has(target))
      ) {
        throw new RangeError("Invalid graph connection: " + edge.id);
      }
      connectedInputs.add(target);
      paths.add(path);
    }
    if (!this.#allowCycles && topologicalOrder(nodes, edges) === null) {
      throw new RangeError("A graph with cycles is not allowed");
    }
  }

  #createsCycle(
    fromNodeId: string,
    toNodeId: string,
    edges: readonly NodeGraphEdge[],
  ): boolean {
    if (fromNodeId === toNodeId) return true;
    const visited = new Set<string>([toNodeId]);
    const stack = [toNodeId];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) break;
      for (const edge of edges) {
        if (edge.fromNodeId !== current) continue;
        if (edge.toNodeId === fromNodeId) return true;
        if (!visited.has(edge.toNodeId)) {
          visited.add(edge.toNodeId);
          stack.push(edge.toNodeId);
        }
      }
    }
    return false;
  }

  #frameNodes(
    nodes: readonly NodeGraphNode[],
    viewWidth: number,
    viewHeight: number,
    padding: number,
  ): void {
    if (nodes.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    }
    const contentW = Math.max(1, maxX - minX);
    const contentH = Math.max(1, maxY - minY);
    const availW = Math.max(1, viewWidth - padding * 2);
    const availH = Math.max(1, viewHeight - padding * 2);
    const zoom = Math.min(
      this.#maxZoom,
      Math.max(this.#minZoom, Math.min(availW / contentW, availH / contentH)),
    );
    this.#viewport.zoom = zoom;
    this.#viewport.panX = (viewWidth - contentW * zoom) / 2 - minX * zoom;
    this.#viewport.panY = (viewHeight - contentH * zoom) / 2 - minY * zoom;
    this.#emitChange();
  }

  #pushUndo(): void {
    this.#undoStack.push(this.toSnapshot());
    if (this.#undoStack.length > this.#maxHistory) {
      this.#undoStack.shift();
    }
    this.#redoStack = [];
  }

  #applySnapshot(snapshot: NodeGraphSnapshot): void {
    this.#nodes = [...snapshot.nodes];
    this.#edges = [...snapshot.edges];
    this.#groups = [...snapshot.groups];
    this.#viewport = { ...snapshot.viewport };
    this.#selected.clear();
  }

  #handleKeyDown(event: SceneKeyEvent): void {
    const mod = event.modifiers.ctrl || event.modifiers.meta;
    if (mod && event.key.toLowerCase() === "z") {
      if (event.modifiers.shift) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }
    if (mod && event.key.toLowerCase() === "y") {
      this.redo();
      return;
    }
    const baseStep = this.#snapToGrid > 0 ? this.#snapToGrid : 10;
    const step = event.modifiers.shift ? baseStep * 5 : baseStep;
    switch (event.key) {
      case "ArrowRight":
        this.moveSelection(step, 0);
        break;
      case "ArrowLeft":
        this.moveSelection(-step, 0);
        break;
      case "ArrowDown":
        this.moveSelection(0, step);
        break;
      case "ArrowUp":
        this.moveSelection(0, -step);
        break;
      case "Delete":
      case "Backspace":
        this.deleteSelection();
        break;
      case "Escape":
        this.clearSelection();
        break;
      case "+":
      case "=":
        this.setZoom(this.#viewport.zoom * 1.25);
        break;
      case "-":
        this.setZoom(this.#viewport.zoom / 1.25);
        break;
      case "0":
        this.#viewport = { panX: 0, panY: 0, zoom: 1 };
        this.#emitChange();
        break;
    }
  }

  #emitChange(): void {
    this.notifyContentChange();
    this.#onChange?.({
      nodes: this.#nodes,
      edges: this.#edges,
      selectedNodeIds: this.selectedNodeIds,
      viewport: this.viewport,
    });
  }
}
