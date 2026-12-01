import { Matrix4 } from "@fourjs/math";
import type {
  NodeMaterial,
  ShaderExpression,
  ShaderGraphBuilder,
} from "@fourjs/materials";
import { copyCameraProjection, type Camera, type Node } from "@fourjs/scene";
import { ShaderSkinHistory } from "./shader-skin-history.js";
import type { Renderer } from "./renderer.js";
import type {
  ShaderDrawContext,
  ShaderDrawHooks,
} from "./shader-draw-hooks.js";

interface History {
  frameId: number;
  previous: Matrix4;
  current: Matrix4;
}
interface RenderHistory {
  cameras: WeakMap<Camera, History>;
  objects: WeakMap<Node, History>;
}
const nextSlot = new WeakMap<ShaderGraphBuilder, number>();

/** Screen-space velocity in normalized device coordinates between consecutive rendered poses. */
export class ShaderVelocityBindings {
  /** Optional unjittered camera projection for velocity. Null uses the active camera lens. */
  projectionMatrix: Matrix4 | null = null;
  #skin?: ShaderSkinHistory;
  readonly #builder: ShaderGraphBuilder;
  readonly #current: string;
  readonly #previous: string;
  readonly #history = new WeakMap<Renderer, RenderHistory>();
  readonly #usesVelocity = new WeakMap<NodeMaterial, boolean>();
  readonly #vp = new Matrix4();
  readonly #mvp = new Matrix4();
  constructor(builder: ShaderGraphBuilder) {
    if (builder.domain !== "surface")
      throw new RangeError(
        "Velocity draw bindings require a surface shader graph.",
      );
    this.#builder = builder;
    const slot = nextSlot.get(builder) ?? 0;
    nextSlot.set(builder, slot + 1);
    this.#current = "fourVelocity" + slot + "_current";
    this.#previous = "fourVelocity" + slot + "_previous";
  }
  /** Read the current minus previous NDC position. Both local positions default to the mesh position attribute. */
  read(
    currentPosition?: ShaderExpression,
    previousPosition?: ShaderExpression,
  ): ShaderExpression {
    const b = this.#builder;
    const geometry =
      !currentPosition || !previousPosition
        ? b.attribute("position")
        : undefined;
    const current = b
      .uniform(this.#current, "mat4")
      .multiply(b.vec4(currentPosition ?? geometry!, 1));
    const previous = b
      .uniform(this.#previous, "mat4")
      .multiply(b.vec4(previousPosition ?? geometry!, 1));
    return current
      .swizzle("xy")
      .divide(current.swizzle("w"))
      .subtract(previous.swizzle("xy").divide(previous.swizzle("w")));
  }

  /** Track the locally deformed vertices of a skinned mesh as well as rigid camera and object motion. */
  readSkinned(): ShaderExpression {
    const skin = (this.#skin ??= new ShaderSkinHistory(
      this.#previous + "Skin",
    ));
    return this.read(
      this.#builder.attribute("position"),
      this.#builder.customAttribute(skin.name, "vec3"),
    );
  }

  #used(material: NodeMaterial): boolean {
    let used = this.#usesVelocity.get(material);
    if (used === undefined) {
      used = material.reflection.uniforms.some(
        (uniform) => uniform.name === this.#current,
      );
      this.#usesVelocity.set(material, used);
    }
    return used;
  }
  /** Install these callbacks on the material to read camera history and commit each finished draw pose. */
  readonly hooks: ShaderDrawHooks = {
    object: (context: ShaderDrawContext) => {
      const { renderer, view, frameId, object, item, depthRange } = context;
      if (!this.#used(item.material)) return;
      this.#skin?.prepare(context);
      let history = this.#history.get(renderer);
      if (!history) {
        history = { cameras: new WeakMap(), objects: new WeakMap() };
        this.#history.set(renderer, history);
      }
      const camera = view.camera;
      let cameraHistory = history.cameras.get(camera);
      if (cameraHistory?.frameId !== frameId) {
        if (this.projectionMatrix) this.#vp.copy(this.projectionMatrix);
        else copyCameraProjection(camera, this.#vp, depthRange);
        this.#vp.multiply(camera.viewMatrix);
        if (cameraHistory) {
          cameraHistory.previous.copy(cameraHistory.current);
          cameraHistory.current.copy(this.#vp);
          cameraHistory.frameId = frameId;
        } else {
          cameraHistory = {
            frameId,
            previous: this.#vp.clone(),
            current: this.#vp.clone(),
          };
          history.cameras.set(camera, cameraHistory);
        }
      }
      const model = item.worldMatrix;
      const modelHistory = object && history.objects.get(object);
      if (modelHistory && modelHistory.frameId !== frameId) {
        modelHistory.frameId = frameId;
        modelHistory.previous.copy(modelHistory.current);
      }
      item.material.setUniform(
        this.#current,
        this.#mvp.multiplyMatrices(cameraHistory.current, model).elements,
      );
      item.material.setUniform(
        this.#previous,
        this.#mvp.multiplyMatrices(
          cameraHistory.previous,
          modelHistory?.previous ?? model,
        ).elements,
      );
    },
    afterObject: (context) => {
      const { object, renderer, item, frameId } = context;
      const history = this.#history.get(renderer);
      if (!history || !object || !this.#used(item.material)) return;
      this.#skin?.commit(context);
      const saved = history.objects.get(object),
        model = item.worldMatrix;
      if (saved) saved.current.copy(model);
      else
        history.objects.set(object, {
          frameId,
          previous: model.clone(),
          current: model.clone(),
        });
    },
  };
}
