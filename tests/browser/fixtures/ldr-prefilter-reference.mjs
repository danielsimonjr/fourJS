import {
  CubeTexture,
  DataUtils,
  HalfFloatType,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  PMREMGenerator,
  Scene,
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
        if (generator.fromCubemap(cube, target) !== target)
          throw new Error("Expected supplied Three.js target");
        if (
          createPrefilteredEnvironment(native, {
            target: output,
            samples: 16,
          }) !== output
        )
          throw new Error("Expected supplied fourJS target");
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

/** Compare face centers after blurring a captured scene with one bright sky face. */
export function compareScenePreblur() {
  const edge = 16;
  const sky = new CubeTexture(
    Array.from({ length: 6 }, (_, f) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 2;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = f === 2 ? "white" : "black";
      ctx.fillRect(0, 0, 2, 2);
      return canvas;
    }),
  );
  sky.needsUpdate = true;
  const scene = new Scene();
  scene.background = sky;
  const renderer = new WebGLRenderer();
  const generator = new PMREMGenerator(renderer);
  const sigma = 0.7;
  const capture = Float32Array.from({ length: 24 * edge * edge }, (_, i) =>
    i % 4 === 3 || Math.floor(i / (4 * edge * edge)) === 2 ? 1 : 0,
  );
  const native = createPrefilteredEnvironment(
    { width: edge, height: edge, data: capture },
    { faceSize: edge, samples: 16, sigma },
  );
  try {
    const target = generator.fromScene(scene, sigma);
    try {
      const pixels = new Uint16Array(4);
      const actual = [],
        ref = [];
      for (let f = 0; f < 6; f++) {
        renderer.readRenderTargetPixels(
          target,
          target.width / 2,
          target.height / 2,
          1,
          1,
          pixels,
          f,
        );
        ref.push(DataUtils.fromHalfFloat(pixels[0]));
        actual.push(
          decodeFloat16(
            float16Words(native.data)[
              4 * ((f * edge + edge / 2) * edge + edge / 2)
            ],
          ),
        );
      }
      return { actual, ref };
    } finally {
      target.dispose();
    }
  } finally {
    native.dispose();
    generator.dispose();
    renderer.dispose();
    sky.dispose();
  }
}
