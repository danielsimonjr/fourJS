import {
  dequantizeAttribute,
  packOctNormals,
  packUnsignedNormals,
  quantizeAttribute,
  quantizeUvs,
  unpackOctNormals,
  unpackUnsignedNormals,
  type QuantizedAttribute,
} from "@fourjs/geometry";
import {
  Int8BufferAttribute,
  Int16BufferAttribute,
  Uint8BufferAttribute,
  Uint16BufferAttribute,
  GLBufferAttribute,
  type BufferGeometry,
} from "../../geometry.js";
import { markCompressedNormal } from "../../compressed-normal.js";

/** Normal compression encoding accepted by {@link compressNormals}. */
export type NormalCompressionEncoding =
  "DEFAULT" | "OCT1Byte" | "OCT2Byte" | "ANGLES";

interface MeshLike {
  readonly geometry: BufferGeometry;
}

function readFloat32Stream(
  geometry: BufferGeometry,
  attributeName: string,
  expectedItemSize: number,
): Float32Array {
  const attr = geometry.getAttribute(attributeName);
  if (!attr) {
    throw new Error(
      `GeometryCompressionUtils: geometry is missing '${attributeName}' attribute.`,
    );
  }
  if (attr instanceof GLBufferAttribute) {
    throw new TypeError(
      "GLBufferAttribute requires a named custom input. Standard geometry streams require CPU access.",
    );
  }
  const source = attr.toFloat32();
  if (attr.itemSize !== expectedItemSize) {
    throw new RangeError(
      `GeometryCompressionUtils: expected itemSize ${expectedItemSize} for '${attributeName}'.`,
    );
  }
  return source;
}

class QuantizedUint16Attribute extends Uint16BufferAttribute {
  readonly #quantized: QuantizedAttribute;
  constructor(quantized: QuantizedAttribute, itemSize: 2 | 3) {
    super(quantized.values, itemSize, false);
    this.#quantized = quantized;
  }
  override toFloat32(): Float32Array {
    return dequantizeAttribute(this.#quantized);
  }
}

class PackedOct8NormalAttribute extends Int8BufferAttribute {
  constructor(packed: Int8Array) {
    super(packed, 2, true);
  }
  override toFloat32(): Float32Array {
    return unpackOctNormals(this.array);
  }
}

class PackedOct16NormalAttribute extends Int16BufferAttribute {
  constructor(packed: Int16Array) {
    super(packed, 2, true);
  }
  override toFloat32(): Float32Array {
    return unpackOctNormals(this.array);
  }
}

class PackedAnglesNormalAttribute extends Uint16BufferAttribute {
  constructor(packed: Uint16Array) {
    super(packed, 2, true);
  }
  override toFloat32(): Float32Array {
    return unpackUnsignedNormals(this.array);
  }
}

class PackedDefaultNormalAttribute extends Uint8BufferAttribute {
  constructor(packed: Uint8Array) {
    super(packed, 3, true);
  }
  override toFloat32(): Float32Array {
    return unpackUnsignedNormals(this.array);
  }
}

/** Compresses vertex normals in place using native octahedral or unsigned normal encoders. */
export function compressNormals(
  mesh: MeshLike,
  encodeMethod: NormalCompressionEncoding = "DEFAULT",
): void {
  const geometry = mesh.geometry;
  const normals = readFloat32Stream(geometry, "normal", 3);
  switch (encodeMethod) {
    case "DEFAULT": {
      const packed = packUnsignedNormals(normals, "cartesian") as Uint8Array;
      geometry.setAttribute("normal", new PackedDefaultNormalAttribute(packed));
      markCompressedNormal(geometry, undefined);
      break;
    }
    case "OCT1Byte": {
      const packed = packOctNormals(normals, 8) as Int8Array;
      geometry.attributes.normal = new PackedOct8NormalAttribute(packed);
      markCompressedNormal(geometry, "oct");
      break;
    }
    case "OCT2Byte": {
      const packed = packOctNormals(normals, 16) as Int16Array;
      geometry.attributes.normal = new PackedOct16NormalAttribute(packed);
      markCompressedNormal(geometry, "oct");
      break;
    }
    case "ANGLES": {
      const packed = packUnsignedNormals(normals, "angles") as Uint16Array;
      geometry.attributes.normal = new PackedAnglesNormalAttribute(packed);
      markCompressedNormal(geometry, "angle");
      break;
    }
    default:
      throw new RangeError(
        `GeometryCompressionUtils: unknown normal encoding '${String(encodeMethod)}'.`,
      );
  }
  geometry.userData.normalCompression = encodeMethod;
}

/** Quantizes vertex positions in place to 16-bit unsigned integers via native {@link quantizeAttribute}. */
export function compressPositions(mesh: MeshLike): void {
  const geometry = mesh.geometry;
  const positions = readFloat32Stream(geometry, "position", 3);
  const quantized = quantizeAttribute(positions, 3, 16);
  geometry.setAttribute("position", new QuantizedUint16Attribute(quantized, 3));
  geometry.userData.positionQuantization = {
    offset: Array.from(quantized.offset),
    scale: Array.from(quantized.scale),
  };
}

/** Quantizes primary UV coordinates in place to 16-bit unsigned integers via native {@link quantizeUvs}. */
export function compressUvs(mesh: MeshLike): void {
  const geometry = mesh.geometry;
  const uvs = readFloat32Stream(geometry, "uv", 2);
  const quantized = quantizeUvs(uvs);
  geometry.setAttribute("uv", new QuantizedUint16Attribute(quantized, 2));
  geometry.userData.uvQuantization = {
    offset: Array.from(quantized.offset),
    scale: Array.from(quantized.scale),
  };
}
