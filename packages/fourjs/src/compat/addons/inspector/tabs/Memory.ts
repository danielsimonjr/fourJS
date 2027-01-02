import { geometryMemoryBytes, liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import {
  liveRenderTargetCount,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import { Graph, type GraphLine } from "../ui/Graph.js";
import { Tab } from "../ui/Tab.js";
import { createValueSpan, formatBytes } from "../ui/utils.js";

/** Live resource memory inspector tab backed by native fourJS allocation counters. */
export class Memory extends Tab {
  readonly graph: Graph;
  private readonly totalLine: GraphLine;
  summaryText = "";
  private readonly summaryElement = createValueSpan("");

  constructor() {
    super({ id: "memory", name: "Memory", isBuiltin: true });
    this.graph = new Graph();
    this.domElement.textContent = "";
    this.domElement.appendChild(this.graph.domElement);
    this.domElement.appendChild(this.summaryElement);
    this.totalLine = this.graph.addLine("totalBytes", "#3086b5");
  }

  /** Samples live geometry and texture (render targets included) memory into the graph. */
  updateGraph(): void {
    const totalBytes = geometryMemoryBytes() + textureMemoryBytes();
    this.graph.addPoint(this.totalLine, totalBytes);
    this.graph.update();
  }

  /** Refreshes the formatted resource count and byte-usage summary text. */
  updateText(): string {
    const g = liveGeometryCount();
    const t = liveTextureCount();
    const rt = liveRenderTargetCount();
    const m = liveMaterialCount();
    const totalBytes = geometryMemoryBytes() + textureMemoryBytes();
    this.summaryText = `Geometries: ${g}, Textures: ${t}, Targets: ${rt}, Materials: ${m} (${formatBytes(totalBytes)})`;
    this.summaryElement.textContent = this.summaryText;
    return this.summaryText;
  }
}
