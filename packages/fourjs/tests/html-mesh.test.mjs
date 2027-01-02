import { expect, it, vi } from "vitest";
import { HTMLMesh } from "../src/html-mesh.js";
import { HTMLMesh as CompatHTMLMesh } from "../src/compat/addons/interactive/HTMLMesh.js";
function fixture() {
  const listeners = new Map(),
    calls = [],
    events = [];
  let repaint;
  const rect = { left: 4, top: 8, width: 32, height: 24 };
  const style = {
    fontSize: "12px",
    fontWeight: "400",
    fontFamily: "Arial",
    color: "rgb(10, 20, 30)",
    accentColor: "auto",
    backgroundColor: "white",
    paddingLeft: "1px",
    paddingTop: "2px",
    borderRadius: "2px",
    overflow: "hidden",
  };
  for (const side of ["Left", "Right", "Top", "Bottom"])
    Object.assign(style, {
      ["border" + side + "Width"]: "1px",
      ["border" + side + "Style"]: "solid",
      ["border" + side + "Color"]: "black",
    });
  const ctx = new Proxy(
    {
      getImageData: (_x, _y, w, h) => ({
        data: new Uint8ClampedArray(w * h * 4),
      }),
    },
    {
      get: (target, key) =>
        target[key] ?? ((...args) => calls.push([key, ...args])),
    },
  );
  const canvas = { getContext: () => ctx };
  const view = {
    getComputedStyle: (n) => ({ ...style, ...n.style }),
    dispatchEvent: (e) => events.push(e.type),
    MouseEvent: class {
      constructor(type, init) {
        this.type = type;
        Object.assign(this, init);
      }
    },
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    MutationObserver: class {
      constructor(cb) {
        repaint = cb;
      }
      observe() {}
      disconnect() {
        repaint = undefined;
      }
    },
  };
  const doc = {
    createElement: () => canvas,
    defaultView: view,
    createRange: () => ({
      selectNodeContents() {},
      getBoundingClientRect: () => rect,
    }),
  };
  const node = (nodeName, options = {}) => ({
    ownerDocument: doc,
    nodeName,
    nodeType: 1,
    childNodes: [],
    getBoundingClientRect: () => rect,
    addEventListener: (t, f) => listeners.set(t, f),
    removeEventListener: (t) => listeners.delete(t),
    dispatchEvent: (e) => events.push(e.type),
    focus: () => events.push("focus"),
    ...options,
  });
  const root = node("DIV");
  return {
    root,
    node,
    canvas,
    ctx,
    calls,
    rect,
    events,
    listeners,
    mutate: () => repaint?.(),
  };
}
it("updates and disposes the native DOM texture through the compatibility mesh", () => {
  const f = fixture();
  const mesh = new CompatHTMLMesh(f.root);
  const map = mesh.native.material.map;
  const version = map.version;
  mesh.update();
  expect(map.version).toBe(version + 1);
  mesh.dispose();
  expect(f.listeners.size).toBe(0);
});

it("paints boxes, clipped text, images, canvas and form states, then releases coalesced repaint listeners", () => {
  vi.useFakeTimers();
  const f = fixture();
  try {
    const controls = [
      "text",
      "number",
      "email",
      "password",
      "color",
      "checkbox",
      "radio",
      "range",
      "button",
    ].map((type) =>
      f.node("INPUT", {
        type,
        value: type === "range" ? "5" : "abc",
        checked: true,
        min: "0",
        max: "10",
      }),
    );
    const text = f.node("#text", { nodeType: 3, nodeValue: "word" });
    f.root.childNodes.push(
      ...controls,
      text,
      f.node("IMG"),
      f.node("CANVAS"),
      f.node("SCRIPT"),
      f.node("#comment", { nodeType: 8 }),
      f.node("DIV", { style: { display: "none" } }),
      f.node("DIV", { style: { visibility: "hidden" } }),
      f.node("DIV", {
        style: {
          borderLeftWidth: "3px",
          borderRightStyle: "none",
          borderTopWidth: "0px",
          overflow: "auto",
        },
        childNodes: [f.node("#text", { nodeType: 3, nodeValue: null })],
      }),
    );
    const mesh = new HTMLMesh(f.root),
      map = mesh.material.map;
    expect(
      f.calls.some(([key, arg]) => key === "fillText" && arg === "***"),
    ).toBe(true);
    expect(f.calls.filter(([key]) => key === "drawImage")).toHaveLength(2);
    const initial = map.version;
    f.rect.width = 40;
    f.mutate();
    f.listeners.get("input")();
    f.listeners.get("change")();
    vi.advanceTimersByTime(20);
    expect(map.version).toBe(initial + 1);
    expect(map.width).toBe(40);
    controls.forEach((n) => {
      n.checked = false;
      n.style = { accentColor: "rgb(240,240,240)", textTransform: "uppercase" };
    });
    mesh.update();
    expect(
      f.calls.some(([key, arg]) => key === "fillText" && arg === "ABC"),
    ).toBe(true);
    mesh.emit("surfaceinteraction", {
      type: "pointermove",
      data: { x: 0.5, y: 0.5 },
    });
    expect(f.events).toEqual([]);
    mesh.emit("surfaceinteraction", {
      type: "click",
      data: { x: 0.5, y: 0.5 },
    });
    expect(f.events).toContain("focus");
    expect(f.events).toContain("input");
    expect(controls[7].value).toBe("5");
    mesh.emit("surfaceinteraction", {
      type: "mousemove",
      data: { x: 2, y: 2 },
    });
    mesh.emit("surfaceinteraction", {
      type: "mousedown",
      data: { x: 0.25, y: 0.5 },
    });
    mesh.emit("surfaceinteraction", {
      type: "mouseup",
      data: { x: 0.5, y: 0.5 },
    });
    f.mutate();
    mesh.dispose();
    mesh.update();
    mesh.dispose();
    vi.advanceTimersByTime(50);
    expect(f.listeners.size).toBe(0);
    expect(map.disposed).toBe(true);
    expect(mesh.geometry.disposed).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
it("rejects unreadable or unavailable canvas hosts and empty layout before registering listeners", () => {
  const f = fixture();
  f.canvas.getContext = () => null;
  expect(() => new HTMLMesh(f.root)).toThrow(/2D/);
  f.canvas.getContext = () => f.ctx;
  f.ctx.getImageData = () => {
    throw Error("unreadable");
  };
  expect(() => new HTMLMesh(f.root)).toThrow("unreadable");
  f.rect.width = 0;
  expect(() => new HTMLMesh(f.root)).toThrow(/width/);
  expect(f.listeners.size).toBe(0);
});
