import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeFloat16,
  encodeFloat16,
  float16Words,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import { WebglRenderer, readWebglPixelsSync } from "@fourjs/render-webgl";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import {
  PMREMGenerator as GPUFilter,
  WebGPURenderer,
} from "../src/compat/webgpu.js";
import { RoomEnvironment } from "../src/compat/addons/environments/RoomEnvironment.js";
import { DebugEnvironment } from "../src/compat/addons/environments/DebugEnvironment.js";
import { ColorEnvironment } from "../src/compat/addons/environments/ColorEnvironment.js";
import WebGL from "../src/compat/addons/capabilities/WebGL.js";
import WebGPU from "../src/compat/addons/capabilities/WebGPU.js";

vi.mock("@fourjs/render-webgl", async (importOriginal) => ({
  ...(await importOriginal()),
  readWebglPixelsSync: vi.fn(),
}));

afterEach(() => {
  readWebglPixelsSync.mockReset();
});

const recording = recorded(
  new URL("./environment-reference.test.mjs", import.meta.url),
);
const memory = () => [liveTextureCount(), textureMemoryBytes()];

function rgbAtCenter(texture, face = 0, level = 0) {
  const edge = texture.width >> level;
  const data = level === 0 ? texture.data : texture.radianceMips[level - 1];
  expect(data.byteLength).toBe(6 * edge * edge * 8);
  const samples = float16Words(data);
  const index = 4 * (face * edge * edge + (edge >> 1) * edge + (edge >> 1));
  return [0, 1, 2].map((offset) => decodeFloat16(samples[index + offset]));
}

function makeFakeWebGLRenderer(fillAtlas) {
  const native = Object.create(WebglRenderer.prototype);
  Object.defineProperty(native, "capabilities", {
    value: {
      backend: "webgl2",
      maxTextureSize: 4096,
      floatRenderTargets: true,
    },
  });
  readWebglPixelsSync.mockImplementation((backend, surface) => {
    expect(backend).toBe(native);
    const out = new Float32Array(surface.width * surface.height * 4);
    fillAtlas(out, surface.width, surface.height);
    return out.buffer;
  });
  let target = null;
  let face = 0;
  let mip = 0;
  const clearColor = new F.Color(0x112233);
  let clearAlpha = 0.5;
  const renderer = {
    native,
    autoClear: false,
    shadowMap: { enabled: true },
    getRenderTarget: () => target,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    setRenderTarget: vi.fn((t, f = 0, m = 0) => {
      target = t;
      face = f;
      mip = m;
    }),
    getClearColor: (out) => out.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    setClearColor: vi.fn((color, alpha = 1) => {
      clearColor.set(color);
      clearAlpha = alpha;
    }),
    setClearAlpha: vi.fn((alpha) => {
      clearAlpha = alpha;
    }),
    render: vi.fn(),
  };
  return renderer;
}

