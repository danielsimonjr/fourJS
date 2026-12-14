import { it, expect } from "vitest";
import { Chart, Gauge } from "../src/index.js";

it("exposes chronological measurements across wraparound and clear", () => {
  const plot = new Chart({ capacity: 3 });
  expect(plot.interactive).toBe(false);
  const out = new Float32Array(6);
  expect(plot.writePoints(out, 0, 1)).toBe(0);
  let paints = 0;
  plot.skin = {
    onContentChange() {
      paints++;
    },
  };
  plot.append(2);
  expect(plot.writePoints(out, 0, 4)).toBe(1);
  expect([...out.slice(0, 2)]).toEqual([0, 0.5]);
  for (const y of [-4, 0, 4]) plot.append(y);
  expect(plot.sampleCount).toBe(3);
  expect(plot.sample(0)).toBe(-4);
  expect(plot.writePoints(out, -2, 2)).toBe(3);
  expect([...out]).toEqual([0, 0, 0.5, 0.5, 1, 1]);
  plot.clear();
  expect(plot.sampleCount).toBe(0);
  expect(paints).toBe(5);
  expect(() => plot.sample(0)).toThrow(RangeError);
});
it("guards chart bounds before changing retained data", () => {
  const chart = new Chart({ interactive: true });
  expect(chart.interactive).toBe(true);
  chart.append(3);
  expect(() => chart.append(NaN)).toThrow(RangeError);
  expect(chart.sample(0)).toBe(3);
  for (const index of [-1, 0.1, 1])
    expect(() => chart.sample(index)).toThrow(RangeError);
  for (const capacity of [0, 1.5])
    expect(() => new Chart({ capacity })).toThrow(RangeError);
  expect(() => chart.writePoints(new Float32Array(), 0, 1)).toThrow(RangeError);
  expect(() => chart.writePoints(new Float32Array(2), 1, 1)).toThrow(
    RangeError,
  );
});
it("maps and clamps readings and only repaints on changes", () => {
  const gauge = new Gauge({ min: -10, max: 10, value: 0 });
  expect(gauge.interactive).toBe(false);
  expect(gauge.angle).toBe(Math.PI / 2);
  const seen: number[] = [];
  gauge.skin = {
    onContentChange() {
      seen.push(gauge.angle);
    },
  };
  gauge.value = 11;
  gauge.value = 12;
  gauge.value = -20;
  expect(seen).toEqual([0, Math.PI]);
  expect(gauge.value).toBe(-10);
  expect(() => {
    gauge.value = Infinity;
  }).toThrow(RangeError);
  expect(gauge.value).toBe(-10);
  const custom = new Gauge({ startAngle: -1, endAngle: 1, interactive: true });
  expect(custom.angle).toBe(-1);
  custom.value = 1;
  expect(custom.angle).toBe(1);
  expect(() => new Gauge({ max: 0 })).toThrow(RangeError);
  expect(() => new Gauge({ startAngle: NaN })).toThrow(RangeError);
});
