import { ShaderGraphBuilder } from "@fourjs/materials";
import { HTMLTexture, Texture, RenderTarget } from "@fourjs/render";
import {
  HTMLTexture as DrawableTexture,
  WebGLUtils,
  UnsignedByteType,
  RGBAFormat,
  RGBA_S3TC_DXT1_Format,
  SRGBColorSpace,
} from "fourJS/compat/three";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

/** Exercises two live DOM child textures, isolates repaints and compares the GPU orientation to native bytes. */
export async function probeHtmlTexture(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const canvas = document.createElement("canvas");
  canvas.setAttribute("content", "drawable");
  document.body.append(canvas);
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const ctx =
    backend === "webgpu"
      ? canvas.getContext("2d", { willReadFrequently: true })
      : null;
  if (ctx) {
    ctx.fillStyle = "rgb(17,34,51)";
    ctx.fillRect(0, 0, 16, 16);
    ctx.globalAlpha = 0.25;
    ctx.translate(1, 2);
  }

  await r.initialize({
    canvas: backend === "webgpu" ? document.createElement("canvas") : canvas,
  });
  r.resize(16, 16);
  if (backend === "webgl") {
    const gl = canvas.getContext("webgl2")!;
    const utility = WebGLUtils(gl, { get: (name) => gl.getExtension(name) });
    const srgb = gl.getExtension("WEBGL_compressed_texture_s3tc_srgb");
    if (
      utility.convert(UnsignedByteType) !== gl.UNSIGNED_BYTE ||
      utility.convert(RGBAFormat) !== gl.RGBA ||
      utility.convert(RGBA_S3TC_DXT1_Format, SRGBColorSpace) !==
        (srgb?.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT ?? null)
    )
      throw new Error(
        "WebGL format conversion differs from the current device.",
      );
  }
  const make = (background: string) => {
    const child = document.createElement("div");
    child.style.cssText = "width:4px;height:4px;background:" + background;
    child.setAttribute("drawable", "");
    canvas.append(child);
    return child;
  };
  const firstChild = make("linear-gradient(to bottom, red 50%, blue 50%)"),
    secondChild = make("lime");
  let events = 0;
  const listener = () => {
    events++;
  };
  canvas.addEventListener("paint", listener);
  const adapter = new DrawableTexture(firstChild, {
      filter: "nearest",
      readbackContext: ctx ?? undefined,
      colorSpace: "linear",
      mipmaps: true,
    }),
    t = adapter.native,
    other = new HTMLTexture(secondChild, {
      readbackContext: ctx ?? undefined,
      filter: "nearest",
    });
  const input = new RenderTarget({ width: 4, height: 4 }),
    dest = new RenderTarget({ width: 4, height: 4 });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("image");
  async function samples(image: Texture) {
    r.renderEffect({
      kind: "effect",
      source: input.colorTexture,
      target: dest,
      effect: { kind: "graph", graph: b.graph(), textures: { image } },
    });
    return [...new Uint8Array(await r.readPixels(dest))];
  }
  async function wait(t: HTMLTexture, v: number) {
    for (let f = 0; f < 120 && t.version === v; f++)
      await new Promise<void>((ok) => requestAnimationFrame(() => ok()));
    if (t.version === v)
      throw new Error("Missing paint: " + String(t.captureError));
  }
  async function matches(t: HTMLTexture, top: number[], bottom: number[]) {
    const bytes = new Uint8Array(64);
    for (let i = 0; i < 16; i++) bytes.set(i < 8 ? bottom : top, i * 4);
    const ref = new Texture({
      width: 4,
      height: 4,
      data: bytes,
      colorSpace: t.colorSpace,
      filter: "nearest",
    });
    try {
      const actual = await samples(t),
        expected = await samples(ref);
      if (t.captureError) throw t.captureError;
      if (!actual.every((v, i) => Math.abs(v - expected[i]) <= 1))
        throw new Error(
          JSON.stringify({
            actual: [actual.slice(0, 4), actual.slice(-4)],
            expected: [expected.slice(0, 4), expected.slice(-4)],
          }),
        );
      return true;
    } finally {
      ref.dispose();
    }
  }
  try {
    await wait(t, 0);
    await wait(other, 0);
    const first = await matches(t, [255, 0, 0, 255], [0, 0, 255, 255]);
    const v = t.version;
    firstChild.style.background =
      "linear-gradient(to bottom, yellow 50%, rgba(0,255,255,.5) 50%)";
    await wait(t, v);
    const edited = await matches(t, [255, 255, 0, 255], [0, 255, 255, 128]);
    adapter.dispose();
    const old = other.version,
      observed = events;
    secondChild.style.width = "8px";
    secondChild.style.background = "rgb(128, 64, 192)";
    await wait(other, old);
    const sibling =
      other.width === 8 &&
      (await matches(other, [128, 64, 192, 255], [128, 64, 192, 255]));
    return {
      first,
      edited,
      sibling,
      owned:
        firstChild.parentElement === canvas &&
        events > observed &&
        (!ctx ||
          (ctx.globalAlpha === 0.25 &&
            ctx.getTransform().e === 1 &&
            ctx.getImageData(0, 0, 1, 1).data.join(",") === "17,34,51,255")),
    };
  } finally {
    adapter.dispose();
    other.dispose();
    canvas.removeEventListener("paint", listener);
    input.dispose();
    dest.dispose();
    r.dispose();
    canvas.remove();
  }
}