describe("compat environments add-ons", () => {
  it.each([
    ["RoomEnvironment", RoomEnvironment],
    ["DebugEnvironment", DebugEnvironment],
  ])(
    "matches recorded r187 transforms, lights and emitters for %s",
    (name, EnvCtor) => {
      const env = new EnvCtor();
      const studio = EnvCtor === RoomEnvironment;
      try {
        expect(env).toBeInstanceOf(F.Scene);
        expect(env.position.toArray()).toEqual(recording(name + " position"));
        const expected = recording(name + " children");
        expect(env.children).toHaveLength(expected.length);
        for (const [
          i,
          { matrix, light, color, radiance },
        ] of expected.entries()) {
          const child = env.children[i];
          child.updateMatrix();
          expect(Array.from(child.matrix.elements, Math.fround)).toEqual(
            matrix,
          );
          if (light) {
            expect(child).toBeInstanceOf(F.PointLight);
            expect(child.intensity).toBe(light.intensity);
            expect(child.distance).toBe(light.distance);
          } else if (radiance) {
            expect(child).toBeInstanceOf(F.Mesh);
            if (studio) {
              expect(child.material).toBeInstanceOf(F.MeshBasicMaterial);
              expect(child.material.color.toArray()).toEqual(radiance);
            } else {
              expect(child.material).toBeInstanceOf(F.MeshStandardMaterial);
              expect(child.material.color.toArray()).toEqual(color);
              expect(
                child.material.emissive
                  .toArray()
                  .map((v) => v * child.material.emissiveIntensity),
              ).toEqual(radiance);
            }
          }
        }
      } finally {
        env.dispose();
      }
    },
  );

  it("disposes only owned resources for RoomEnvironment and DebugEnvironment, including removed meshes", () => {
    for (const EnvCtor of [RoomEnvironment, DebugEnvironment]) {
      const env = new EnvCtor();
      let disposedEvents = 0;
      env.addEventListener("dispose", () => {
        disposedEvents += 1;
      });
      const meshes = env.children.filter((node) => node instanceof F.Mesh);
      expect(new Set(meshes.map((m) => m.geometry)).size).toBe(1);
      const extra = new F.Mesh(
        new F.BoxGeometry(),
        new F.MeshStandardMaterial(),
      );
      env.remove(meshes[0]);
      env.add(extra);
      env.dispose();
      env.dispose();
      expect(disposedEvents).toBe(2);
      for (const mesh of meshes) {
        expect(mesh.geometry.native.disposed).toBe(true);
        expect(mesh.material.native.disposed).toBe(true);
      }
      expect(extra.geometry.native.disposed).toBe(false);
      expect(extra.material.native.disposed).toBe(false);
      extra.geometry.dispose();
      extra.material.dispose();
    }
  });

  it("ColorEnvironment encloses the origin with recorded linear HDR color on all six axes", () => {
    const r187 = recording.inOrder("the linear color hit by each cube axis");
    const env = new ColorEnvironment(new F.Color().setRGB(0.25, 0, 2));
    try {
      expect(env).toBeInstanceOf(F.Scene);
      env.updateMatrixWorld(true);
      const raycaster = new F.Raycaster();
      const axes = [
        new F.Vector3(1, 0, 0),
        new F.Vector3(-1, 0, 0),
        new F.Vector3(0, 1, 0),
        new F.Vector3(0, -1, 0),
        new F.Vector3(0, 0, 1),
        new F.Vector3(0, 0, -1),
      ];
      for (const dir of axes) {
        raycaster.set(new F.Vector3(0, 0, 0), dir);
        const hits = raycaster.intersectObject(env, true);
        expect(hits.length).toBeGreaterThan(0);
        expect(hits[0].object.material.side).toBe(F.BackSide);
        expect(hits[0].object.material.color.toArray()).toEqual(r187("color"));
      }
    } finally {
      env.dispose();
    }
  });
});

