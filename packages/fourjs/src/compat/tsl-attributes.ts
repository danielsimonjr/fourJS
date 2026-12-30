import { BufferAttribute } from "@fourjs/geometry";
import { InterleavedBufferAttribute } from "./interleaved.js";
import {
  InstancedBufferAttribute,
  Uint8ClampedBufferAttribute,
} from "./attributes.js";
import {
  shaderConvertNode,
  shaderCotangentFrame,
  shaderParallaxDirection,
  shaderParallaxUv,
  type ShaderCustomAttribute,
} from "@fourjs/materials";
import type { Object3D } from "./object3d.js";
import { node, snapshot, type TslInput, type TslNode } from "./tsl-core.js";
import {
  cameraValue,
  streamValue,
  inferAttributeRate,
  transformValue,
} from "./tsl-attribute-bindings.js";
import {
  faceDirection,
  modelWorldMatrix,
  normalGeometry,
  normalWorldGeometry,
  positionLocal,
} from "./tsl-uv.js";

/** Active camera near clipping distance. */
export const cameraNear = /* @__PURE__ */ cameraValue("near");
/** Active camera far clipping distance. */
export const cameraFar = /* @__PURE__ */ cameraValue("far");
/** Camera projection converted to the active backend's clip range. */
export const cameraProjectionMatrix = /* @__PURE__ */ cameraValue("projection");
/** Inverse of the backend-adjusted projection. */
export const cameraProjectionMatrixInverse =
  /* @__PURE__ */ cameraValue("inverseProjection");
/** World to camera coordinates. */
export const cameraViewMatrix = /* @__PURE__ */ cameraValue("view");
/** Camera pose in world space. */
export const cameraWorldMatrix = /* @__PURE__ */ cameraValue("world");
/** Explicit camera normal transform or identity when unset. */
export const cameraNormalMatrix = /* @__PURE__ */ cameraValue("normal");
/** Active camera viewport in physical target pixels. */
export const cameraViewport = /* @__PURE__ */ cameraValue("viewport");
/** Zero-based camera index in the active view group. */
export const cameraIndex = /* @__PURE__ */ node((b) =>
  cameraValue("index").toUint().build(b),
);

/** World position of an explicit scene object. */
export function objectPosition(source: Object3D) {
  return transformValue("position", source);
}
/** View position of an explicit scene object. */
export function objectViewPosition(source: Object3D) {
  return transformValue("viewPosition", source);
}
/** Direction of an object's forward axis in world space. */
export function objectDirection(source: Object3D) {
  return transformValue("direction", source);
}
/** World scale along an object's local axes. */
export function objectScale(source: Object3D) {
  return transformValue("scale", source);
}
/** Radius of this draw's geometry under the object's world scale. */
export function objectRadius(source: Object3D) {
  return transformValue("radius", source);
}
/** Object-to-world matrix of an explicit scene object. */
export function objectWorldMatrix(source: Object3D) {
  return transformValue("world", source);
}

/** World position of the submitted draw. */
export const modelPosition = /* @__PURE__ */ transformValue("position");
/** Model origin in camera space. */
export const modelViewPosition = /* @__PURE__ */ transformValue("viewPosition");
/** Model's positive Z direction. */
export const modelDirection = /* @__PURE__ */ transformValue("direction");
/** World scale of the submitted draw. */
export const modelScale = /* @__PURE__ */ transformValue("scale");
/** Radius from the current geometry bounds and largest world scale. */
export const modelRadius = /* @__PURE__ */ transformValue("radius");
/** World-to-model matrix, or zero for a singular transform. */
export const modelWorldMatrixInverse =
  /* @__PURE__ */ transformValue("inverseWorld");
/** World-space normal transform. */
export const modelNormalMatrix = /* @__PURE__ */ transformValue("normal");
/** CPU-composed model-view matrix before upload. */
export const highpModelViewMatrix = /* @__PURE__ */ transformValue("modelView");
/** CPU-composed inverse transpose for view-space normals. */
export const highpModelNormalViewMatrix =
  /* @__PURE__ */ transformValue("normalView");
/** Shader-composed transform from object space to view space. */
export const mediumpModelViewMatrix = /* @__PURE__ */ node((b) =>
  cameraViewMatrix.build(b).multiply(modelWorldMatrix.build(b)),
);
/** Model-view transform of the current draw. */
export const modelViewMatrix = mediumpModelViewMatrix;

