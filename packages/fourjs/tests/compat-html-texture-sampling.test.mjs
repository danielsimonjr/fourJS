import { expect, it, vi } from "vitest";
import { HTMLTexture } from "../src/compat/html-texture.js";
import {
  FloatType,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  Texture,
  UnsignedByteType,
} from "../src/compat/texture.js";

it("updates sampler settings without replacing the captured element", () => {
  const handlers = new Set();
  const host = {
    getElementImageDefaultSize: () => ({ width: 3, height: 4 }),
    captureElementImage: () => ({ close() {} }),
    requestPaint: vi.fn(),
    addEventListener: (_, handler) => handlers.add(handler),
    removeEventListener: (_, handler) => handlers.delete(handler),
  };
  const element = { parentElement: host };
  const texture = new HTMLTexture(element, {
    colorSpace: "linear",
    wrap: "repeat",
    anisotropy: 2,
  });
  try {
    for (const paint of handlers) paint({ changedElements: [element] });
    expect(texture.nativeCube).toBeNull();
    expect(texture.height).toBe(4);
    expect(texture.wrapS).toBe(RepeatWrapping);
    expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
    const capture = texture.native;
    const version = texture.version;
    const paints = host.requestPaint.mock.calls.length;
    texture.needsUpdate = false;
    expect(texture.version).toBe(version);
    expect(host.requestPaint).toHaveBeenCalledTimes(paints);

    texture.colorSpace = NoColorSpace;
    texture.needsUpdate = true;
    expect(texture.native).toBe(capture);
    expect(capture.source.colorSpace).toBe("linear");
    expect(capture.source.anisotropy).toBe(2);
    expect(host.requestPaint).toHaveBeenCalledTimes(paints + 1);
    texture.version = 17;
    expect(texture.version).toBe(17);
    texture.validate();
    texture.type = FloatType;
    expect(() => texture.validate()).toThrow(/RGBA bytes/);
    texture.type = UnsignedByteType;
    expect(() => texture.validate()).not.toThrow();
    texture.image = element;
    expect(texture.native).toBe(capture);
    expect(handlers.size).toBe(1);
  } finally {
    texture.dispose();
  }
  expect(handlers.size).toBe(0);
  expect(() => texture.native).toThrow(/disposed/);
});

it("requires an element and refuses to copy an ordinary texture", () => {
  const html = new HTMLTexture(null);
  const ordinary = new Texture();
  try {
    expect(() => html.validate()).toThrow(/drawable canvas child/);
    expect(() => html.copy(ordinary)).toThrow(/Expected an HTMLTexture/);
  } finally {
    html.dispose();
    ordinary.dispose();
  }
});