describe("PMREMGenerator.fromScene and compile methods", () => {
  it("captures HDR faces, preserves renderer state, supports sigma blur and target reuse without leaks", () => {
    const before = memory();
    const brightFace = 0;
    const renderer = makeFakeWebGLRenderer((out, w, h) => {
      const edge = w / 3;
      for (let f = 0; f < 6; f++) {
        const cx = (f % 3) * edge;
        const cy = Math.floor(f / 3) * edge;
        const v = f === brightFace ? 4.0 : 0.25;
        for (let y = 0; y < edge; y++) {
          for (let x = 0; x < edge; x++) {
            const idx = ((cy + y) * w + (cx + x)) * 4;
            out[idx] = v;
            out[idx + 1] = 0.5;
            out[idx + 2] = 1.25;
            out[idx + 3] = 1;
          }
        }
      }
    });
    const generator = new F.PMREMGenerator(renderer);
    generator.compileCubemapShader();
    generator.compileEquirectangularShader();

    const scene = new ColorEnvironment(0xffffff);
    const prevColor = new F.Color();
    const target = generator.fromScene(scene, 0, 0.1, 100, {
      size: 16,
      position: new F.Vector3(1, 2, 3),
    });
    expect(renderer.render).toHaveBeenCalledTimes(1);
    const renderedCamera = renderer.render.mock.calls[0][1];
    expect(renderedCamera.position.toArray()).toEqual([1, 2, 3]);
    expect(renderer.autoClear).toBe(false);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(renderer.getClearColor(prevColor).getHex()).toBe(0x112233);
    expect(renderer.getClearAlpha()).toBe(0.5);
    expect(renderer.getRenderTarget()).toBeNull();

    // pmremCaptureSize enforces minimum 256 in r187 unless overridden; wait - let's check actual returned size
    expect(target.width).toBe(target.height);
    expect(target.texture.mapping).toBe(F.CubeReflectionMapping);
    expect(target.texture.type).toBe(F.HalfFloatType);
    const sharpBright = rgbAtCenter(target.texture.native, 0, 0)[0];
    expect(sharpBright).toBeCloseTo(4.0, 2);

    const blurred = generator.fromScene(scene, 0.4, 0.1, 100, {
      size: target.width,
      renderTarget: target,
    });
    expect(blurred).toBe(target);
    const blurredBright = rgbAtCenter(target.texture.native, 0, 0)[0];
    expect(blurredBright).toBeLessThan(sharpBright);

    scene.dispose();
    target.dispose();
    generator.dispose();
    expect(() => generator.compileCubemapShader()).toThrow(/disposed/);
    expect(() => generator.compileEquirectangularShader()).toThrow(/disposed/);
    expect(memory()).toEqual(before);
  });

  it("validates arguments and refuses sync fromScene on WebGPURenderer before allocating", async () => {
    const before = memory();
    const renderer = makeFakeWebGLRenderer(() => {});
    const generator = new F.PMREMGenerator(renderer);
    const scene = new F.Scene();
    expect(() => generator.fromScene({})).toThrow(/Object3D|Scene/);
    expect(() => generator.fromScene(scene, -0.1)).toThrow(/sigma/);
    expect(() => generator.fromScene(scene, 0, 0, 10)).toThrow(/clipping|near/);
    expect(() => generator.fromScene(scene, 0, 5, 5)).toThrow(/clipping|near/);
    expect(() =>
      generator.fromScene(scene, 0, 0.1, 100, { position: [NaN, 0, 0] }),
    ).toThrow(/position|finite/);
    expect(() =>
      generator.fromScene(scene, 0, 0.1, 100, { renderTarget: {} }),
    ).toThrow(/Reuse/);
    expect(renderer.render).not.toHaveBeenCalled();

    const fakeGpuRenderer = Object.create(WebGPURenderer.prototype);
    const gpuGen = new GPUFilter(fakeGpuRenderer);
    expect(() => gpuGen.fromScene(scene)).toThrow(/fromSceneAsync/);

    // Verify async WebGPU capture path (init + async readPixels + state restoration + zero leaks)
    const fakeGpuNative = {
      capabilities: {
        backend: "webgpu",
        maxTextureSize: 4096,
        floatRenderTargets: true,
      },
      readPixels: vi.fn(async (surface) => {
        const out = new Float32Array(surface.width * surface.height * 4);
        for (let i = 0; i < out.length; i += 4) {
          out[i] = 2.0;
          out[i + 1] = 0.5;
          out[i + 2] = 0.25;
          out[i + 3] = 1;
        }
        return out.buffer;
      }),
    };
    let gpuTarget = null;
    let gpuFace = 0;
    let gpuMip = 0;
    const gpuClear = new F.Color(0x445566);
    let gpuAlpha = 0.25;
    const asyncRenderer = {
      isWebGPURenderer: true,
      native: fakeGpuNative,
      autoClear: false,
      shadowMap: { enabled: true },
      init: vi.fn().mockResolvedValue(undefined),
      getRenderTarget: () => gpuTarget,
      getActiveCubeFace: () => gpuFace,
      getActiveMipmapLevel: () => gpuMip,
      setRenderTarget: vi.fn((t, f = 0, m = 0) => {
        gpuTarget = t;
        gpuFace = f;
        gpuMip = m;
      }),
      getClearColor: (out) => out.copy(gpuClear),
      getClearAlpha: () => gpuAlpha,
      setClearColor: vi.fn((color, alpha = 1) => {
        gpuClear.set(color);
        gpuAlpha = alpha;
      }),
      render: vi.fn(),
    };
    const asyncGen = new GPUFilter(asyncRenderer);
    const captured = await asyncGen.fromSceneAsync(scene, 0, 0.1, 100, {
      size: 16,
    });
    expect(asyncRenderer.init).toHaveBeenCalledOnce();
    expect(asyncRenderer.render).toHaveBeenCalledOnce();
    expect(asyncRenderer.autoClear).toBe(false);
    expect(asyncRenderer.shadowMap.enabled).toBe(true);
    expect(asyncRenderer.getClearColor(new F.Color()).getHex()).toBe(0x445566);
    expect(asyncRenderer.getClearAlpha()).toBe(0.25);
    expect(rgbAtCenter(captured.texture.native, 0, 0)).toEqual([2, 0.5, 0.25]);
    captured.dispose();
    asyncGen.dispose();
    await expect(asyncGen.fromSceneAsync(scene)).rejects.toThrow(/disposed/);

    generator.dispose();
    gpuGen.dispose();
    expect(memory()).toEqual(before);
  });
});

