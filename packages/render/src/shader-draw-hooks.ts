import { advanceShaderFrame, shaderFrameNumber } from "./shader-frame.js";
import type { NodeMaterial } from "@fourjs/materials";
import type { Node, Viewport } from "@fourjs/scene";
import type { NodeRenderItem } from "./render-list.js";
import type { Renderer } from "./renderer.js";
import type { ScissorRect } from "./scissor.js";
import {
  enableShaderDrawSources,
  shaderDrawSource,
} from "./shader-draw-sources.js";

/** The live scene, view and pooled render item for this invocation. Read the item during the callback. */
export interface ShaderDrawContext {
  /** Identifies this render call across its materials, objects and viewports. */
  readonly frameId: number;
  /** One-based animation frame, shared by every draw in the enclosing withShaderFrame. */
  readonly frameNumber: number;
  /** Renderer-owned identity shared by every draw in this invocation. @internal */
  readonly renderScope?: object;
  /** Packed shadow-light locations for the current render. @internal */
  readonly shadowSlots?: WeakMap<object, number>;
  readonly renderer: Renderer;
  readonly scene: Node;
  readonly view: Viewport;
  /** Zero-based position in this render call's viewport list. */
  readonly viewIndex: number;
  /** Active viewport in physical target pixels, measured from the bottom-left. */
  readonly viewport: Readonly<ScissorRect>;
  /** Depth convention of clip coordinates consumed by the backend. */
  readonly depthRange: Viewport["camera"]["projectionDepthRange"];
  readonly item: Readonly<NodeRenderItem>;
  /** Source node identifier. Absent on synthetic render items created without a scene node. */
  readonly objectId: string | undefined;
  /** Source scene node, looked up on first use. Synthetic items can have no source node. */
  readonly object: Node | undefined;
}

type DrawHook = (context: ShaderDrawContext) => void;

/** CPU callbacks for a node material on the normal WebGL2 and WebGPU color draw paths. */
export interface ShaderDrawHooks {
  /** Once for this material in a render call, before per-view and per-object preparation. */
  readonly beforeFrame?: DrawHook;
  /** Once for this material per viewport, before per-object preparation. */
  readonly beforeMaterial?: DrawHook;
  readonly beforeObject?: DrawHook;
  /** Once for this material in a render call, after the before hooks. */
  readonly frame?: DrawHook;
  /** Once for this material per viewport, after the before hooks. */
  readonly material?: DrawHook;
  /** Update uniforms or texture bindings for this draw. */
  readonly object?: DrawHook;
  /** The backend has issued the draw command. */
  readonly afterObject?: DrawHook;
}

const hooksByMaterial = new WeakMap<NodeMaterial, ShaderDrawHooks>();
let createUpdates:
  | ((
      renderer: Renderer,
      scene: Node,
      slots?: WeakMap<object, number>,
    ) => ShaderDrawUpdates)
  | undefined;

/** Replace the callbacks for a material, or pass null to detach them. */
export function setShaderDrawHooks(
  material: NodeMaterial,
  hooks: ShaderDrawHooks | null,
): void {
  if (hooks) {
    hooksByMaterial.set(material, hooks);
    enableShaderDrawSources();
    createUpdates ??= (renderer, scene, slots) =>
      new ShaderDrawUpdates(renderer, scene, slots);
  } else hooksByMaterial.delete(material);
}

/**
 * The scheduler is installed by the first hook registration, keeping it optional in minimal renderer bundles.
 * @internal
 */
export function beginShaderDrawUpdates(
  renderer: Renderer,
  scene: Node,
  slots?: WeakMap<object, number>,
): ShaderDrawUpdates | undefined {
  advanceShaderFrame(renderer);
  return createUpdates?.(renderer, scene, slots);
}

let nextDrawFrame = 0;

/**
 * Track the first draw of each registered material for one render call.
 * @internal
 */
class ShaderDrawUpdates {
  readonly #frameId = ++nextDrawFrame;
  readonly #frameNumber: number;
  readonly #lastView = new Map<NodeMaterial, number>();
  constructor(
    private readonly renderer: Renderer,
    private readonly scene: Node,
    private readonly slots?: WeakMap<object, number>,
  ) {
    this.#frameNumber = shaderFrameNumber(renderer);
  }

  beforeDraw(
    item: NodeRenderItem,
    view: Viewport,
    viewIndex: number,
    viewport: Readonly<ScissorRect> = view,
    depthRange = view.camera.projectionDepthRange,
  ): (() => void) | undefined {
    const hooks = hooksByMaterial.get(item.material);
    if (!hooks) return undefined;
    const previous = this.#lastView.get(item.material);
    this.#lastView.set(item.material, viewIndex);
    const pose = item.worldMatrix;
    const context: ShaderDrawContext = {
      frameId: this.#frameId,
      frameNumber: this.#frameNumber,
      renderScope: this,
      shadowSlots: this.slots,
      renderer: this.renderer,
      scene: this.scene,
      view,
      viewIndex,
      viewport,
      depthRange,
      item,
      objectId: item.id,
      get object() {
        return shaderDrawSource(pose);
      },
    };
    if (previous === undefined) hooks.beforeFrame?.(context);
    if (previous !== viewIndex) hooks.beforeMaterial?.(context);
    hooks.beforeObject?.(context);
    if (previous === undefined) hooks.frame?.(context);
    if (previous !== viewIndex) hooks.material?.(context);
    hooks.object?.(context);
    const after = hooks.afterObject;
    return after && (() => after(context));
  }
}
