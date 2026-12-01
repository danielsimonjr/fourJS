import {
  CubeTexture,
  DataUtils,
  HalfFloatType,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  PMREMGenerator,
  SRGBColorSpace,
  WebGLCubeRenderTarget,
  WebGLRenderer,
} from "three";
import {
  createPrefilteredEnvironment,
  decodeFloat16,
  float16Words,
  Texture,
} from "@fourjs/render";

export function compareLdrPrefilter() {
  const renderer = new WebGLRenderer();
  const generator = new PMREMGenerator(renderer);
  const rgba = [121, 178, 76, 255],
    edge = 8;
  const face = document.createElement("canvas");
  face.width = face.height = edge;
  const ctx = face.getContext("2d");
  ctx.fillStyle = "rgb(121,178,76)";
  ctx.fillRect(0, 0, edge, edge);
  try {
    return ["srgb", "linear"].map((colorSpace) => {
      const cube = new CubeTexture(Array(6).fill(face));
      cube.colorSpace =
        colorSpace === "srgb" ? SRGBColorSpace : LinearSRGBColorSpace;
      cube.needsUpdate = true;
      const target = new WebGLCubeRenderTarget(edge, {
        type: HalfFloatType,
        colorSpace: LinearSRGBColorSpace,
        generateMipmaps: false,
        minFilter: LinearMipmapLinearFilter,
        depthBuffer: false,
      });
      target.texture.mipmaps = [
        { width: edge, height: edge },
        { width: 4, height: 4 },
        { width: 2, height: 2 },
      ];
      const native = new Texture({
        width: edge,
        height: edge,
        dimension: "cube",
        format: "rgba8unorm",
        colorSpace,
        data: Uint8Array.from(
          { length: 24 * edge * edge },
          (_, i) => rgba[i % 4],
        ),
      });
      const output = createPrefilteredEnvironment(native, {
        faceSize: edge,
        samples: 16,
      });
      try {
        generator.fromCubemap(cube, target);
        const pixels = new Uint16Array(4);
        renderer.readRenderTargetPixels(target, 4, 4, 1, 1, pixels, 0);
        const ref = Array.from(pixels, (v) => DataUtils.fromHalfFloat(v));
        const actual = Array.from(float16Words(output.data).slice(0, 4), (v) =>
          decodeFloat16(v),
        );
        return { actual, ref };
      } finally {
        cube.dispose();
        target.dispose();
        native.dispose();
        output.dispose();
      }
    });
  } finally {
    generator.dispose();
    renderer.dispose();
  }
}