/** Conventional homogeneous position before a custom clip override. */
export const modelViewProjection = /* @__PURE__ */ node((b) =>
  b.interpolate(
    b.modelViewProjection().multiply(b.vec4(positionLocal.build(b), 1)),
  ),
);
/** Interpolated clip coordinates including an explicitly authored clip override. */
export const clipSpace = /* @__PURE__ */ node((b) =>
  b.output.clipPosition
    ? b.interpolate(b.output.clipPosition)
    : modelViewProjection.build(b),
);
const vertexInView = /* @__PURE__ */ node((b) =>
  b.interpolate(
    modelViewMatrix
      .build(b)
      .multiply(b.vec4(positionLocal.build(b), 1))
      .swizzle("xyz"),
  ),
);
/** View position, reconstructed from clip space if the graph overrides it. */
export const positionView = /* @__PURE__ */ node((b) => {
  if (!b.output.clipPosition) return vertexInView.build(b);
  const view = cameraProjectionMatrixInverse
    .build(b)
    .multiply(clipSpace.build(b));
  return view.swizzle("xyz").divide(view.swizzle("w"));
});
/** Unit direction toward the eye, parallel to positive Z for orthographic views. */
export const positionViewDirection = /* @__PURE__ */ node((b) => {
  const w = cameraProjectionMatrix.build(b).multiply([0, 0, 0, 1]).swizzle("w");
  return w
    .compare("!=", 0)
    .choose([0, 0, 1], vertexInView.build(b).negate().normalize());
});

/** Local geometry normal before material perturbations. */
export const normalLocal = normalGeometry;
/** Transform an object-space normal using the active inverse transpose. */
export function transformNormalToView(input: TslInput) {
  const read = snapshot(input);
  return node((b) =>
    highpModelNormalViewMatrix.build(b).multiply(read(b)).normalize(),
  );
}
/** Flat view normal from the rasterized triangle. */
export const normalFlat = /* @__PURE__ */ node((b) => {
  const p = positionView.build(b);
  return p.dFdx().cross(p.dFdy()).normalize();
});
/** Interpolated smooth view normal before sidedness. */
export const normalViewGeometry = /* @__PURE__ */ node((b) =>
  b.interpolate(transformNormalToView(normalLocal).build(b)).normalize(),
);
/** Orient a direction according to the rasterized face. */
export function negateOnBackSide(input: TslInput) {
  const read = snapshot(input);
  return node((b) => read(b).multiply(faceDirection.build(b)));
}
/** Older spelling for the face-oriented direction. */
export const directionToFaceDirection = negateOnBackSide;
/** Smooth view normal oriented to the rendered face. */
export const normalView = /* @__PURE__ */ negateOnBackSide(normalViewGeometry);
/** Smooth world normal oriented to the rendered face. */
export const normalWorld =
  /* @__PURE__ */ negateOnBackSide(normalWorldGeometry);

const derivativeFrame = /* @__PURE__ */ node((b) =>
  shaderCotangentFrame(b, positionView.build(b), normalView.build(b)),
);
/** Tangent from screen derivatives, including mirrored UV orientation. */
export const tangentViewFrame = /* @__PURE__ */ node((b) =>
  derivativeFrame.build(b).multiply([1, 0, 0]),
);
/** Bitangent from screen derivatives. */
export const bitangentViewFrame = /* @__PURE__ */ node((b) =>
  derivativeFrame.build(b).multiply([0, 1, 0]),
);

// The renderers specialize geometryTangents for each submitted geometry. A
// material shared by meshes with and without tangents can use both variants.
function tangentChoice(authored: TslNode, fallback: TslNode) {
  return node((b) => {
    b.define("geometryTangents", false);
    return b.select("geometryTangents", authored.build(b), fallback.build(b));
  });
}
const stream = /* @__PURE__ */ node((b) => b.attribute("tangent"));
const localFallback = /* @__PURE__ */ node((b) => b.constant([0, 0, 0, 1]));
/** Authored tangent including its handedness, or a zero tangent if missing. */
export const tangentGeometry = /* @__PURE__ */ tangentChoice(
  stream,
  localFallback,
);
/** Object-space tangent. */
export const tangentLocal = /* @__PURE__ */ node((b) =>
  tangentGeometry.build(b).swizzle("xyz"),
);
/** Object-space bitangent derived from the normal, tangent and handedness. */
export const bitangentGeometry = /* @__PURE__ */ node((b) =>
  normalGeometry
    .build(b)
    .cross(tangentLocal.build(b))
    .multiply(tangentGeometry.build(b).swizzle("w")),
);
/** Local bitangent before a material override. */
export const bitangentLocal = bitangentGeometry;

