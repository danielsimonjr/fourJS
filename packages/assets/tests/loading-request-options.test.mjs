import { expect, it, vi } from "vitest";
import { FileLoader } from "three";
import { AssetManager, textLoader } from "../src/index.js";

it("matches r187 FileLoader transport options while retaining managed request ownership", async () => {
  const endpoint = "https://assets.example/models/text";
  const policy = {
    credentials: "include",
    headers: { "X-Asset": "mesh" },
    priority: "high",
    cache: "no-store",
  };
  const requests = [];
  const WebRequest = Request;
  class InspectRequest extends WebRequest {
    constructor(url, init) {
      super(url, init);
      requests.push({
        url: this.url,
        credentials: this.credentials,
        headers: Object.fromEntries(this.headers),
        priority: init.priority,
        cache: this.cache,
      });
    }
  }
  try {
    vi.stubGlobal("Request", InspectRequest);
    vi.stubGlobal("fetch", async () => ({
      status: 200,
      text: async () => "mesh",
    }));
    const reference = new FileLoader();
    reference.setWithCredentials(true);
    reference.setRequestHeader(policy.headers);
    reference.setPriority("high");
    reference.setCache("no-store");
    reference.setResponseType("text");
    const data = await new Promise((resolve, reject) =>
      reference.load(endpoint, resolve, undefined, reject),
    );
    expect(data).toBe("mesh");
  } finally {
    vi.unstubAllGlobals();
  }
  const actual = [],
    signals = [];
  const manager = new AssetManager({
    fetch: async (url, init) => {
      actual.push({
        url,
        credentials: init.credentials,
        headers: Object.fromEntries(new Headers(init.headers)),
        priority: init.priority,
        cache: init.cache,
      });
      signals.push(init.signal);
      return new Response("mesh");
    },
    requestOptions: (url) => (url === endpoint ? policy : undefined),
    abortController: () => new AbortController(),
  }).setURLModifier((name) => (name === "mesh" ? endpoint : name));
  expect(
    await Promise.all([
      manager.load("mesh", textLoader),
      manager.load("mesh", textLoader),
    ]),
  ).toEqual(["mesh", "mesh"]);
  expect(await manager.load("mesh", textLoader)).toBe("mesh");
  const bytes = [];
  for await (const chunk of manager.stream("mesh")) bytes.push(...chunk);
  expect(new TextDecoder().decode(Uint8Array.from(bytes))).toBe("mesh");
  expect(actual).toEqual([requests[0], requests[0]]);
  expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
  expect(signals[0]).not.toBe(signals[1]);
  await manager.load("https://other.example/data", textLoader);
  expect(actual[2].headers).toEqual({});
});

it("supports configured transports without a cancellation capability and retries policy failures", async () => {
  let reject = true;
  const fetch = vi.fn(async () => new Response("ok"));
  const manager = new AssetManager({
    fetch,
    requestOptions: () => {
      if (reject) throw new Error("offline");
      return { cache: "reload" };
    },
  });
  await expect(manager.load("logical", textLoader)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  reject = false;
  expect(await manager.load("logical", textLoader)).toBe("ok");
  expect(fetch).toHaveBeenCalledWith("logical", { cache: "reload" });
});
