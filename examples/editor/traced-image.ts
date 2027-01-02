import { parseColor, srgbToLinearRGBA } from "fourJS/math";
import type { TraceJob } from "./path-tracer.js";
import { traceWorld } from "./trace-scene.js";
import type { TraceMaps, TraceScene } from "./trace-types.js";
import type { ViewSettings } from "./types.js";

/** Render a still in an isolated CPU worker. Cancellation releases the entire triangle index. */
export async function tracedImage(
  scene: TraceScene,
  view: ViewSettings,
  width: number,
  height: number,
  samples: number,
  format: string,
  quality: number,
  signal: AbortSignal,
  progress: (rows: number) => void,
  maps?: TraceMaps,
) {
  signal.throwIfAborted();
  const [r, g, b] = srgbToLinearRGBA(parseColor(view.background), [0, 0, 0, 1]);
  const job: TraceJob = {
    scene,
    world: maps ? traceWorld(view, maps) : undefined,
    width,
    height,
    samples,
    exposure: view.exposure,
    shadows: view.shadows,
    toneMapping: view.toneMapping,
    background: [r, g, b],
  };
  const worker = new Worker(new URL("./trace-worker.ts", import.meta.url), {
    type: "module",
  });
  let cancel: () => void = () => {};
  try {
    const pixels = await new Promise<Uint8ClampedArray<ArrayBuffer>>(
      (resolve, reject) => {
        cancel = () => reject(new DOMException("Canceled", "AbortError"));
        signal.addEventListener("abort", cancel, { once: true });
        worker.onerror = () => reject(Error("Unable to run the path tracer."));
        worker.onmessage = ({
          data,
        }: MessageEvent<{
          rows?: number;
          error?: string;
          pixels?: Uint8ClampedArray<ArrayBuffer>;
        }>) => {
          if (data.error) reject(Error(data.error));
          else if (data.pixels) resolve(data.pixels);
          else if (data.rows) progress(data.rows);
        };
        // traceScene supplies only its owned, deduplicated image copies here.
        const transfer: ArrayBuffer[] = [...(scene.materialBuffers ?? [])];
        for (const map of [job.world?.light, job.world?.backdrop]) {
          if (map) transfer.push(map.data.buffer);
          if (map?.next) transfer.push(map.next.buffer);
        }
        worker.postMessage(job, transfer);
      },
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw Error("Could not create the output image.");
    context.putImageData(new ImageData(pixels, width, height), 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(Error("Image encoding failed.")),
        format === "png" ? "image/png" : "image/jpeg",
        quality / 100,
      ),
    );
  } finally {
    signal.removeEventListener("abort", cancel);
    worker.terminate();
  }
}
