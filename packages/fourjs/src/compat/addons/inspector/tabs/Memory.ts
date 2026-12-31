import { geometryMemoryBytes, liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import {
  liveRenderTargetCount,
  liveTextureCount,
  renderTargetMemoryBytes,
  textureMemoryBytes,
} from "@fourjs/render";
import { Graph, type GraphLine } from "../ui/Graph.js";
import { Tab } from "../ui/Tab.js";
import { formatBytes } from "../ui/utils.js";

/** Live resource memory inspector tab backed by native fourJS allocation counters. */
export class Memory extends Tab {
  readonly graph: Graph;
  private readonly totalLine: GraphLine;
  summaryText = "";

  constructor() {
    super({ id: "memory", name: "Memory", isBuiltin: true });
    this.graph = new Graph();
    this.totalLine = this.graph.addLine("totalBytes", "#3086b5");
  }

  /** Samples live geometry, texture, and render-target memory into the rolling graph. */
  updateGraph(): void {
    const totalBytes =
      geometryMemoryBytes() + textureMemoryBytes() + renderTargetMemoryBytes();
    this.graph.addPoint(this.totalLine, totalBytes);
    this.graph.update();
  }

  /** Refreshes the formatted resource count and byte-usage summary text. */
  updateText(): string {
    const g = liveGeometryCount();
    const t = liveTextureCount();
    const rt = liveRenderTargetCount();
    const m = liveMaterialCount();
    const totalBytes =
      geometryMemoryBytes() + textureMemoryBytes() + renderTargetMemoryBytes();
    this.summaryText = `Geometries: ${g}, Textures: ${t}, Targets: ${rt}, Materials: ${m} (${formatBytes(totalBytes)})`;
    this.domElement.textContent = this.summaryText;
    return this.summaryText;
  }
}
