import { afterEach, expect, it, vi } from "vitest";
import { LoadingManager as Fixture } from "./fixtures/loading-manager.mjs";
import { FileLoader, Loader } from "../src/compat/file-loader.js";
import {
  DefaultLoadingManager,
  LoadingManager,
} from "../src/compat/loading-manager.js";
import { ObjectLoader } from "../src/compat/loaders.js";
import { XYZLoader } from "../src/compat/addons/loaders/XYZLoader.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function record(Manager = LoadingManager) {
  const events = [];
  const log =
    (name) =>
    (...args) =>
      events.push([name, ...args]);
  const manager = new Manager(log("done"), log("progress"), log("error"));
  manager.onStart = log("start");
  return { manager, events, log };
}

it("matches the r187 fixture across overlapping URLs, errors, rewrites and separate batches", () => {
  function run(Manager) {
    const { manager, events } = record(Manager);
    manager.setURLModifier((url) => "models/" + url);
    const file = manager.resolveURL("cafe\u0301.glb");
    manager.itemStart(file);
    manager.itemStart(file);
    manager.itemStart("other");
    manager.itemError("other");
    manager.itemEnd("other");
    manager.itemEnd(file);
    manager.itemEnd(file);
    manager.setURLModifier(undefined);
    manager.itemStart(manager.resolveURL("new"));
    manager.itemEnd("new");
    return events;
  }
  const expected = run(Fixture);
  expect(expected[0]).toEqual(["start", "models/café.glb", 0, 1]);
  expect(run(LoadingManager)).toEqual(expected);
});

it("uses the shared manager, chainable settings and first matching handler", () => {
  const manager = new LoadingManager();
  const loader = new FileLoader();
  for (const instance of [loader, new ObjectLoader(), new XYZLoader()]) {
    expect(instance).toBeInstanceOf(Loader);
    expect(instance.manager).toBe(DefaultLoadingManager);
  }
  expect(loader).toMatchObject({
    crossOrigin: "anonymous",
    withCredentials: false,
    path: "",
    resourcePath: "",
    requestHeader: {},
    priority: "auto",
    cache: "default",
  });
  expect(
    loader.setCrossOrigin("use-credentials").setResourcePath("textures/"),
  ).toBe(loader);
  expect(loader.resourcePath).toBe("textures/");
  expect(loader.crossOrigin).toBe("use-credentials");
  const handler = new XYZLoader(manager);
  const rule = /\.xyz$/gi;
  expect(manager.addHandler(rule, handler).addHandler(/\.xyz$/i, loader)).toBe(
    manager,
  );
  expect(manager.getHandler("a.XYZ")).toBe(handler);
  expect(manager.getHandler("a.xyz")).toBe(handler);
  expect(manager.getHandler("a.xyz.bak")).toBeNull();
  expect(manager.removeHandler(rule).removeHandler(rule)).toBe(manager);
  expect(manager.getHandler("a.xyz")).toBe(loader);
  manager.itemEnd("missing");
});

it("honors custom load implementations and refuses an unimplemented network operation", async () => {
  class Custom extends Loader {
    load(url, resolve, progress) {
      progress(0.5);
      resolve(url.toUpperCase());
    }
  }
  const progress = vi.fn();
  expect(await new Custom().loadAsync("cpu", progress)).toBe("CPU");
  expect(progress).toHaveBeenCalledWith(0.5);
  await expect(new Loader().loadAsync("unused")).rejects.toThrow(
    /must implement/,
  );
});

