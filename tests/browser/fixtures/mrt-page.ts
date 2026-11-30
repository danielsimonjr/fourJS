import { Rectangle2 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  WebglColorAttachmentPass,
  readWebglPixelsAsync,
} from "@fourjs/render-webgl";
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
async function probeMrt(backend: "webgl" | "webgpu", samples = 1) {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const albedo = new RenderTarget({
      width: 2,
      height: 2,
      depth: false,
      samples,
    }),
    position = new RenderTarget({
      width: 2,
      height: 2,
      format: "rgba16float",
      samples,
    });
  const glPass = new WebglColorAttachmentPass(shader),
    gpuPass = new WebgpuColorAttachmentPass(shader);
  const draw = () => {
    if (renderer instanceof WebglRenderer)
      glPass.render(renderer, [albedo, position]);
    else gpuPass.render(renderer, [albedo, position]);
  };
  try {
    const canvas = document.createElement("canvas");
    await renderer.initialize({ canvas });
    draw();
    const first = Array.from(new Uint8Array(await renderer.readPixels(albedo)));
    const second = Array.from(
      new Float32Array(await renderer.readPixels(position)),
    );
    if (renderer instanceof WebglRenderer) {
      const gl = canvas.getContext("webgl2")!;
      const read = gl.createFramebuffer(),
        draw = gl.createFramebuffer();
      const pack = gl.createBuffer(),
        nextPack = gl.createBuffer();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
      gl.pixelStorei(gl.PACK_ROW_LENGTH, 12);
      gl.pixelStorei(gl.PACK_SKIP_ROWS, 2);
      gl.pixelStorei(gl.PACK_SKIP_PIXELS, 1);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 8);
      try {
        const options = { region: new Rectangle2(1, 0, 1, 2) };
        const bytes = readWebglPixelsAsync(renderer, albedo, options);
        const floats = readWebglPixelsAsync(renderer, position, options);
        const check = (expectedPack: WebGLBuffer | null) => {
          if (
            gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) !== read ||
            gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== draw ||
            gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) !== expectedPack ||
            gl.getParameter(gl.PACK_ALIGNMENT) !== 8 ||
            gl.getParameter(gl.PACK_ROW_LENGTH) !== 12 ||
            gl.getParameter(gl.PACK_SKIP_ROWS) !== 2 ||
            gl.getParameter(gl.PACK_SKIP_PIXELS) !== 1
          )
            throw Error("Asynchronous readback changed caller state.");
        };
        check(pack);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, nextPack);
        const [a, b] = await Promise.all([bytes, floats]);
        check(nextPack);
        if (
          !(a instanceof Uint8Array) ||
          !(b instanceof Float32Array) ||
          Array.from(a).join() !==
            [...first.slice(4, 8), ...first.slice(12, 16)].join() ||
          Array.from(b).join() !==
            [...second.slice(4, 8), ...second.slice(12, 16)].join()
        )
          throw Error("Asynchronous region mismatch.");
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
        gl.pixelStorei(gl.PACK_SKIP_ROWS, 0);
        gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0);
        gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
        gl.deleteFramebuffer(read);
        gl.deleteFramebuffer(draw);
        gl.deleteBuffer(pack);
        gl.deleteBuffer(nextPack);
      }
    }
    albedo.resize(1, 1);
    position.resize(1, 1);
    draw();
    const resized = Array.from(
      new Float32Array(await renderer.readPixels(position)),
    );
    const geometry = planeGeometry({ width: 1, height: 1 });
    const meshShader = {
      ...shader,
      meshVertex: {
        glsl: `#version 300 es
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec2 t;out vec2 uv;
void main(){gl_Position=vec4(p,1.0);uv=vec2(t.x,n.z);}`,
        wgsl: `struct O{@builtin(position) p:vec4f,@location(0) uv:vec2f}
@vertex fn vs(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) t:vec2f)->O{return O(vec4f(p,1.0),vec2f(t.x,n.z));}`,
      },
    };
    const meshGl = new WebglColorAttachmentPass(meshShader),
      meshGpu = new WebgpuColorAttachmentPass(meshShader);
    try {
      albedo.resize(4, 4);
      position.resize(4, 4);
      if (renderer instanceof WebglRenderer)
        meshGl.render(renderer, [albedo, position], geometry);
      else meshGpu.render(renderer, [albedo, position], geometry);
      return [
        first,
        second,
        resized,
        Array.from(new Uint8Array(await renderer.readPixels(albedo))),
        Array.from(new Float32Array(await renderer.readPixels(position))),
      ];
    } finally {
      geometry.dispose();
      meshGl.dispose();
      meshGpu.dispose();
    }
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

