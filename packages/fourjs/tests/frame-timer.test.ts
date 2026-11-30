import { expect, it } from "vitest";
import { FrameTimer } from "../src/index.js";

it("samples a scaled clock once per frame", () => {
  let time = 100;
  const t = new FrameTimer(() => time);
  expect(t.update(90).delta).toBe(0);
  expect(t.update(200).delta).toBe(0.1);
  t.timeScale = 2;
  time = 450;
  expect(t.update().delta).toBe(0.5);
  expect(t.delta).toBe(0.5);
  expect(t.elapsed).toBe(0.6);
  t.timeScale = 0;
  expect(t.update(500).delta).toBe(0);
  time = 1500;
  expect(t.reset().elapsed).toBe(0.6);
  t.timeScale = 1;
  expect(t.update(1600).delta).toBe(0.1);
});

it("excludes hidden intervals even when animation callbacks stop and releases listeners on reconnection", () => {
  class Page extends EventTarget {
    hidden = false;
  }
  let time = 0;
  const a = new Page(),
    b = new Page();
  const t = new FrameTimer(() => time).connect(a);
  time = 100;
  expect(t.update().elapsed).toBe(0.1);
  a.hidden = true;
  a.dispatchEvent(new Event("visibilitychange"));
  time = 500;
  expect(t.update().delta).toBe(0);
  time = 5000;
  a.hidden = false;
  a.dispatchEvent(new Event("visibilitychange"));
  time = 5100;
  expect(t.update().delta).toBe(0.1);
  t.connect(b);
  time = 5200;
  a.dispatchEvent(new Event("visibilitychange"));
  t.dispose();
  time = 5300;
  b.dispatchEvent(new Event("visibilitychange"));
  expect(t.update().delta).toBe(0.1);
  t.dispose();
});
