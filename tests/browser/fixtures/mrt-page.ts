import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, WebglColorAttachmentPass } from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  WebgpuColorAttachmentPass,
} from "@fourjs/render-webgpu";

const shader = {
  glsl: `#version 300 es
precision highp float;
in vec2 uv;
layout(location=0) out vec4 albedo;
layout(location=1) out vec4 position;
void main(){albedo=vec4(uv,0.0,1.0);position=vec4(uv*4.0,-0.5,0.5);}`,
  wgsl: `struct Outputs { @location(0) albedo:vec4f, @location(1) position:vec4f }
@fragment fn fs(@location(0) uv:vec2f)->Outputs {return Outputs(vec4f(uv,0.0,1.0),vec4f(uv*4.0,-0.5,0.5));}`,
};
/** Writes two formats in one native draw, resizes both outputs and reads their distinct texels. */
async function probeMrt(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const albedo = new RenderTarget({ width: 2, height: 2, depth: false }),
    position = new RenderTarget({ width: 2, height: 2, format: "rgba16float" });
  const glPass = new WebglColorAttachmentPass(shader),
    gpuPass = new WebgpuColorAttachmentPass(shader);
  const draw = () => {
    if (renderer instanceof WebglRenderer)
      glPass.render(renderer, [albedo, position]);
    else gpuPass.render(renderer, [albedo, position]);
  };
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    draw();
    const first = Array.from(new Uint8Array(await renderer.readPixels(albedo)));
    const second = Array.from(
      new Float32Array(await renderer.readPixels(position)),
    );
    albedo.resize(1, 1);
    position.resize(1, 1);
    draw();
    return [
      first,
      second,
      Array.from(new Float32Array(await renderer.readPixels(position))),
    ];
  } finally {
    glPass.dispose();
    gpuPass.dispose();
    albedo.dispose();
    position.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    probeMrt: typeof probeMrt;
  }
}
window.probeMrt = probeMrt;
