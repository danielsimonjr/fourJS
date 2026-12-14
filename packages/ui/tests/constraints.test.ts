import { it, expect } from "vitest";
import {
  GridPanel,
  ConstraintPanel,
  Panel,
  ScrollView,
  layoutDevicePixels,
  type UIWidget,
} from "../src/index.js";
function box(child: UIWidget) {
  return [
    child.layoutLeft,
    child.layoutTop,
    child.measuredWidth,
    child.measuredHeight,
  ];
}
it("flows equal tracks in both directions and recomputes nested percentages at device scale", () => {
  const grid = new GridPanel({ columns: 2, gap: 10, rtl: true, padding: 5 });
  const a = new ConstraintPanel(),
    b = new Panel(),
    c = new Panel(),
    skip = new Panel({ width: 1000 });
  skip.enabled = false;
  const badge = new Panel({ margin: { right: 2, bottom: 3 } });
  a.add(badge);
  a.constrain(badge, { width: "50%", height: "25%", end: "10%", bottom: 2 });
  grid.add(skip, a, b, c);
  layoutDevicePixels(grid, 440, 240, 2);
  expect(box(a)).toEqual([115, 5, 100, 50]);
  expect(box(b)).toEqual([5, 5, 100, 50]);
  expect(box(c)).toEqual([115, 65, 100, 50]);
  expect(box(badge)).toEqual([38, 32.5, 50, 12.5]);
  grid.rtl = false;
  a.rtl = true;
  layoutDevicePixels(grid, 420, 220, 1);
  expect(box(a)).toEqual([5, 5, 200, 100]);
  expect(box(badge)).toEqual([20, 70, 100, 25]);
  expect(badge.position.y).toBe(-70);
});
it("anchors clamped sizes at start and top with physical margins", () => {
  const root = new ConstraintPanel({
    width: 220,
    height: 120,
    padding: 10,
    rtl: true,
  });
  const child = new Panel({
    maxWidth: 90,
    minHeight: 20,
    margin: { right: 5, left: 3, top: 2 },
  });
  root.add(child);
  root.constrain(child, {
    start: "10%",
    end: 0,
    width: 4,
    top: 80,
    bottom: 15,
  });
  root.layout();
  expect(box(child)).toEqual([95, 92, 90, 20]);
  root.rtl = false;
  root.layout();
  expect(box(child)).toEqual([33, 92, 90, 20]);
  root.constrain(child, { end: 5, bottom: 10, width: 20, height: 30 });
  root.layout();
  expect(box(child)).toEqual([180, 70, 20, 30]);
});
it("measures intrinsic tracks with fixed offsets and scrolls overflow", () => {
  const scroll = new ScrollView({ width: 80, height: 35 });
  const grid = new GridPanel({ columns: 2, gap: 4, padding: 1 });
  const first = new Panel({ width: 12, height: 14, margin: 1 });
  grid.add(first, new Panel(), new Panel());
  grid.constrain(first, { start: 2, top: 4 });
  scroll.add(grid);
  scroll.layout();
  expect(box(grid)).toEqual([0, 0, 38, 46]);
  expect(box(first)).toEqual([4, 6, 12, 14]);
  expect(scroll.scrollBy(100)).toBe(11);
  expect(grid.layoutTop).toBe(-11);
});
it("rejects invalid constraints and viewport sizes before replacing valid state", () => {
  expect(() => new GridPanel({ columns: 1.5 })).toThrow(RangeError);
  expect(() => new GridPanel({ columns: 2, gap: -1 })).toThrow(RangeError);
  const panel = new ConstraintPanel(),
    child = new Panel();
  panel.add(child);
  panel.constrain(child, { width: "12.5%", height: 10 });
  for (const width of [-1, Infinity, "-2%" as const])
    expect(() => panel.constrain(child, { width })).toThrow(RangeError);
  for (const ratio of [0, Infinity, -1, NaN])
    expect(() => layoutDevicePixels(panel, 40, 20, ratio)).toThrow(RangeError);
  expect(() => layoutDevicePixels(panel, 40, NaN, 1)).toThrow(RangeError);
  expect(panel.width).toBeNull();
  layoutDevicePixels(panel, 40, 20, 1);
  expect(box(child)).toEqual([0, 0, 5, 10]);
});
