import { exportRgbe, type DecodedTexels } from "fourJS/assets";
import { Euler, linearToSrgb, type EulerOrder } from "fourJS/math";
import {
  decodeFloat16,
  encodeFloat16,
  float16Words,
  getCubeBackgroundSettings,
  getEnvironmentIntensity,
  getEnvironmentLight,
  getSceneBackgroundColor,
  getSceneBackgroundDefaults,
  getSceneFog,
  Texture,
} from "fourJS/render";
import type { ThreeObjectAsset } from "fourJS";
import { textureImage } from "./model-json.js";
import { initialSettings, type EditorSettings } from "./types.js";

function color(rgb: readonly number[]) {
  return (
    "#" +
    rgb
      .slice(0, 3)
      .map((c) =>
        Math.round(255 * linearToSrgb(c))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function degrees(radians: number) {
  return wrap(((radians % (2 * Math.PI)) * 180) / Math.PI);
}
/** The editor stores XYZ angles. Convert the angles of another axis order. */
function eulerDegrees(rotation?: {
  x: number;
  y: number;
  z: number;
  order?: EulerOrder;
}) {
  if (!rotation) return [0, 0, 0] as const;
  const { x, y, z, order = "XYZ" } = rotation;
  const angle =
    order === "XYZ" ? rotation : new Euler(x, y, z, order).reorder("XYZ");
  return [degrees(angle.x), degrees(angle.y), degrees(angle.z)] as const;
}
function wrap(degrees: number) {
  if (degrees > 180) return degrees - 360;
  if (degrees < -180) return degrees + 360;
  return degrees;
}

// Native panoramas retain their original bottom-up texels on the texture
// binding. Save that source, never the filtered cube used by the renderer.
function radiance(texture: Texture) {
  const { width, height, data } = texture;
  if (!data || texture.format !== "rgba16float" || width * height > 4_194_304)
    throw new Error(
      "Use a linear half-float panorama with at most 4,194,304 pixels.",
    );
  const bytes = exportRgbe({
    width,
    height,
    data: Float32Array.from(float16Words(data), decodeFloat16),
  });
  if (bytes.length > 8 * 1024 * 1024)
    throw new Error("An HDR panorama exceeds the editor's 8 MiB image budget.");
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return "data:image/vnd.radiance;base64," + btoa(binary);
}

const PNG_CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = PNG_CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(
    8 + data.length,
    crc32(out.subarray(4, 8 + data.length)),
    false,
  );
  return out;
}

function encodeRgbaPngDataUrl(texture: Texture): string | undefined {
  const { width, height, data } = texture;
  if (!data || data.length !== width * height * 4) return undefined;
  const rowBytes = width * 4 + 1;
  const raw = new Uint8Array(height * rowBytes);
  let adlerA = 1,
    adlerB = 0;
  for (let y = 0; y < height; y++) {
    const srcStart = (height - 1 - y) * width * 4;
    const dstStart = y * rowBytes;
    raw[dstStart] = 0;
    raw.set(data.subarray(srcStart, srcStart + width * 4), dstStart + 1);
    for (let i = dstStart; i < dstStart + rowBytes; i++) {
      adlerA = (adlerA + raw[i]) % 65521;
      adlerB = (adlerB + adlerA) % 65521;
    }
  }
  const blockMax = 65535;
  const blocks = Math.max(1, Math.ceil(raw.length / blockMax));
  const zlib = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let pos = 2;
  for (let off = 0; off < raw.length || off === 0; off += blockMax) {
    const len = Math.min(blockMax, raw.length - off);
    const last = off + len >= raw.length ? 1 : 0;
    zlib[pos++] = last;
    zlib[pos++] = len & 0xff;
    zlib[pos++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    zlib[pos++] = nlen & 0xff;
    zlib[pos++] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(off, off + len), pos);
    pos += len;
    if (last) break;
  }
  const zv = new DataView(zlib.buffer);
  zv.setUint32(pos, ((adlerB << 16) | adlerA) >>> 0, false);

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const chunks = [
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const png = new Uint8Array(total);
  let cursor = 0;
  for (const c of chunks) {
    png.set(c, cursor);
    cursor += c.length;
  }
  let binary = "";
  for (let offset = 0; offset < png.length; offset += 8192)
    binary += String.fromCharCode(...png.subarray(offset, offset + 8192));
  return "data:image/png;base64," + btoa(binary);
}

// Convert a 6-face native cube texture (+X, -X, +Y, -Y, +Z, -Z) into a 2D
// equirectangular panorama matching equirectangularToCube's exact coordinate frame.
function cubeToEquirectangular(texture: Texture): Texture {
  const faceSize = texture.width;
  const data = texture.data;
  if (
    !data ||
    faceSize < 1 ||
    texture.height !== faceSize ||
    (texture.format !== "rgba8unorm" && texture.format !== "rgba16float")
  ) {
    throw new Error("Unsupported cube map format for scene world conversion.");
  }
  const width = Math.min(2048, faceSize * 4);
  const height = Math.max(1, Math.floor(width / 2));
  const isHalf = texture.format === "rgba16float";
  const srcHalf = isHalf ? float16Words(data) : undefined;
  const faceStride = faceSize * faceSize * 4;
  const sampleChannel = (
    face: number,
    u: number,
    v: number,
    ch: number,
  ): number => {
    const x = Math.max(0, Math.min(faceSize - 1, u));
    const y = Math.max(0, Math.min(faceSize - 1, v));
    const x0 = Math.floor(x),
      x1 = Math.min(faceSize - 1, x0 + 1);
    const y0 = Math.floor(y),
      y1 = Math.min(faceSize - 1, y0 + 1);
    const fx = x - x0,
      fy = y - y0;
    const read = (px: number, py: number) => {
      const off = face * faceStride + (py * faceSize + px) * 4 + ch;
      return srcHalf ? decodeFloat16(srcHalf[off]) : data[off];
    };
    const top = read(x0, y0) * (1 - fx) + read(x1, y0) * fx;
    const bot = read(x0, y1) * (1 - fx) + read(x1, y1) * fx;
    return top * (1 - fy) + bot * fy;
  };
  const out = isHalf
    ? new Uint16Array(width * height * 4)
    : new Uint8Array(width * height * 4);
  let dst = 0;
  for (let row = 0; row < height; row++) {
    // Both rgba16float radiance() and rgba8unorm textureImage() expect row 0 at bottom.
    const lat = ((row + 0.5) / height - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const y = Math.sin(lat);
    for (let col = 0; col < width; col++) {
      const lon = ((col + 0.5) / width - 0.5) * 2 * Math.PI;
      const x = cosLat * Math.cos(lon);
      const z = cosLat * Math.sin(lon);
      const ax = Math.abs(x),
        ay = Math.abs(y),
        az = Math.abs(z);
      let face: number, s: number, t: number;
      if (ax >= ay && ax >= az) {
        face = x >= 0 ? 0 : 1;
        s = (x >= 0 ? -z : z) / ax;
        t = -y / ax;
      } else if (ay >= ax && ay >= az) {
        face = y >= 0 ? 2 : 3;
        s = x / ay;
        t = (y >= 0 ? z : -z) / ay;
      } else {
        face = z >= 0 ? 4 : 5;
        s = (z >= 0 ? x : -x) / az;
        t = -y / az;
      }
      const u = (s + 1) * 0.5 * faceSize - 0.5;
      const v = (t + 1) * 0.5 * faceSize - 0.5;
      for (let ch = 0; ch < 4; ch++) {
        const val = sampleChannel(face, u, v, ch);
        out[dst++] = isHalf
          ? encodeFloat16(Math.min(65504, Math.max(0, val)))
          : Math.max(0, Math.min(255, Math.round(val)));
      }
    }
  }
  return new Texture({
    width,
    height,
    format: texture.format,
    colorSpace: texture.colorSpace,
    data: isHalf
      ? new Uint8Array(out.buffer, out.byteOffset, out.byteLength)
      : (out as Uint8Array),
  });
}

/** Read only the validated root Scene. Nested scene settings never replace a project's world. */
export function readWorld(
  asset: ThreeObjectAsset,
  root: Record<string, unknown>,
  images: ReadonlyMap<string, DecodedTexels>,
  original: (image: DecodedTexels) => string | undefined,
): EditorSettings {
  const scene = asset.root;
  const background = getSceneBackgroundColor(scene);
  const defaults = getSceneBackgroundDefaults(scene);
  const cube = getCubeBackgroundSettings(scene);
  const environment = getEnvironmentLight(scene);
  const bgEuler = eulerDegrees(cube?.rotation);
  const envEuler = eulerDegrees(environment?.rotation);
  const settings: EditorSettings = {
    ...initialSettings,
    backgroundMode: "color",
    background: background ? color(background) : initialSettings.background,
    backgroundIntensity: defaults?.intensity ?? 1,
    backgroundBlur: defaults?.blurriness ?? 0,
    backgroundRotation: bgEuler[1],
    ...(bgEuler[0] !== 0 && { backgroundRotationX: bgEuler[0] }),
    ...(bgEuler[2] !== 0 && { backgroundRotationZ: bgEuler[2] }),
    environment: "none",
    environmentIntensity: getEnvironmentIntensity(scene),
    environmentRotation: envEuler[1],
    ...(envEuler[0] !== 0 && { environmentRotationX: envEuler[0] }),
    ...(envEuler[2] !== 0 && { environmentRotationZ: envEuler[2] }),
  };
  const fog = getSceneFog(scene);
  if (fog) {
    settings.fog = fog.kind;
    settings.fogColor = color(fog.color);
    if (fog.kind === "linear") {
      settings.fogNear = fog.near;
      settings.fogFar = fog.far;
    } else settings.fogDensity = fog.density;
  }
  const { textures, bindings, images: sources } = asset.textureResources;
  function image(id: string) {
    const rawTexture = textures.get(id),
      binding = bindings.get(id);
    if (
      !(rawTexture instanceof Texture) ||
      (rawTexture.dimension !== "2d" && rawTexture.dimension !== "cube") ||
      !binding
    )
      throw new Error(
        "Use a screen image, equirectangular panorama, or 6-face cube texture.",
      );
    const converted =
      rawTexture.dimension === "cube"
        ? cubeToEquirectangular(rawTexture)
        : null;
    const texture = converted ?? rawTexture;
    try {
      if (
        !converted &&
        binding.mapping === 300 &&
        !binding.matrix.elements.every((v, i) => v === (i % 4 === 0 ? 1 : 0))
      )
        throw new Error("Screen backgrounds require an identity UV transform.");
      const url = binding.image ? sources.get(binding.image)?.url : undefined;
      const source = typeof url === "string" ? images.get(url) : undefined;
      const space: EditorSettings["backgroundColorSpace"] =
        binding.definition.colorSpace === ""
          ? "none"
          : texture.colorSpace === "srgb"
            ? "srgb"
            : "linear";
      const encoded =
        !converted && source && binding.definition.flipY !== false
          ? original(source)
          : undefined;
      const uri =
        encoded ??
        (texture.format === "rgba8unorm"
          ? (textureImage(texture) ?? encodeRgbaPngDataUrl(texture))
          : radiance(texture));
      if (!uri) throw new Error("Unable to encode the scene image.");
      if (texture.format === "rgba8unorm" && uri.length > 4 * 1024 * 1024)
        throw new Error(
          "A scene image exceeds the 4 MiB encoded texture limit.",
        );
      return { uri, space, isCube: converted !== null };
    } finally {
      converted?.dispose();
    }
  }
  if (typeof root.background === "string") {
    const { uri, space, isCube } = image(root.background);
    settings.backgroundImage = uri;
    settings.backgroundMode = cube || isCube ? "equirectangular" : "texture";
    settings.backgroundColorSpace = space;
  }
  if (typeof root.environment === "string") {
    const screen =
      typeof root.background === "string" &&
      settings.backgroundMode === "texture"
        ? bindings.get(root.background)
        : undefined;
    const light = bindings.get(root.environment);
    const sharedScreen =
      screen?.image !== undefined &&
      screen.image === light?.image &&
      screen.definition.colorSpace === light.definition.colorSpace &&
      screen.definition.flipY === light.definition.flipY;
    if (root.environment === root.background || sharedScreen) {
      settings.environment = "background";
      // The linked-light control is an offset from the backdrop's rotation.
      settings.environmentRotation = wrap(
        settings.environmentRotation - settings.backgroundRotation,
      );
      const envX = wrap(
        (settings.environmentRotationX ?? 0) -
          (settings.backgroundRotationX ?? 0),
      );
      const envZ = wrap(
        (settings.environmentRotationZ ?? 0) -
          (settings.backgroundRotationZ ?? 0),
      );
      if (envX !== 0) settings.environmentRotationX = envX;
      else delete settings.environmentRotationX;
      if (envZ !== 0) settings.environmentRotationZ = envZ;
      else delete settings.environmentRotationZ;
    } else {
      const { uri, space } = image(root.environment);
      settings.environment = "equirectangular";
      settings.environmentImage = uri;
      settings.environmentColorSpace = space;
    }
  }
  return settings;
}
