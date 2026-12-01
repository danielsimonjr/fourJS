import { ShaderGraphBuilder } from "@fourjs/materials";
import { expect, it, vi } from "vitest";
import {
  ShaderRenderTexture,
  convertToShaderTexture,
  RenderTarget,
  Texture,
} from "../src/index.js";

function fixture() {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("source");
  return {
    effect: { kind: "graph" as const, graph: b.graph() },
    source: new RenderTarget({ width: 8, height: 6 }),
    renderer: { renderEffect: vi.fn() },
  };
}
it("keeps its texture identity, caches explicit refreshes and retries a failed draw", () => {
  const { effect, source, renderer } = fixture();
  const pass = new ShaderRenderTexture(effect, {
    resolutionScale: 0.5,
    autoUpdate: false,
  });
  try {
    const first = pass.update(renderer, source.colorTexture);
    expect([first.width, first.height]).toEqual([4, 3]);
    const version = first.version;
    pass.update(renderer, source.colorTexture);
    expect(renderer.renderEffect).toHaveBeenCalledTimes(1);
    pass.invalidate();
    renderer.renderEffect.mockImplementationOnce(() => {
      throw new Error("test failure");
    });
    expect(() => pass.update(renderer, source.colorTexture)).toThrow(
      "test failure",
    );
    expect(pass.update(renderer, source.colorTexture)).toBe(first);
    expect(first.version).toBe(version);
    source.resize(14, 8);
    pass.resolutionScale = 0.25;
    pass.update(renderer, source.colorTexture);
    expect([first.width, first.height]).toEqual([3, 2]);
    expect(pass.resolutionScale).toBe(0.25);
    expect(() => {
      pass.resolutionScale = 0;
    }).toThrow(/scale/);
    pass.dispose();
    expect(() => pass.update(renderer, source.colorTexture)).toThrow(
      /disposed/,
    );
  } finally {
    pass.dispose();
    source.dispose();
  }
});
it("converts existing images without drawing and fixes explicit output dimensions", () => {
  const { effect, source, renderer } = fixture();
  const cpu = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  try {
    expect(convertToShaderTexture(cpu, renderer, source.colorTexture)).toBe(
      cpu,
    );
    expect(convertToShaderTexture(source, renderer, source.colorTexture)).toBe(
      source.colorTexture,
    );
    expect(
      convertToShaderTexture(
        source.colorTexture,
        renderer,
        source.colorTexture,
      ),
    ).toBe(source.colorTexture);
    expect(renderer.renderEffect).not.toHaveBeenCalled();
    const texture = convertToShaderTexture(
      effect,
      renderer,
      source.colorTexture,
      { size: [5, 3], format: "rgba8" },
    );
    expect([texture.width, texture.height]).toEqual([5, 3]);
    texture.renderTarget.dispose();
    expect(() => new ShaderRenderTexture(effect, { size: [0, 1] })).toThrow(
      /size/,
    );
    renderer.renderEffect.mockImplementationOnce(() => {
      throw new Error("draw");
    });
    expect(() =>
      convertToShaderTexture(effect, renderer, source.colorTexture),
    ).toThrow("draw");
  } finally {
    source.dispose();
    cpu.dispose();
  }
});
it("refuses feedback from the primary and named inputs", () => {
  const { source, renderer } = fixture();
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("other");
  const textures = { other: source.colorTexture };
  const pass = new ShaderRenderTexture({
    kind: "graph",
    graph: b.graph(),
    textures,
  });
  try {
    expect(() => pass.update(renderer, pass.target.colorTexture)).toThrow(
      /feedback/,
    );
    textures.other = pass.target.colorTexture;
    expect(() => pass.update(renderer, source.colorTexture)).toThrow(
      /feedback/,
    );
  } finally {
    pass.dispose();
    source.dispose();
  }
});
