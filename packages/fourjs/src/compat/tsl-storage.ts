import { Matrix3, Matrix4, Vector2, Vector3, Vector4 } from "@fourjs/math";
import type { AttributeSize } from "@fourjs/geometry";
import {
  SHADER_VALUE_COMPONENTS,
  ShaderReferenceNode,
  ShaderStorageBuffer,
  type ShaderFloatType,
  type ShaderReferenceTarget,
  type ShaderStorageElementType,
} from "@fourjs/materials";
import { BufferAttribute, InstancedBufferAttribute } from "./attributes.js";
import type { CompressedCubeTexture } from "./compressed-texture.js";
import type { CubeDepthTexture } from "./depth-texture.js";
import type { Object3D } from "./object3d.js";
import type { CubeTexture, Texture } from "./texture.js";
import { streamValue } from "./tsl-attribute-bindings.js";
import {
  node,
  snapshot,
  type TslArray,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";
import { reference } from "./tsl-extensions.js";
import {
  cubeTexture,
  texture,
  texture3D,
  type TslTextureNode,
} from "./tsl-textures.js";
import { uniformArray } from "./tsl-uniforms.js";
import type { UniformInput } from "./uniform-value.js";
import {
  registerTslStorage,
  syncStorageBinding,
  type TslStorageBinding,
} from "./tsl-storage-registry.js";
import {
  Storage3DTexture,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
  StorageTexture,
} from "./webgpu-core.js";

/** A storage buffer node exposing indexed element reads backed by native ShaderStorageBuffer. */
export interface TslStorageNode {
  readonly isStorageBufferNode: true;
  readonly value: BufferAttribute;
  readonly bufferType: ShaderStorageElementType;
  readonly count: number;
  readonly buffer: ShaderStorageBuffer;
  element(index: TslInput): TslNode;
  toReadOnly(): this;
  setPBO(value?: boolean): this;
  dispose(): void;
}

function inferStorageType(
  attribute: BufferAttribute,
  type?: ShaderStorageElementType,
): ShaderStorageElementType {
  if (type) return type;
  const isInt = attribute.array instanceof Int32Array;
  const isUint = attribute.array instanceof Uint32Array;
  const prefix = isInt ? "i" : isUint ? "u" : "";
  if (attribute.itemSize === 1)
    return isInt ? "int" : isUint ? "uint" : "float";
  return `${prefix}vec${attribute.itemSize}` as ShaderStorageElementType;
}

function componentArrayCtor(type: ShaderStorageElementType) {
  if (type === "int" || type.startsWith("ivec")) return Int32Array;
  if (type === "uint" || type.startsWith("uvec")) return Uint32Array;
  return Float32Array;
}

/** Create a read-only storage buffer TSL accessor backed by native ShaderStorageBuffer. */
export function storage(
  value: BufferAttribute | Float32Array | Int32Array | Uint32Array,
  type?: ShaderStorageElementType,
  count?: number,
): TslStorageNode {
  const attr =
    value instanceof BufferAttribute
      ? value
      : new StorageBufferAttribute(
          value,
          (type ? SHADER_VALUE_COMPONENTS[type] : 1) as AttributeSize,
        );
  const resolvedType = inferStorageType(attr, type);
  const elementCount = count ?? attr.count;
  const buffer = new ShaderStorageBuffer(resolvedType, elementCount);
  const binding: TslStorageBinding = {
    attribute: attr,
    buffer,
    version: -1,
  };
  syncStorageBinding(binding);
  return {
    isStorageBufferNode: true,
    value: attr,
    bufferType: resolvedType,
    count: elementCount,
    buffer,
    element(index: TslInput): TslNode {
      const readIdx = snapshot(index);
      return node((b) => {
        const slotName = registerTslStorage(b, binding);
        return b.storage(slotName, resolvedType, elementCount, readIdx(b));
      });
    },
    toReadOnly() {
      return this;
    },
    setPBO() {
      return this;
    },
    dispose() {
      buffer.dispose();
    },
  };
}

/** Read element `index` from a TSL storage node. */
export function storageElement(
  storageNode: TslStorageNode,
  index: TslInput,
): TslNode {
  return storageNode.element(index);
}

/** Allocate a StorageBufferAttribute and wrap it as a TSL storage node. */
export function attributeArray(
  count: number,
  type: ShaderStorageElementType = "float",
): TslStorageNode {
  const components = SHADER_VALUE_COMPONENTS[type] as AttributeSize;
  const ArrayCtor = componentArrayCtor(type);
  const attr = new StorageBufferAttribute(
    new ArrayCtor(count * components),
    components,
  );
  return storage(attr, type, count);
}

/** Allocate a StorageInstancedBufferAttribute and wrap it as a TSL storage node. */
export function instancedArray(
  count: number,
  type: ShaderStorageElementType = "float",
): TslStorageNode {
  const components = SHADER_VALUE_COMPONENTS[type] as AttributeSize;
  const ArrayCtor = componentArrayCtor(type);
  const attr = new StorageInstancedBufferAttribute(
    new ArrayCtor(count * components),
    components,
  );
  return storage(attr, type, count);
}

/** Sample a 2D StorageTexture inside a TSL graph. */
export function storageTexture(
  value: StorageTexture | Texture,
  uvNode?: TslNode | null,
): TslTextureNode {
  return texture(value, uvNode);
}

/** Sample a 3D Storage3DTexture inside a TSL graph. */
export function storageTexture3D(
  value: Storage3DTexture,
  uvNode?: TslNode | null,
): TslTextureNode {
  return texture3D(value, uvNode);
}

/** Expose a uniform array buffer matching r187 `buffer(value, type, count)`. */
export function buffer<T extends UniformInput>(
  value: readonly T[],
  type?: ShaderFloatType | "color",
  count?: number,
): TslArray {
  const slice = count === undefined ? [...value] : value.slice(0, count);
  return uniformArray(slice, type);
}

type StreamAttrType = "float" | "vec2" | "vec3" | "vec4";
const ATTR_TYPES: readonly StreamAttrType[] = ["float", "vec2", "vec3", "vec4"];

function resolveAttrStream(
  source: BufferAttribute | ArrayLike<number>,
  type: StreamAttrType | undefined,
  rate: "vertex" | "instance",
): TslNode {
  const attr =
    source instanceof BufferAttribute
      ? source
      : rate === "instance"
        ? new InstancedBufferAttribute(
            source instanceof Float32Array ? source : Float32Array.from(source),
            (type ? SHADER_VALUE_COMPONENTS[type] : 1) as AttributeSize,
          )
        : new BufferAttribute(
            source instanceof Float32Array ? source : Float32Array.from(source),
            (type ? SHADER_VALUE_COMPONENTS[type] : 1) as AttributeSize,
          );
  const shaderType = type ?? ATTR_TYPES[attr.itemSize - 1];
  return streamValue(shaderType, rate, () => attr.native);
}

/** Bind a dynamically updated vertex-rate BufferAttribute directly as a TSL node. */
export function dynamicBufferAttribute(
  arrayOrAttribute: BufferAttribute | ArrayLike<number>,
  type?: StreamAttrType,
): TslNode {
  return resolveAttrStream(arrayOrAttribute, type, "vertex");
}

/** Bind an instance-rate BufferAttribute directly as a TSL node. */
export function instancedBufferAttribute(
  arrayOrAttribute: BufferAttribute | ArrayLike<number>,
  type?: StreamAttrType,
): TslNode {
  return resolveAttrStream(arrayOrAttribute, type, "instance");
}

/** Bind a dynamically updated instance-rate BufferAttribute directly as a TSL node. */
export function instancedDynamicBufferAttribute(
  arrayOrAttribute: BufferAttribute | ArrayLike<number>,
  type?: StreamAttrType,
): TslNode {
  return resolveAttrStream(arrayOrAttribute, type, "instance");
}

/** Wrap a 2D texture as a uniform texture node. */
export function uniformTexture(value: Texture): TslTextureNode {
  return texture(value);
}

/** Wrap a cube texture as a uniform cube texture node. */
export function uniformCubeTexture(
  value: CubeTexture | CubeDepthTexture | CompressedCubeTexture,
): TslTextureNode {
  return cubeTexture(value);
}

/** Live uniform reading `object.userData[name]`. */
export function userData(
  name: string,
  type: ShaderFloatType,
  object?: Object3D | null,
): TslNode {
  return reference(name, type, object?.userData);
}

/** Live uniform reading a dotted property path on a renderer or host object. */
export function rendererReference(
  name: string,
  type: ShaderFloatType,
  renderer?: object | null,
): TslNode {
  return reference(name, type, renderer);
}

function defaultUniformForType(type: ShaderFloatType): UniformInput {
  switch (type) {
    case "vec2":
      return new Vector2();
    case "vec3":
      return new Vector3();
    case "vec4":
      return new Vector4();
    case "mat3":
      return new Matrix3();
    case "mat4":
      return new Matrix4();
    default:
      return 0;
  }
}

/** Live indexed uniform array reading an array property from `object`. */
export function referenceBuffer(
  name: string,
  type: ShaderFloatType,
  count: number,
  object?: object | null,
): TslArray {
  const ref = new ShaderReferenceNode(
    name,
    type,
    (object as ShaderReferenceTarget | null | undefined) ?? null,
    count,
  );
  const raw = ref.read();
  const width = SHADER_VALUE_COMPONENTS[type];
  const entries: UniformInput[] = [];
  for (let i = 0; i < count; i++) {
    if (Array.isArray(raw) && typeof raw[i] === "number" && width === 1) {
      entries.push(raw[i] as number);
    } else if (Array.isArray(raw) && i < raw.length) {
      entries.push(raw[i] as UniformInput);
    } else {
      entries.push(defaultUniformForType(type));
    }
  }
  return uniformArray(entries, type);
}
