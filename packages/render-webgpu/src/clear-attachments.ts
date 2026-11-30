import {
  validateAttachmentClear,
  type AttachmentClear,
  type RenderTarget,
} from "@fourjs/render";
import { webgpuTargetResources } from "./target-resources.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Clear selected attachments with native WebGPU render-pass load operations. */
export function clearWebgpuTarget(
  renderer: WebgpuRenderer,
  target: RenderTarget,
  values: AttachmentClear,
): void {
  validateAttachmentClear(target, values);
  const { color, depth, stencil } = values;
  if (!color && depth === undefined && stencil === undefined) return;
  const [device, targets] = renderer[webgpuTargetResources]();
  if (!device || !targets || renderer.deviceLost)
    throw new Error("WebGPU attachment clear is unavailable.");
  const record = targets.acquire(target);
  if (!record) throw new Error("Unable to acquire target for clear.");
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: color
      ? [
          {
            view: record.multisampleView ?? record.colorView,
            ...(record.multisampleView
              ? { resolveTarget: record.colorView }
              : {}),
            loadOp: "clear",
            clearValue: color,
            storeOp: "store",
          },
        ]
      : [],
    ...(record.depthView && (depth !== undefined || stencil !== undefined)
      ? {
          depthStencilAttachment: {
            view: record.depthView,
            depthLoadOp: depth === undefined ? "load" : "clear",
            depthStoreOp: "store",
            ...(depth === undefined ? {} : { depthClearValue: depth }),
            ...(record.stencil
              ? {
                  stencilLoadOp: stencil === undefined ? "load" : "clear",
                  stencilStoreOp: "store",
                  ...(stencil === undefined
                    ? {}
                    : { stencilClearValue: stencil }),
                }
              : {}),
          },
        }
      : {}),
  });
  pass.end();
  device.queue.submit([encoder.finish()]);
}