import { ArrayTexture, Texture, TextureSliceTarget } from "@fourjs/render";
import {
  copyWebglTextureSlice,
  readWebglTextureSlice,
  renderWebglTextureSlice,
} from "@fourjs/render-webgl";
import {
  copyWebgpuTextureSlice,
  readWebgpuTextureSlice,
  renderWebgpuTextureSlice,
} from "@fourjs/render-webgpu";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Renders normal scene geometry into a selected mip slice and reads neighboring native storage. */
async function probeSlice(
  backend: "webgl" | "webgpu",
  kind: "array" | "srgb" | "3d",
  samples = 1,
) {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const dimension = kind === "srgb" ? "array" : kind;
  const volume = dimension === "3d",
    half = volume;
  const texture = new Texture({
    width: 4,
    height: 4,
    depth: 4,
    dimension,
    colorSpace: kind === "srgb" ? "srgb" : "linear",
    format: half ? "rgba16float" : "rgba8unorm",
    mipmaps: true,
    filter: "nearest",
  });
  const target = new TextureSliceTarget({ texture, layer: 0 }, { samples });
  const geo = planeGeometry({ width: 2, height: 1 }),
    mat = new UnlitMaterial({ color: [half ? 2 : 0.5, 0, 0, 1] });
  const read = async (layer: number, mipLevel = 0) => {
    const slice = { texture, layer, mipLevel };
    const data =
      renderer instanceof WebglRenderer
        ? readWebglTextureSlice(renderer, slice)
        : await readWebgpuTextureSlice(renderer, slice);
    return Array.from(half ? new Float32Array(data) : new Uint8Array(data));
  };
  const copy = (source: RenderTarget, layer: number, mipLevel: number) => {
    if (renderer instanceof WebglRenderer)
      copyWebglTextureSlice(renderer, source, { texture, layer, mipLevel });
    else copyWebgpuTextureSlice(renderer, source, { texture, layer, mipLevel });
  };
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    const scene = new Scene(),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        bottom: -1,
        top: 1,
        near: 0.1,
        far: 10,
      }),
      mesh = new Mesh(geo, mat);
    camera.position.z = 2;
    mesh.position.y = 0.5;
    camera.updateProjectionMatrix();
    scene.add(camera, mesh);
    resolveWorldTransforms(scene);
    const views = [
      {
        ...createFullscreenViewport(camera),
        clearColor: [0, 0, 0, 0] as [number, number, number, number],
      },
    ];
    const render = () => {
      if (renderer instanceof WebglRenderer)
        renderWebglTextureSlice(renderer, scene, views, target);
      else renderWebgpuTextureSlice(renderer, scene, views, target);
    };
    target.select(2);
    render();
    const base = await read(2),
      untouched = await read(1);
    target.select(1, 1);
    mat.color[0] = 0;
    mat.color[2] = half ? 3 : 1;
    render();
    const mip = await read(1, 1);
    copy(target.surface, 0, 1);
    return {
      base,
      untouched,
      mip,
      copy: await read(0, 1),
      retained: await read(2),
    };
  } finally {
    target.dispose();
    texture.dispose();
    geo.dispose();
    mat.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    probeSlice: typeof probeSlice;
  }
}
window.probeSlice = probeSlice;

async function probeArrayUpdate(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const data = new Uint8Array(3 * 16);
  const texture = new ArrayTexture({
    width: 2,
    height: 2,
    depth: 3,
    data,
    mipmaps: true,
    colorSpace: "linear",
  });
  const read = async (layer: number, mipLevel: number) => {
    const slice = { texture, layer, mipLevel };
    const bytes =
      renderer instanceof WebglRenderer
        ? readWebglTextureSlice(renderer, slice)
        : await readWebgpuTextureSlice(renderer, slice);
    return Array.from(new Uint8Array(bytes));
  };
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    await read(0, 0);
    data.fill(73, 16, 32);
    data.fill(117, 32);
    texture.addLayerUpdate(2);
    return [
      await read(2, 0),
      await read(1, 0),
      await read(2, 1),
      await read(1, 1),
    ];
  } finally {
    renderer.dispose();
    texture.dispose();
  }
}
declare global {
  interface Window {
    probeArrayUpdate: typeof probeArrayUpdate;
  }
}
window.probeArrayUpdate = probeArrayUpdate;