it("streams actual bytes, passes request policy and resolves the logical path once", async () => {
  const { manager, events, log } = record();
  const resolve = vi.fn((url) => "cdn/" + url);
  manager.setURLModifier(resolve);
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(65));
      controller.enqueue(Uint8Array.of(66, 67));
      controller.close();
    },
  });
  const request = vi.fn(
    async () => new Response(body, { headers: { "Content-Length": "3" } }),
  );
  vi.stubGlobal("fetch", request);
  const reader = new FileLoader(manager)
    .setPath("files/")
    .setRequestHeader({ Accept: "text/plain" })
    .setWithCredentials(true)
    .setPriority("high")
    .setCache("reload");
  const bytes = [];
  await new Promise((resolve, reject) =>
    reader.load(
      "cafe\u0301",
      (data) => {
        log("data")(data);
        resolve();
      },
      (event) =>
        bytes.push([event.loaded, event.total, event.lengthComputable]),
      reject,
    ),
  );
  expect(resolve).toHaveBeenCalledExactlyOnceWith("files/café");
  expect(request).toHaveBeenCalledWith(
    "cdn/files/café",
    expect.objectContaining({
      headers: { Accept: "text/plain" },
      credentials: "include",
      priority: "high",
      cache: "reload",
      signal: expect.any(AbortSignal),
    }),
  );
  expect(bytes).toEqual([
    [0, 3, true],
    [1, 3, true],
    [3, 3, true],
  ]);
  expect(events).toEqual([
    ["start", "cdn/files/café", 0, 1],
    ["data", "ABC"],
    ["progress", "cdn/files/café", 1, 1],
    ["done"],
  ]);
});

it("decodes binary, JSON, encoded text and blobs without any remote service", async () => {
  const reader = new FileLoader();
  const progress = vi.fn();
  const url = "data:application/octet-stream;base64,AAEC/w==";
  const bytes = await reader
    .setResponseType("arraybuffer")
    .loadAsync(url, progress);
  expect([...new Uint8Array(bytes)]).toEqual([0, 1, 2, 255]);
  expect(progress).toHaveBeenLastCalledWith({
    loaded: 4,
    total: 0,
    lengthComputable: false,
  });
  const blob = await reader.setResponseType("blob").loadAsync(url);
  expect(blob.type).toBe("application/octet-stream");
  expect(await blob.arrayBuffer()).toEqual(bytes);
  expect(
    await reader
      .setResponseType("json")
      .loadAsync("data:application/json,%7B%22ok%22%3Atrue%7D"),
  ).toEqual({ ok: true });
  expect(
    await reader
      .setResponseType("text")
      .setMimeType('text/plain; Charset="utf-16le"')
      .loadAsync("data:text/plain,%41%00%42%00"),
  ).toBe("AB");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes,
    })),
  );
  const plain = await reader.setResponseType("blob").loadAsync("asset");
  expect(plain.type).toBe("");
});

it("uses the host document parser only for document requests", async () => {
  const loader = new FileLoader().setResponseType("document");
  vi.stubGlobal("DOMParser", undefined);
  await expect(loader.loadAsync("data:text/xml,%3Ca/%3E")).rejects.toThrow();
  const parse = vi.fn((source, type) => ({ source, type }));
  vi.stubGlobal(
    "DOMParser",
    class {
      parseFromString = parse;
    },
  );
  const doc = await loader.loadAsync("data:text/xml,%3Ca/%3E");
  expect(doc).toEqual({ source: "<a/>", type: "text/xml" });
  await loader
    .setMimeType("text/html; charset=utf-8")
    .loadAsync("data:text/plain,hello");
  expect(parse).toHaveBeenLastCalledWith("hello", "text/html");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, text: async () => "<b/>" })),
  );
  expect(await loader.setMimeType("").loadAsync("document")).toEqual({
    source: "<b/>",
    type: "application/xml",
  });
});

