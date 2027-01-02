import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShaderGraph } from "@fourjs/materials";
import TSLGraphEditor from "../src/compat/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js";
import { TSLGraphLoader } from "../src/compat/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js";
import { MeshStandardMaterial } from "../src/compat/three.js";

const red: ShaderGraph = {
  domain: "surface",
  nodes: [{ kind: "constant", type: "vec4", value: [1, 0, 0, 1] }],
  color: 0,
};

/** Uniform color, swizzled, then selected against black by a define. */
function tinted(flip: boolean): ShaderGraph {
  return {
    domain: "surface",
    defines: { FLIP: flip },
    nodes: [
      { kind: "uniform", type: "vec3", name: "tint" },
      { kind: "uniform", type: "float", name: "alpha" },
      { kind: "swizzle", source: 0, pattern: "zyx" },
      { kind: "select", define: "FLIP", then: 2, otherwise: 0 },
      { kind: "compose", type: "vec4", parts: [3, 1] },
    ],
    color: 4,
  };
}

beforeEach(() => TSLGraphLoader.clearGraphs());
afterEach(() => vi.unstubAllGlobals());

describe("TSLGraphEditor CPU evaluation", () => {
  const editor = () => {
    const value = new TSLGraphEditor();
    value.loadGraph({ id: "t", shaderGraph: tinted(true) });
    return value;
  };

  it("applies uniforms, swizzle and the live select branch", () => {
    const inputs = { tint: [1, 2, 3], alpha: 0.5 };
    expect(editor().getTSLFunction()(inputs)["color"]).toEqual([3, 2, 1, 0.5]);
    const other = new TSLGraphEditor();
    other.loadGraph({ id: "o", shaderGraph: tinted(false) });
    expect(other.getTSLFunction()(inputs)["color"]).toEqual([1, 2, 3, 0.5]);
  });

  it("uses zero for absent uniforms", () => {
    expect(editor().getTSLFunction()()["color"]).toEqual([0, 0, 0, 0]);
  });

  it.each([
    ["a wrong component count", { tint: [1, 2] }],
    ["a non-finite component", { tint: [1, 2, Number.NaN] }],
    ["a value that is not numeric", { tint: "red" }],
  ])("rejects %s", (_name, inputs) => {
    expect(() => editor().getTSLFunction()(inputs)).toThrow(
      "Invalid graph uniform: tint",
    );
  });

  it("names a node kind that it cannot evaluate", () => {
    const value = new TSLGraphEditor();
    value.loadGraph({
      id: "sum",
      shaderGraph: {
        domain: "surface",
        nodes: [
          { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
          { kind: "binary", op: "add", left: 0, right: 0 },
        ],
        color: 1,
      },
    });
    expect(() => value.getTSLFunction()()).toThrow(
      "Unsupported shader node for CPU evaluation: binary",
    );
  });

  it("copies node values of a plain graph and skips other nodes", () => {
    const value = new TSLGraphEditor();
    value.loadGraph({
      id: "plain",
      nodes: [null, 4, { id: 7, value: 1 }, { id: "k", value: 2 }],
    });
    expect(value.getTSLFunction()({ keep: 1 })).toEqual({ keep: 1, k: 2 });
    value.loadGraph({ id: "empty" });
    expect(value.getTSLFunction()({ keep: 1 })).toEqual({ keep: 1 });
    expect(new TSLGraphEditor().getTSLFunction()()).toEqual({});
  });
});

describe("TSLGraphEditor records", () => {
  it("returns nothing before a graph is loaded", () => {
    const editor = new TSLGraphEditor();
    expect(editor.getGraph()).toBeUndefined();
    expect(editor.getCode()).toBeUndefined();
    expect(editor.loadGraph("missing")).toBeNull();
    expect(editor.apply(null)).toBe(false);
    expect(editor.hasGraphs()).toBe(false);
  });

  it("names graphs from the id, the name or the order", () => {
    const editor = new TSLGraphEditor();
    expect(editor.loadGraph({ name: "named" })?.id).toBe("named");
    expect(editor.loadGraph({})?.id).toBe("graph-2");
    expect(editor.loadGraph("named")?.name).toBe("named");
  });

  it("drops stale code when a graph is reloaded without code", () => {
    const editor = new TSLGraphEditor();
    editor.loadGraph({ id: "c", code: "a" });
    expect(editor.getCodes()["c"]).toBe("a");
    editor.loadGraph({ id: "c" });
    expect(editor.getCode()).toBeUndefined();
    expect(editor.getCodes()).toEqual({});
  });

  it("reads graphs that only the shared loader holds", () => {
    TSLGraphLoader.setGraph("shared", { name: "s", code: "shared()" });
    const editor = new TSLGraphEditor();
    expect(editor.getGraph("shared")?.name).toBe("s");
    expect(editor.getCode("shared")).toBe("shared()");
    expect(editor.loadGraph("shared")?.id).toBe("s");
    expect(editor.getCode()).toBe("shared()");
    expect(editor.getGraph("shared")?.id).toBe("s");
    expect(TSLGraphLoader.getGraph("s")).toBeUndefined();
  });

  it("answers editor commands by explicit id or the active graph", () => {
    const editor = new TSLGraphEditor();
    editor.command("loadGraph", { graph: { id: "a", code: "a()" } });
    editor.command("loadGraph", { graph: { id: "b", code: "b()" } });
    expect(editor.command("getGraph", { id: "a" })).toMatchObject({ id: "a" });
    expect(editor.command("getGraph")).toMatchObject({ id: "b" });
    expect(editor.command("getCode", { id: "a" })).toBe("a()");
    expect(editor.command("getCode")).toBe("b()");
    expect(editor.command("getCodes")).toEqual({ a: "a()", b: "b()" });
    expect(editor.command("hasGraphs")).toBe(true);
    expect(editor.command("loadGraph")).toBeUndefined();
    expect(editor.command("restoreMaterial")).toBe(true);
    expect(editor.command("other")).toBeUndefined();
  });
});

describe("TSLGraphEditor materials and listeners", () => {
  it("removes its fields from a material that had none", () => {
    const editor = new TSLGraphEditor();
    const material: { userData?: Record<string, unknown> } = {};
    editor.restoreMaterial(null);
    expect(editor.apply(material, { id: "p" })).toBe(true);
    expect(material.userData?.["tslGraphApplied"]).toBe(true);
    editor.restoreMaterial();
    expect(material.userData).toEqual({});
  });

  it("restores fields even when user data was deleted", () => {
    const editor = new TSLGraphEditor();
    const material: { userData?: Record<string, unknown> } = {
      userData: { tslGraph: "before" },
    };
    editor.setMaterial(material);
    editor.setMaterial(material);
    delete material.userData;
    editor.restoreMaterial();
    expect(material.userData).toEqual({ tslGraph: "before" });
  });

  it("marks an unknown material for update on restore", () => {
    const editor = new TSLGraphEditor();
    const material = { needsUpdate: false };
    editor.setMaterial(null);
    editor.restoreMaterial(material);
    expect(material.needsUpdate).toBe(true);
  });

  it("rejects a native graph for a plain material", () => {
    const editor = new TSLGraphEditor();
    expect(() => editor.apply({}, { shaderGraph: red })).toThrow(
      "Native surface graphs require a supported mesh material.",
    );
  });

  it("puts the original shader back when a plain graph replaces a native one", () => {
    const editor = new TSLGraphEditor();
    const material = new MeshStandardMaterial();
    const before = material.renderMaterial;
    editor.apply(material, { id: "n", shaderGraph: red });
    expect(material.renderMaterial).not.toBe(before);
    editor.apply(material, { id: "p" });
    expect(material.renderMaterial.constructor).toBe(before.constructor);
  });

  it("reports events until the listener is removed", () => {
    const editor = new TSLGraphEditor();
    const seen: string[] = [];
    const stop = editor.onEvent("init", () => seen.push("a"));
    editor.onEvent("init", () => seen.push("b"));
    editor.init("host");
    stop();
    editor.init("host");
    expect(editor.inspector).toBe("host");
    expect(seen).toEqual(["a", "b", "b"]);
  });

  it("wraps results and errors for response listeners", () => {
    const editor = new TSLGraphEditor();
    const listener = vi.fn();
    const stop = editor.onResponse(listener) as () => void;
    expect(editor.onMessage({ command: "hasGraphs" })).toEqual({
      ok: true,
      result: false,
    });
    const failed = editor.onMessage({
      id: "7",
      command: "loadGraph",
      payload: { graph: { shaderGraph: { ...red, nodes: [] } } },
    });
    expect(failed).toMatchObject({ id: "7", ok: false });
    expect(failed.error).toContain("Error");
    expect(
      editor.onMessage({
        command: "loadGraph",
        payload: { graph: { shaderGraph: { ...red, nodes: [] } } },
      }),
    ).not.toHaveProperty("id");
    expect(editor.onMessage({ id: "8", command: "hasGraphs" }).id).toBe("8");
    editor.onResponse({ ok: true, result: "forwarded" });
    expect(listener).toHaveBeenLastCalledWith({
      ok: true,
      result: "forwarded",
    });
    stop();
    editor.onResponse({ ok: false });
    expect(listener).toHaveBeenCalledTimes(5);
  });
});

describe("TSLGraphLoader", () => {
  const bundle = JSON.stringify({
    graphs: { g: { code: "g()" } },
    codes: { extra: 5 },
  });

  it("decodes base64 and percent-encoded data URLs", () => {
    const loader = new TSLGraphLoader();
    const onLoad = vi.fn();
    const plain = loader.load("data:," + encodeURIComponent(bundle), onLoad);
    const encoded = loader.load("data:application/json;BASE64," + btoa(bundle));
    expect(plain).toEqual(encoded);
    expect(onLoad).toHaveBeenCalledWith(plain);
    expect(TSLGraphLoader.getCodes()).toEqual({ g: "g()", extra: "5" });
  });

  it("reports a data URL without a comma", () => {
    const onError = vi.fn();
    const loader = new TSLGraphLoader();
    expect(() => loader.load("data:x", undefined, undefined, onError)).toThrow(
      "Invalid graph data URL.",
    );
    expect(onError).toHaveBeenCalledOnce();
    expect(() => loader.load("data:x")).toThrow(URIError);
  });

  it("fetches a bundle and reports HTTP errors", async () => {
    vi.stubGlobal("fetch", (url: string) =>
      Promise.resolve(
        url === "ok" ? new Response(bundle) : new Response("", { status: 404 }),
      ),
    );
    const loader = new TSLGraphLoader();
    const onLoad = vi.fn();
    const onError = vi.fn();
    await expect(loader.load("ok", onLoad)).resolves.toHaveProperty("graphs.g");
    await expect(loader.load("ok")).resolves.toHaveProperty("codes.extra", "5");
    expect(onLoad).toHaveBeenCalledOnce();
    await expect(
      loader.load("gone", undefined, undefined, onError),
    ).rejects.toThrow("HTTP 404");
    await expect(loader.load("gone")).rejects.toThrow("HTTP 404");
    expect(onError).toHaveBeenCalledOnce();
  });

  it("ignores an empty bundle", () => {
    expect(new TSLGraphLoader().parse({})).toEqual({ graphs: {}, codes: {} });
  });

  it("finds a material graph by id, user data, name or uuid", () => {
    TSLGraphLoader.setGraph("k", { code: "k()" });
    TSLGraphLoader.setGraph("n", {});
    const loader = new TSLGraphLoader();
    const byData: { userData: Record<string, unknown> } = {
      userData: { tslGraphId: "k" },
    };
    expect(loader.parseMaterial(byData)).toMatchObject({
      id: "k",
      code: "k()",
    });
    expect(byData.userData["tslGraph"]).toEqual({ code: "k()" });
    expect(loader.parseMaterial({ name: "n" })).toMatchObject({
      id: "n",
      code: null,
    });
    expect(loader.parseMaterial({ uuid: "n" }).id).toBe("n");
    expect(loader.parseMaterial({}, "k").id).toBe("k");
    expect(loader.parseMaterial({})).toEqual({
      id: null,
      graph: null,
      code: null,
    });
    TSLGraphLoader.setCodes({ only: "only()" });
    expect(loader.parseMaterial({ name: "only" })).toEqual({
      id: null,
      graph: null,
      code: "only()",
    });
  });

  it("walks a scene and material arrays", () => {
    TSLGraphLoader.setGraph("k", {});
    const loader = new TSLGraphLoader();
    const scene = {
      traverse(
        visit: (object: {
          material?: { name: string }[] | { name: string };
        }) => void,
      ) {
        visit({});
        visit({ material: { name: "k" } });
        visit({ material: [{ name: "x" }, { name: "k" }] });
      },
    };
    expect(loader.parseMaterials(scene).map((r) => r.id)).toEqual([
      "k",
      null,
      "k",
    ]);
    expect(loader.parseMaterials([{ name: "k" }])).toHaveLength(1);
    expect(loader.parseMaterials({})).toEqual([]);
  });
});

describe("TSLGraphEditor restore targets", () => {
  it("restores a shader graph that another editor applied", () => {
    const material = new MeshStandardMaterial();
    new TSLGraphEditor().apply(material, { id: "first", shaderGraph: red });
    const first = material.renderMaterial;
    const editor = new TSLGraphEditor();
    editor.apply(material, { id: "second", shaderGraph: tinted(false) });
    editor.restoreMaterial();
    expect(material.renderMaterial).toMatchObject({
      graph: { nodes: red.nodes },
    });
    expect(material.renderMaterial.constructor).toBe(first.constructor);
  });

  it("adds no user data to a material that was never edited", () => {
    const editor = new TSLGraphEditor();
    const material: { userData?: Record<string, unknown> } = {};
    editor.setMaterial(material);
    editor.restoreMaterial();
    expect(material).not.toHaveProperty("userData");
  });
});
