import { expect, it } from "vitest";
import { WorkerPool, type PoolWorker } from "../src/index.js";

class EchoWorker implements PoolWorker<number, number> {
  sent: number[] = [];
  stopped = false;
  listeners = new Map<string, (event: { data: number }) => void>();
  addEventListener(type: string, fn: (event: { data: number }) => void) {
    this.listeners.set(type, fn);
  }
  postMessage(value: number) {
    if (value < 0) throw new Error("clone");
    this.sent.push(value);
  }
  terminate() {
    this.stopped = true;
  }
  emit(type: string, data = 0, message?: string) {
    this.listeners.get(type)?.(Object.assign({ data }, { message }));
  }
}
it("resizes a FIFO queue, retains in-flight requests and replaces a failed worker", async () => {
  const workers: EchoWorker[] = [];
  const pool = new WorkerPool<number, number>(() => {
    const worker = new EchoWorker();
    workers.push(worker);
    return worker;
  }, 1);
  const requests = [1, 2, 3, 4].map((v) => pool.run(v));
  expect(workers[0].sent).toEqual([1]);
  pool.limit = 2;
  expect(workers[1].sent).toEqual([2]);
  pool.limit = 1;
  workers[1].emit("message", 22);
  expect(workers[1].stopped).toBe(true);
  workers[0].emit("message", 11);
  expect(workers[0].sent).toEqual([1, 3]);
  workers[0].emit("error", 0, "decoder failed");
  await expect(requests[2]).rejects.toThrow("decoder failed");
  expect(workers[2].sent).toEqual([4]);
  workers[2].emit("message", 44);
  expect(await Promise.all([requests[0], requests[1], requests[3]])).toEqual([
    11, 22, 44,
  ]);
  pool.dispose();
});
it("recovers from factory and dispatch failures and settles every promise on disposal", async () => {
  const worker = new EchoWorker();
  let attempts = 0;
  const pool = new WorkerPool<number, number>(() => {
    if (!attempts++) throw new Error("factory");
    return worker;
  }, 1);
  expect(() => {
    pool.limit = 0;
  }).toThrow(RangeError);
  await expect(pool.run(0)).rejects.toThrow("factory");
  await expect(pool.run(-1)).rejects.toThrow("clone");
  const pending = [pool.run(2), pool.run(3)];
  pool.dispose();
  pool.dispose();
  for (const p of [...pending, pool.run(4)])
    await expect(p).rejects.toThrow("disposed");
  worker.emit("message");
  worker.emit("error");
  expect(worker.stopped).toBe(true);
});