it("reports transport failures to callers before counting failed items, including decoder errors", async () => {
  const { manager, events, log } = record();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response("missing", { status: 404 }))
      .mockResolvedValueOnce(new Response("not json"))
      .mockRejectedValueOnce(new Error("offline")),
  );
  const loader = new FileLoader(manager);
  const error = await new Promise((resolve, reject) =>
    loader.load("missing", reject, undefined, (error) => {
      log("caught")(error.context.status);
      resolve(error);
    }),
  );
  expect(error.message).toMatch(/HTTP 404/);
  expect(events).toEqual([
    ["start", "missing", 0, 1],
    ["caught", 404],
    ["error", "missing"],
    ["progress", "missing", 1, 1],
    ["done"],
  ]);
  await expect(
    loader.setResponseType("json").loadAsync("malformed"),
  ).rejects.toThrow();
  await expect(loader.loadAsync("disconnected")).rejects.toThrow(
    /Fetch failed/,
  );
  expect(events.slice(-3)).toEqual([
    ["error", "disconnected"],
    ["progress", "disconnected", 3, 3],
    ["done"],
  ]);
  manager.setURLModifier(() => {
    throw Error("invalid path");
  });
  await expect(loader.loadAsync("unresolved")).rejects.toThrow("invalid path");
  expect(events).toHaveLength(13);
});

it("cancels a stalled body and pending sibling fetches, then permits immediate retries", async () => {
  const { manager, events } = record();
  const a = new FileLoader(manager),
    b = new FileLoader(manager);
  const cancel = vi.fn(),
    waiting = vi.fn();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(1));
    },
    cancel,
  });
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(body))
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(new Response("retry"));
  vi.stubGlobal("fetch", request);
  const first = a.loadAsync("a", ({ loaded }) => {
    if (loaded === 1) waiting();
  });
  const second = b.loadAsync("b");
  await vi.waitFor(() => expect(waiting).toHaveBeenCalled());
  expect(a.abort()).toBe(a);
  await expect(first).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(cancel).toHaveBeenCalledOnce();
  expect(request.mock.calls[1][1].signal.aborted).toBe(false);
  const original = manager.abortController;
  expect(manager.abort()).toBe(manager);
  expect(original.signal.aborted).toBe(true);
  expect(manager.abortController.signal.aborted).toBe(false);
  await expect(second).rejects.toMatchObject({
    context: { reason: "aborted" },
  });
  expect(await a.loadAsync("a")).toBe("retry");
  expect(events.filter(([event]) => event === "error")).toEqual([
    ["error", "a"],
    ["error", "b"],
  ]);
  expect(events.at(-2)).toEqual(["progress", "a", 3, 3]);
  expect(request.mock.calls[2][1].credentials).toBe("same-origin");
});

it("supports a callback-only loading hooks object without its own abort controller", async () => {
  const manager = {
    resolveURL: (x) => x,
    itemStart: vi.fn(),
    itemError: vi.fn(),
    itemEnd: vi.fn(),
  };
  const loader = new FileLoader(manager);
  expect(await loader.loadAsync("data:,plain")).toBe("plain");
  expect(manager.itemEnd).toHaveBeenCalledOnce();
  expect(manager.itemError).not.toHaveBeenCalled();
});

it("emits browser progress events and keeps the request policy stable across dependent files", async () => {
  class Event {
    constructor(type, init) {
      this.type = type;
      Object.assign(this, init);
    }
  }
  vi.stubGlobal("ProgressEvent", Event);
  const fetch = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetch);
  class Pair extends FileLoader {
    async fetchAndParse(url, assets, options) {
      await super.fetchAndParse(url, assets, options);
      return super.fetchAndParse("companion", assets, options);
    }
  }
  const loader = new Pair().setRequestHeader({ Accept: "text/plain" });
  const progress = vi.fn();
  const result = loader.loadAsync("first", progress);
  loader.requestHeader.Accept = "application/json";
  loader.setWithCredentials(true);
  expect(await result).toBe("ok");
  const last = progress.mock.calls.at(-1)[0];
  expect(last).toBeInstanceOf(Event);
  expect(last).toMatchObject({ type: "progress", loaded: 2 });
  expect(fetch).toHaveBeenLastCalledWith(
    "companion",
    expect.objectContaining({
      headers: { Accept: "text/plain" },
      credentials: "same-origin",
    }),
  );
});
