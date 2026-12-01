import { geometryMemoryBytes, liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import {
  type Renderer,
  type RendererResourceAllocations,
  liveTextureCount,
  liveRenderTargetCount,
  renderTargetMemoryBytes,
  textureMemoryBytes,
} from "@fourjs/render";
import { InspectorHistory } from "./inspector-history.js";
import type { ParameterElement } from "./inspector-parameters.js";

/** Counts and described bytes of undisposed resources across fourJS applications in this realm. */
export interface InspectorMemorySample {
  geometries: number;
  geometryBytes: number;
  textures: number;
  textureBytes: number;
  renderTargets: number;
  targetBytes: number;
  materials: number;
  totalBytes: number;
  renderer?: RendererResourceAllocations;
}

/** An inspector for resource counts, byte totals and the most recent 512 samples of memory usage. */
export class MemoryInspector {
  readonly #root: ParameterElement;
  readonly #graph: InspectorHistory;
  readonly #total: ParameterElement;
  readonly #rows: { count: ParameterElement; size: ParameterElement }[];
  #disposed = false;
  constructor(
    host: ParameterElement,
    private readonly renderer?: Renderer,
  ) {
    const doc = host.ownerDocument;
    this.#root = doc.createElement("section");
    this.#root.setAttribute("aria-label", "Resource memory");
    this.#graph = new InspectorHistory(host, "Resource memory history", [
      "#3086b5",
    ]);
    this.#total = doc.createElement("output");
    const table = doc.createElement("table"),
      header = doc.createElement("tr");
    for (const title of ["Resource", "Count", "Size"]) {
      const th = doc.createElement("th");
      th.textContent = title;
      th.setAttribute("scope", "col");
      header.append(th);
    }
    table.append(header);
    const names = ["Geometries", "Textures", "Render targets", "Materials"];
    if (renderer?.getResourceAllocations)
      names.push(
        "Renderer geometries",
        "Renderer sampled textures",
        "Renderer targets (color attachments)",
      );
    this.#rows = names.map((title) => {
      const row = doc.createElement("tr"),
        label = doc.createElement("th"),
        count = doc.createElement("td"),
        size = doc.createElement("td");
      label.textContent = title;
      label.setAttribute("scope", "row");
      row.append(label, count, size);
      table.append(row);
      return { count, size };
    });
    this.#root.append(this.#graph.canvas, this.#total, table);
    host.append(this.#root);
  }

  /** The total described byte counts plotted in sampling order. */
  get history(): readonly number[] {
    return this.#graph.values(0);
  }

  /** Reads live allocation counters and refreshes the table and graph. */
  sample(): InspectorMemorySample {
    if (this.#disposed) throw new Error("Memory inspector is disposed.");
    const geometryBytes = geometryMemoryBytes(),
      textureAndTargetBytes = textureMemoryBytes(),
      targetBytes = renderTargetMemoryBytes();
    const allocations = this.renderer?.getResourceAllocations?.();
    const sample = {
      geometries: liveGeometryCount(),
      geometryBytes,
      textures: liveTextureCount(),
      textureBytes: textureAndTargetBytes - targetBytes,
      renderTargets: liveRenderTargetCount(),
      targetBytes,
      materials: liveMaterialCount(),
      totalBytes: geometryBytes + textureAndTargetBytes,
      ...(allocations && { renderer: allocations }),
    };
    const counts = [
      sample.geometries,
      sample.textures,
      sample.renderTargets,
      sample.materials,
    ];
    const sizes = [geometryBytes, sample.textureBytes, targetBytes, null];
    if (allocations) {
      counts.push(
        allocations.geometries,
        allocations.textures,
        allocations.renderTargets,
      );
      sizes.push(null, null, allocations.targetColorBytes);
    }
    this.#rows.forEach(({ count, size }, i) => {
      count.textContent = String(counts[i]);
      size.textContent = sizes[i] === null ? "—" : formatBytes(sizes[i]);
    });
    this.#total.textContent = "Total: " + formatBytes(sample.totalBytes);
    this.#graph.add(sample.totalBytes);
    return sample;
  }
  /** Removes the panel and clears retained samples. */
  dispose(): void {
    this.#disposed = true;
    this.#graph.clear();
    this.#root.remove();
  }
}

function formatBytes(bytes: number) {
  const units = ["Bytes", "KB", "MB", "GB", "TB", "PB"];
  const i =
    bytes === 0
      ? 0
      : Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10));
  return Number((bytes / 1024 ** i).toFixed(2)) + " " + units[i];
}