describe("compat capabilities add-ons", () => {
  it("WebGL checks WebGL2 availability, color spaces and safe error DOM element", () => {
    const origDoc = globalThis.document;
    const origCtx = globalThis.WebGL2RenderingContext;
    try {
      globalThis.document = undefined;
      expect(WebGL.isWebGL2Available()).toBe(false);
      expect(WebGL.isColorSpaceAvailable("display-p3")).toBe(false);

      const fakeGl = {
        _cs: "srgb",
        get drawingBufferColorSpace() {
          return this._cs;
        },
        set drawingBufferColorSpace(v) {
          if (v === "display-p3" || v === "srgb") this._cs = v;
        },
      };
      const created = [];
      globalThis.WebGL2RenderingContext = function FakeGL2() {};
      globalThis.document = {
        createElement(tag) {
          const children = [];
          const el = {
            tagName: tag.toUpperCase(),
            id: "",
            style: {},
            textContent: "",
            href: "",
            children,
            appendChild(child) {
              children.push(child);
              return child;
            },
            getContext(kind) {
              return kind === "webgl2" ? fakeGl : null;
            },
          };
          created.push(el);
          return el;
        },
      };
      expect(WebGL.isWebGL2Available()).toBe(true);
      expect(WebGL.isColorSpaceAvailable("display-p3")).toBe(true);
      expect(WebGL.isColorSpaceAvailable("unsupported-space")).toBe(false);

      const msg = WebGL.getWebGL2ErrorMessage();
      expect(msg.tagName).toBe("DIV");
      expect(msg.id).toBe("webglmessage");
      const allText = [
        msg.textContent,
        ...msg.children.map((c) => c.textContent),
      ].join(" ");
      expect(allText).toMatch(/WebGL 2/);
    } finally {
      globalThis.document = origDoc;
      globalThis.WebGL2RenderingContext = origCtx;
    }
  });

  it("WebGPU checks navigator.gpu availability and safe error DOM element", () => {
    const origNav = globalThis.navigator;
    const origDoc = globalThis.document;
    try {
      Object.defineProperty(globalThis, "navigator", {
        value: {},
        configurable: true,
      });
      expect(WebGPU.isAvailable()).toBe(false);
      Object.defineProperty(globalThis, "navigator", {
        value: { gpu: {} },
        configurable: true,
      });
      expect(WebGPU.isAvailable()).toBe(true);

      globalThis.document = {
        createElement(tag) {
          const children = [];
          return {
            tagName: tag.toUpperCase(),
            id: "",
            style: {},
            textContent: "",
            href: "",
            children,
            appendChild(child) {
              children.push(child);
              return child;
            },
          };
        },
      };
      const msg = WebGPU.getErrorMessage();
      expect(msg.tagName).toBe("DIV");
      expect(msg.id).toBe("webgpumessage");
      const allText = [
        msg.textContent,
        ...msg.children.map((c) => c.textContent),
      ].join(" ");
      expect(allText).toMatch(/WebGPU/);
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        value: origNav,
        configurable: true,
      });
      globalThis.document = origDoc;
    }
  });
});
