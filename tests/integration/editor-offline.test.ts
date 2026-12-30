import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

const script = readFileSync(
  new URL("../../examples/editor/offline-worker.js", import.meta.url),
  "utf8",
);
const scope = "https://example.org/fourJS/editor/";
const files = [
  ["index.html", "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="],
  ["assets/mesh.wasm", "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB="],
];

function worker() {
  const events = new Map<string, (event: object) => void>();
  const prefix = "fourjs-editor:" + encodeURIComponent(scope) + ":";
  const version = "a".repeat(64);
  const old = prefix + "b".repeat(64);
  const keep = [
    "unrelated",
    prefix + "project",
    prefix + "c".repeat(64) + "-other",
  ];
  const keys = new Set([old, ...keep]);
  const addAll = vi.fn((_requests: Request[]) => Promise.resolve());
  const match = vi.fn((url: string) => Promise.resolve(url));
  const claim = vi.fn();
  const caches = {
    has: (name: string) => keys.has(name),
    keys: () => [...keys],
    delete: (name: string) => keys.delete(name),
    open(name: string) {
      keys.add(name);
      return { addAll };
    },
    match,
  };
  runInNewContext(script, {
    URL,
    Request,
    caches,
    self: {
      editorBuild: { files, version },
      registration: { scope },
      addEventListener: events.set.bind(events),
      clients: { claim },
    },
  });
  function send(type: string, request?: object) {
    let result: Promise<unknown> | undefined;
    const wait = (promise: Promise<unknown>) => {
      result = promise;
    };
    events.get(type)!({ request, waitUntil: wait, respondWith: wait });
    return result;
  }
  return {
    send,
    addAll,
    match,
    claim,
    keys,
    current: prefix + version,
    old,
    keep,
  };
}

it("installs one complete editor release before retiring its previous cache", async () => {
  const w = worker();
  await w.send("install");
  expect(w.claim).not.toHaveBeenCalled();
  expect(w.keys).toContain(w.old);
  expect(w.addAll).toHaveBeenCalledTimes(1);
  expect(
    w.addAll.mock.calls[0][0].map(({ url, integrity }) => [url, integrity]),
  ).toEqual(files.map(([path, hash]) => [scope + path, hash]));
  await w.send("activate");
  expect(w.keys).toEqual(new Set([w.current, ...w.keep]));
  expect(w.claim).toHaveBeenCalledOnce();
});

it("discards an incomplete install without removing the working release", async () => {
  const w = worker();
  w.addAll.mockRejectedValueOnce(new Error("Incomplete"));
  await expect(w.send("install")).rejects.toThrow("Incomplete");
  expect(w.keys).toEqual(new Set([w.old, ...w.keep]));
});

it("handles only editor navigations and exact public build assets", async () => {
  const w = worker();
  function get(path: string, mode = "navigate", method = "GET") {
    return w.send("fetch", {
      url: new URL(path, scope).href,
      method,
      mode,
      headers: new Headers(),
    });
  }
  expect(await get("./?launch=1")).toBe(scope + "index.html");
  expect(await get("assets/mesh.wasm", "cors")).toBe(
    scope + "assets/mesh.wasm",
  );
  for (const path of [
    "scene.json",
    "custom/index.html",
    "../",
    "https://example.net/index.html",
  ])
    expect(get(path)).toBeUndefined();
  expect(get("assets/mesh.wasm?project=1", "cors")).toBeUndefined();
  expect(get("index.html", "cors", "POST")).toBeUndefined();
  expect(w.match).toHaveBeenCalledTimes(2);
  expect(w.addAll).not.toHaveBeenCalled();
});
