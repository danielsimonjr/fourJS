import type {
  WebXRCompositionLayer,
  WebXRProjectionSubImage,
  WebXRShape,
  WebXRShapeBinding,
} from "fourJS";

/** Drives each surface writer with real 2D and cube textures in a simulated XR binding. */
export function shapeTextureProbe(gl: WebGL2RenderingContext) {
  const framebuffer = gl.createFramebuffer();
  const resources = new Map<
    WebXRCompositionLayer,
    { texture: WebGLTexture; cube: boolean }
  >();
  const pixels: number[][] = [];
  function create(cube: boolean) {
    const texture = gl.createTexture();
    const target = cube ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D;
    gl.bindTexture(target, texture);
    gl.texStorage2D(target, 1, gl.RGBA8, 2, 2);
    const layer = {
      needsRedraw: true,
      destroy() {
        gl.deleteTexture(texture);
      },
    };
    resources.set(layer, { texture, cube });
    return layer;
  }
  const binding: WebXRShapeBinding = {
    createQuadLayer: () => create(false),
    createCylinderLayer: () => create(false),
    createEquirectLayer: () => create(false),
    createCubeLayer: () => create(true),
    getSubImage(layer) {
      const { texture } = resources.get(layer)!;
      return {
        colorTexture: texture,
        depthStencilTexture: null,
        imageIndex: null,
        viewport: { x: 0, y: 0, width: 2, height: 2 },
      };
    },
  };
  const requests: WebXRShape[] = (
    ["quad", "cylinder", "equirect", "cube"] as const
  ).map((kind, i) => ({
    init: { kind, viewPixelWidth: 2, viewPixelHeight: 2 },
    draw(image: WebXRProjectionSubImage) {
      const previous = gl.getParameter(
        gl.FRAMEBUFFER_BINDING,
      ) as WebGLFramebuffer | null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      try {
        for (let face = 0; face < (kind === "cube" ? 6 : 1); face++) {
          const target =
            kind === "cube"
              ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + face
              : gl.TEXTURE_2D;
          gl.framebufferTexture2D(
            gl.FRAMEBUFFER,
            gl.COLOR_ATTACHMENT0,
            target,
            image.colorTexture,
            0,
          );
          if (
            gl.checkFramebufferStatus(gl.FRAMEBUFFER) !==
            gl.FRAMEBUFFER_COMPLETE
          )
            throw new Error("Incomplete XR shape surface");
          gl.clearBufferfv(
            gl.COLOR,
            0,
            new Float32Array([(i + 1) / 8, face / 8, 0, 1]),
          );
          const sample = new Uint8Array(4);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, sample);
          pixels.push(Array.from(sample));
        }
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, previous);
      }
    },
  }));
  return {
    binding,
    requests,
    pixels,
    dispose() {
      gl.deleteFramebuffer(framebuffer);
    },
  };
}