const authoredView = /* @__PURE__ */ node((b) =>
  b
    .interpolate(
      modelViewMatrix
        .build(b)
        .multiply(b.vec4(stream.build(b).swizzle("xyz"), 0))
        .swizzle("xyz"),
    )
    .normalize()
    .multiply(faceDirection.build(b)),
);
const authoredBitangent = /* @__PURE__ */ node((b) =>
  normalViewGeometry
    .build(b)
    .cross(authoredView.build(b))
    .multiply(stream.build(b).swizzle("w"))
    .normalize(),
);
/** Eye-space tangent using the authored frame when available. */
export const tangentView = /* @__PURE__ */ tangentChoice(
  authoredView,
  tangentViewFrame,
);
/** Eye-space bitangent using the authored frame when available. */
export const bitangentView = /* @__PURE__ */ tangentChoice(
  authoredBitangent,
  bitangentViewFrame,
);
/** Tangent transformed from eye space back to world space. */
export const tangentWorld = /* @__PURE__ */ node((b) =>
  tangentView.build(b).transformDirection(cameraWorldMatrix.build(b)),
);
/** Bitangent transformed from eye space back to world space. */
export const bitangentWorld = /* @__PURE__ */ node((b) =>
  bitangentView.build(b).transformDirection(cameraWorldMatrix.build(b)),
);
/** Matrix whose columns are tangent, bitangent and normal in eye space. */
export const TBNViewMatrix = /* @__PURE__ */ node((b) =>
  b.matrixFromColumns(
    tangentView.build(b),
    bitangentView.build(b),
    normalView.build(b),
  ),
);
/** Surface-to-eye direction projected into the tangent frame. */
export const parallaxDirection = /* @__PURE__ */ node((b) =>
  shaderParallaxDirection(
    TBNViewMatrix.build(b),
    positionViewDirection.build(b),
  ),
);
/** Offset UVs along the eye direction in the tangent plane. */
export function parallaxUV(coord: TslInput, scale: TslInput) {
  const p = snapshot(coord),
    s = snapshot(scale);
  return node((b) => shaderParallaxUv(p(b), parallaxDirection.build(b), s(b)));
}

/** Original vertex index, flat across the primitive in fragment shaders. */
export const vertexIndex = /* @__PURE__ */ node((b) => b.meshIndex("vertex"));
/** Instance index of the submitted draw. */
export const instanceIndex = /* @__PURE__ */ node((b) =>
  b.meshIndex("instance"),
);
/** RGBA vertex color set, with opaque white for a missing stream. */
export function vertexColor(index = 0) {
  return node((b) => b.vertexColor(index));
}

type StreamType = ShaderCustomAttribute["type"];
type Rate = ShaderCustomAttribute["rate"];
const widths = { float: 1, vec2: 2, vec3: 3, vec4: 4 } as const;
/** Read a standard geometry attribute, or a typed custom vertex or instance input. */
export function attribute(name: string, type?: StreamType, rate?: Rate) {
  if (type !== undefined && !Object.hasOwn(widths, type))
    throw new TypeError("Invalid attribute type.");
  return node((b) => {
    switch (name) {
      case "position":
      case "normal":
      case "uv":
      case "uv1":
      case "tangent":
      case "color": {
        const value = b.attribute(name);
        return type ? shaderConvertNode(b, value, type) : value;
      }
      default:
        if (!type || !BufferAttribute.acceptsName(name))
          throw new TypeError("A named attribute needs a valid name and type.");
        if (rate === undefined) inferAttributeRate(b, name);
        return b.customAttribute(name, type, rate);
    }
  });
}
function unpack(source: unknown) {
  return source instanceof InterleavedBufferAttribute ||
    source instanceof Uint8ClampedBufferAttribute ||
    source instanceof InstancedBufferAttribute
    ? source.native
    : source;
}
/** A packed or interleaved field captured independently of the mesh's geometry. */
export function bufferAttribute(
  source:
    BufferAttribute | InterleavedBufferAttribute | Uint8ClampedBufferAttribute,
  type?: StreamType,
  stride = 0,
  offset = 0,
) {
  if (
    !(unpack(source) instanceof BufferAttribute) ||
    stride !== 0 ||
    offset !== 0
  )
    throw new TypeError("Expected a packed buffer attribute.");
  const actual =
    type ?? (["float", "vec2", "vec3", "vec4"] as const)[source.itemSize - 1];
  if (!Object.hasOwn(widths, actual) || widths[actual] !== source.itemSize)
    throw new RangeError("Mismatched buffer attribute width.");
  return streamValue(
    actual,
    source.rate,
    () => unpack(source) as BufferAttribute,
  );
}
/** Read a live field from an explicit owner or the drawn object's userData. */
export function referenceAttribute(
  name: string,
  type: StreamType,
  owner?: object,
  rate: Rate = "vertex",
) {
  if (
    !Object.hasOwn(widths, type) ||
    !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(name)
  )
    throw new TypeError("Invalid reference attribute name or type.");
  return streamValue(type, rate, (object) => {
    const source = owner ?? object?.metadata;
    const value = unpack(
      source && Object.getOwnPropertyDescriptor(source, name)?.value,
    );
    if (value === undefined) return null;
    if (
      !(value instanceof BufferAttribute) ||
      value.itemSize !== widths[type] ||
      value.rate !== rate
    )
      throw new TypeError("Expected a compatible packed attribute.");
    return value;
  });
}
