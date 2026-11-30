import { expect, it } from "vitest";
import { WorkerPool as ThreePool } from "three/addons/utils/WorkerPool.js";
import { WorkerPool } from "../src/worker-pool.js";

function worker(label, log) {
  const handlers = new Map();
  return {
    addEventListener(event, handler) {
      handlers.set(event, handler);
    },
    postMessage(value, transfer) {
      log.push([label, value, transfer.length]);
    },
    complete(value) {
      handlers.get("message")({ data: value });
    },
    terminate() {},
  };
}
it("matches r187 deferred setup, worker factory replacement and queued dispatch", async () => {
  async function exercise(ref) {
    const log = [],
      workers = [];
    const pool = ref ? new ThreePool(2) : new WorkerPool(undefined, 2);
    const send = (x) =>
      ref
        ? pool.postMessage(x, [new ArrayBuffer(2)]).then((r) => r.data)
        : pool.run(x, [new ArrayBuffer(2)]);
    await expect(send(0)).rejects.toThrow();
    const factory = (name) => () => {
      const w = worker(name, log);
      workers.push(w);
      return w;
    };
    pool.setWorkerCreator(factory("first"));
    const a = send(1);
    pool.setWorkerCreator(factory("second"));
    const b = send(2),
      c = send(3);
    workers[0].complete(10);
    workers[0].complete(30);
    workers[1].complete(20);
    const d = send(4);
    workers[0].complete(40);
    const values = await Promise.all([a, b, c, d]);
    pool.dispose();
    return { log, values };
  }
  expect(await exercise(false)).toEqual(await exercise(true));
});

it("rejects a duplicate worker factory result while keeping the outstanding request live", async () => {
  const w = worker("same", []),
    pool = new WorkerPool(() => w, 2);
  const first = pool.run(1);
  await expect(pool.run(2)).rejects.toThrow(/new worker/);
  w.complete(10);
  await expect(first).resolves.toBe(10);
  pool.dispose();
});
