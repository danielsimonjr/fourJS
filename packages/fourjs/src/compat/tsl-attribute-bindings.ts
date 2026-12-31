import type {
  NodeMaterial,
  ShaderGraphBuilder,
  ShaderCustomAttribute,
} from "@fourjs/materials";
import {
  ShaderBackgroundBindings,
  ShaderCameraBindings,
  ShaderVelocityBindings,
  createShaderPropertyUpdates,
  createShaderTransformReader,
  setShaderAttributeReferences,
  setGeometryAttributeRates,
  type ShaderAttributeReference,
  type ShaderCameraMember,
  type ShaderDrawContext,
  type ShaderDrawHooks,
  type ShaderTransformMember,
} from "@fourjs/render";
import { node } from "./tsl-core.js";
import { Object3D } from "./object3d.js";

type Transform = ReturnType<typeof createShaderTransformReader>;
class Accessors {
  camera?: ShaderCameraBindings;
  background?: ShaderBackgroundBindings;
  velocity?: ShaderVelocityBindings;
  inferred?: Set<string>;
  readonly transforms = new Map<string, Transform>();
  readonly attributes = new Map<string, ShaderAttributeReference>();
}
const tracked = /* @__PURE__ */ new WeakMap<ShaderGraphBuilder, Accessors>();
function bindings(builder: ShaderGraphBuilder) {
  if (builder.domain !== "surface")
    throw new RangeError("Draw bindings require a surface graph.");
  let data = tracked.get(builder);
  if (!data) tracked.set(builder, (data = new Accessors()));
  return data;
}

/** Read a per-view camera uniform from the native draw context. */
export function cameraValue(member: ShaderCameraMember) {
  return node((b) =>
    (bindings(b).camera ??= new ShaderCameraBindings(b)).read(member),
  );
}
/** Read a live scene background property backed by native ShaderBackgroundBindings. */
export function backgroundValue(
  member: "intensity" | "blurriness" | "rotation",
) {
  return node((b) =>
    (bindings(b).background ??= new ShaderBackgroundBindings(b)).read(member),
  );
}
/** Read the screen-space NDC velocity backed by native ShaderVelocityBindings. */
export function velocityValue() {
  return node((b) =>
    (bindings(b).velocity ??= new ShaderVelocityBindings(b)).read(),
  );
}
const layout = {
  position: "vec3",
  viewPosition: "vec3",
  direction: "vec3",
  scale: "vec3",
  radius: "float",
  world: "mat4",
  inverseWorld: "mat4",
  normal: "mat3",
  normalView: "mat3",
  modelView: "mat4",
} as const;
/** Read the submitted draw transform or resolve an explicit object's parent chain. */
export function transformValue(
  member: ShaderTransformMember,
  source?: Object3D,
) {
  if (source !== undefined && !(source instanceof Object3D))
    throw new TypeError("Expected an Object3D transform source.");
  return node((b) => {
    const { transforms } = bindings(b);
    const name = "fourTransform" + transforms.size + "_" + member;
    transforms.set(name, createShaderTransformReader(member, source?.native));
    return b.uniform(name, layout[member]);
  });
}
/** TSL attributes with no explicit rate defer that part of their layout to the draw. */
export function inferAttributeRate(
  builder: ShaderGraphBuilder,
  name: string,
): void {
  (bindings(builder).inferred ??= new Set()).add(name);
}
/** Bind a captured stream independently of the geometry's named attributes. */
export function streamValue(
  type: ShaderCustomAttribute["type"],
  rate: ShaderCustomAttribute["rate"],
  read: ShaderAttributeReference,
) {
  return node((b) => {
    const { attributes } = bindings(b);
    const name = "fourStream" + attributes.size;
    attributes.set(name, read);
    return b.customAttribute(name, type, rate);
  });
}
/** Attach per-object and per-view readers alongside existing frame uniforms. */
export function tslAttributeHooks(
  builder: ShaderGraphBuilder,
  material: NodeMaterial,
): ShaderDrawHooks | undefined {
  const data = tracked.get(builder);
  if (!data) return;
  if (data.inferred) {
    setGeometryAttributeRates(material, data.inferred);
    // Static geometry metadata alone needs no per-frame or per-object hooks.
    if (
      !data.camera &&
      !data.background &&
      !data.velocity &&
      !data.attributes.size &&
      !data.transforms.size
    )
      return;
  }
  if (data.attributes.size)
    setShaderAttributeReferences(material, Object.fromEntries(data.attributes));
  const names = new Set(material.reflection.uniforms.map((u) => u.name));
  const active = Array.from(data.transforms).filter(([name]) =>
    names.has(name),
  );
  const transformUpdate = active.length
    ? createShaderPropertyUpdates({ uniforms: Object.fromEntries(active) })
    : undefined;
  const materialCallbacks = [
    data.camera?.update,
    data.background?.update,
  ].filter(
    (fn): fn is (context: ShaderDrawContext) => void => fn !== undefined,
  );
  const objectCallbacks = [transformUpdate, data.velocity?.hooks.object].filter(
    (fn): fn is (context: ShaderDrawContext) => void => fn !== undefined,
  );
  return {
    material:
      materialCallbacks.length === 0
        ? undefined
        : materialCallbacks.length === 1
          ? materialCallbacks[0]
          : (context) => {
              for (const fn of materialCallbacks) fn(context);
            },
    object:
      objectCallbacks.length === 0
        ? undefined
        : objectCallbacks.length === 1
          ? objectCallbacks[0]
          : (context) => {
              for (const fn of objectCallbacks) fn(context);
            },
    afterObject: data.velocity?.hooks.afterObject,
  };
}

/** Read an aimed light's current target, including replacements between draws. */
export function targetValue(
  source: Object3D & { target: Object3D },
  view: boolean,
) {
  if (!(source instanceof Object3D) || !(source.target instanceof Object3D))
    throw new TypeError("Expected an aimed light with an Object3D target.");
  return node((b) => {
    const { transforms } = bindings(b);
    const member = view ? "viewPosition" : "position";
    const name = "fourTransform" + transforms.size + "_" + member;
    let target = source.target;
    let read = createShaderTransformReader(member, target.native);
    transforms.set(name, (draw) => {
      if (target !== source.target) {
        target = source.target;
        read = createShaderTransformReader(member, target.native);
      }
      return read(draw);
    });
    return b.uniform(name, "vec3");
  });
}
