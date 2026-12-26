import {
  AssetDependencies,
  DEFAULT_MAXIMUM_GRAPH_ASSETS,
} from "../src/asset-dependencies.js";
import { expect, it, vi } from "vitest";
import { AssetManager, type AssetLoader } from "../src/index.js";

function graph(edges: Record<string, string[]>) {
  const fetch = vi.fn((url: string) =>
    Promise.resolve(
      new Response(url, { status: url === "missing" ? 404 : 200 }),
    ),
  );
  const manager = new AssetManager({ fetch });
  const released: string[] = [];
  const loader: AssetLoader<{ dependencies: string[]; dispose(): void }> = {
    name: "manifest",
    load: (_response, url) =>
      Promise.resolve({
        dependencies: edges[url] ?? [],
        dispose() {
          released.push(url);
        },
      }),
  };
  return { manager, loader, fetch, released };
}

it.each(["declared", "mixed", "self"])(
  "rejects a %s cycle and permits a corrected retry",
  async (mode) => {
    const edges: Record<string, string[]> = {
      a: [mode === "self" ? "a" : "b"],
    };
    const { manager, loader, released } = graph(edges);
    if (mode === "declared") edges.b = ["a"];
    if (mode === "mixed") manager.registerDependency("b", "a");

    await expect(manager.loadGraph("a", loader)).rejects.toMatchObject({
      code: "ASSET_LOAD_FAILED",
      context: { url: "a", reason: "dependency-cycle" },
    });
    expect(manager.size).toBe(0);
    expect(released).toEqual(mode === "declared" ? ["b", "a"] : ["a"]);
    expect(manager.dependenciesOf("a")).toEqual([]);
    expect(manager.dependenciesOf("b")).toEqual(mode === "mixed" ? ["a"] : []);
    edges.a = [];
    await expect(
      manager.loadWithDependencies("a", loader),
    ).resolves.toMatchObject({ dependencies: [] });
    manager.dispose();
  },
);

it("visits a shared child once and keeps registered, root and declared load order", async () => {
  const { manager, loader, fetch } = graph({
    root: ["right", "left"],
    right: ["leaf"],
  });
  const child = { ...loader, name: "child" };
  manager.registerDependency("root", "left");
  manager.registerDependency("left", "leaf");
  const result = await manager.loadGraph("root", loader, {
    dependencyLoader: child,
  });
  const order = ["leaf", "left", "root", "right"];
  expect([...result.loaded.keys()]).toEqual(order);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(order);
  expect(result.root).toBe(manager.get("root", loader));
  expect(manager.dependenciesOf("root")).toEqual(["left", "right"]);
  for (const url of order)
    expect(manager.release(url, url === "root" ? loader : child)).toBe(true);
  expect(manager.size).toBe(0);
  manager.dispose();
});

it("rolls back a failed graph in reverse order without taking another owner's reference", async () => {
  const { manager, loader, released } = graph({
    root: ["first", "second", "missing"],
  });
  manager.registerDependency("root", "shared");
  const shared = await manager.load("shared", loader);
  await expect(
    manager.loadWithDependencies("root", loader),
  ).rejects.toMatchObject({
    context: { status: 404, url: "missing" },
  });
  expect(released).toEqual(["second", "first", "root"]);
  expect(manager.size).toBe(1);
  expect(manager.refCount("shared", loader)).toBe(1);
  expect(manager.get("shared", loader)).toBe(shared);
  expect(manager.dependenciesOf("root")).toEqual(["shared"]);
  manager.dispose();
  expect(released.at(-1)).toBe("shared");
});

it("preserves the load failure and releases every acquisition when a disposer throws", async () => {
  const { manager, loader, released } = graph({ root: ["child", "missing"] });
  const child = {
    name: "throws",
    load: () =>
      Promise.resolve({
        dispose() {
          throw new Error("cleanup failed");
        },
      }),
  };
  await expect(
    manager.loadGraph("root", loader, { dependencyLoader: child }),
  ).rejects.toMatchObject({ context: { status: 404 } });
  expect(manager.size).toBe(0);
  expect(released).toEqual(["root"]);
  manager.dispose();
});

it("leaves a replacement cache slot alone after a clear during traversal", async () => {
  const { manager, loader, released } = graph({ root: ["child"] });
  const child = {
    name: "child",
    async load() {
      manager.clear();
      await manager.load("root", loader);
      throw new Error("decode failed");
    },
  };
  await expect(
    manager.loadGraph("root", loader, { dependencyLoader: child }),
  ).rejects.toMatchObject({ context: { url: "child" } });
  expect(manager.refCount("root", loader)).toBe(1);
  expect(released).toEqual(["root"]);
  manager.dispose();
});

it("rolls back when the last result aborts the graph before publication", async () => {
  const { manager } = graph({});
  const controller = new AbortController();
  const loader = {
    name: "root",
    load: () =>
      Promise.resolve({
        get dependencies() {
          controller.abort();
          return [];
        },
      }),
  };
  await expect(
    manager.loadGraph("root", loader, { signal: controller.signal }),
  ).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(manager.size).toBe(0);
  manager.dispose();
});

it("loads a registered chain at the default graph limit in prerequisite order", async () => {
  const graph = new AssetDependencies();
  const urls = Array.from({ length: DEFAULT_MAXIMUM_GRAPH_ASSETS }, (_, i) =>
    String(i),
  );
  for (let i = 1; i < urls.length; i++) graph.register(urls[i - 1], urls[i]);
  const acquire = (value: string) => Promise.resolve({ value, dispose() {} });
  const result = await graph.load(
    "0",
    () => acquire("0"),
    acquire,
    () => {},
  );
  expect(result.root).toBe("0");
  expect([...result.loaded.keys()]).toEqual(urls.reverse());
});
