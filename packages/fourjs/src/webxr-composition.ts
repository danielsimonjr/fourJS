import type { Node } from "@fourjs/scene";
import type { WebXRFrame } from "./webxr-types.js";
import type { WebXRProjectionSubImage } from "./webxr-types.js";

/** A compositor-owned surface with a redraw flag and explicit lifetime. */
export interface WebXRCompositionLayer {
  readonly needsRedraw: boolean;
  destroy(): void;
}

/** Common allocation settings and shape-specific WebXR layer geometry. */
export type WebXRShapeInit = {
  viewPixelWidth: number;
  viewPixelHeight: number;
  space?: object;
  layout?: "mono" | "stereo" | "stereo-left-right" | "stereo-top-bottom";
  textureType?: "texture" | "texture-array";
  isStatic?: boolean;
} & (
  | { kind: "quad"; transform?: object; width?: number; height?: number }
  | {
      kind: "cylinder";
      transform?: object;
      radius?: number;
      centralAngle?: number;
      aspectRatio?: number;
    }
  | {
      kind: "equirect";
      transform?: object;
      radius?: number;
      centralHorizontalAngle?: number;
      upperVerticalAngle?: number;
      lowerVerticalAngle?: number;
    }
  | { kind: "cube"; orientation?: object }
);

/** Native layer creation and per-frame texture access supplied by XRWebGLBinding. */
export interface WebXRShapeBinding {
  createQuadLayer?(init: object): WebXRCompositionLayer;
  createCylinderLayer?(init: object): WebXRCompositionLayer;
  createEquirectLayer?(init: object): WebXRCompositionLayer;
  createCubeLayer?(init: object): WebXRCompositionLayer;
  getSubImage?(
    layer: WebXRCompositionLayer,
    frame: WebXRFrame,
    eye: "none" | "left" | "right",
  ): WebXRProjectionSubImage;
}

/** Requests an owned composition layer and supplies its frame-local texture writer and optional scene fallback. */
export interface WebXRShape {
  init: WebXRShapeInit;
  placement?: "underlay" | "overlay";
  fallback?: Node;
  draw: (
    image: WebXRProjectionSubImage,
    eye: "none" | "left" | "right",
    frame: WebXRFrame,
    layer: WebXRCompositionLayer,
  ) => void;
}

/** Installs owned composition layers and falls back to caller-authored scene content for unavailable shapes. */
export function trackWebXRShapes(
  scene: Node,
  space: object,
  requests: readonly WebXRShape[],
) {
  const owned = new Map<WebXRShape, WebXRCompositionLayer>();
  const attached = new Set<Node>();
  let binding: WebXRShapeBinding | undefined;
  function fallback(request: WebXRShape) {
    const node = request.fallback;
    if (node && !node.parent) {
      scene.add(node);
      attached.add(node);
    }
  }
  function release() {
    const errors: unknown[] = [];
    for (const layer of owned.values()) {
      try {
        layer.destroy();
      } catch (error) {
        errors.push(error);
      }
    }
    owned.clear();
    for (const node of attached) if (node.parent === scene) scene.remove(node);
    attached.clear();
    if (errors.length)
      throw new AggregateError(
        errors,
        "Could not release all XR composition layers.",
      );
  }
  return {
    owned,
    setup(host?: WebXRShapeBinding) {
      binding = host;
      for (const request of requests) {
        if (owned.has(request)) continue;
        const { kind, ...params } = request.init;
        const init = { ...params, space: params.space ?? space };
        let layer: WebXRCompositionLayer | undefined;
        if (host?.getSubImage) {
          try {
            switch (kind) {
              case "quad":
                layer = host.createQuadLayer?.(init);
                break;
              case "cylinder":
                layer = host.createCylinderLayer?.(init);
                break;
              case "equirect":
                layer = host.createEquirectLayer?.(init);
                break;
              case "cube":
                layer = host.createCubeLayer?.(init);
                break;
            }
          } catch (error) {
            if (!(error instanceof Error && error.name === "NotSupportedError"))
              throw error;
          }
        }
        if (layer) owned.set(request, layer);
        else fallback(request);
      }
    },
    stack(position: "underlay" | "overlay") {
      return [...owned]
        .filter(([r]) => (r.placement ?? "overlay") === position)
        .map(([, layer]) => layer);
    },
    draw(frame: WebXRFrame) {
      if (!binding?.getSubImage) return;
      for (const [request, layer] of owned) {
        if (request.init.isStatic && !layer.needsRedraw) continue;
        const eyes =
          !request.init.layout || request.init.layout === "mono"
            ? (["none"] as const)
            : (["left", "right"] as const);
        for (const eye of eyes) {
          if (!owned.has(request)) return;
          request.draw(
            binding.getSubImage(layer, frame, eye),
            eye,
            frame,
            layer,
          );
        }
      }
    },
    release,
  };
}
