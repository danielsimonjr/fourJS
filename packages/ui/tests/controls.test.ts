import {
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
} from "@fourjs/input";
import { PerspectiveCamera, Scene } from "@fourjs/scene";
import { it, expect, vi } from "vitest";
import {
  EmbeddedViewport,
  List,
  Menu,
  Panel,
  ScrollView,
  TextInput,
  Tooltip,
  VirtualList,
  type UIWidget,
} from "../src/index.js";
function key(target: UIWidget, key: string, shift = false) {
  const event = new SceneKeyEvent({
    target,
    type: "keydown",
    key,
    code: key,
    modifiers: { shift },
  });
  dispatchKeyEvent(event, buildPropagationPath(target));
}
it("edits extended graphemes without splitting flags or combining marks", () => {
  const input = new TextInput({ text: "🇫🇷e\u0301" });
  const changed = vi.fn();
  input.skin = { onContentChange: changed };
  expect(() => input.select(1)).toThrow(RangeError);
  key(input, "ArrowLeft", true);
  expect([input.anchorIndex, input.caretIndex]).toEqual([6, 4]);
  key(input, "x");
  expect(input.text).toBe("🇫🇷x");
  key(input, "Home");
  key(input, "Delete");
  expect(input.text).toBe("x");
  key(input, "End");
  key(input, "Backspace");
  expect(input.text).toBe("");
  input.insert("a\nb");
  expect(input.text).toBe("ab");
  key(input, "ArrowLeft");
  key(input, "ArrowRight");
  expect(input.caretIndex).toBe(2);
  key(input, "F1");
  expect(input.text).toBe("ab");
  input.disabled = true;
  input.insert("c");
  key(input, "d");
  expect(input.text).toBe("ab");
  expect(changed).toHaveBeenCalled();
});
it("computes overflow, consumes bounded deltas and reclamps after resize", () => {
  const view = new ScrollView({ width: 100, height: 30, padding: 2 });
  const a = new Panel({ height: 25 }),
    b = new Panel({ height: 35 });
  view.add(a, b);
  view.layout();
  expect(view.scrollExtent).toBe(34);
  expect(view.scrollBy(50)).toBe(34);
  expect(b.layoutTop).toBe(-7);
  expect(view.scrollBy(-10)).toBe(-10);
  expect(() => view.scrollBy(NaN)).toThrow();
  view.height = 100;
  view.layout();
  expect(view.scrollTop).toBe(0);
  expect(a.layoutTop).toBe(2);
  view.disabled = true;
  expect(view.scrollBy(1)).toBe(0);
});
it("only fetches visible rows, including partial edges, and reveals keyboard selection", () => {
  const itemAt = vi.fn((i: number) => i);
  const view = new VirtualList({
    height: 22,
    count: 1000000,
    rowHeight: 10,
    itemAt,
  });
  view.layout();
  view.scrollBy(9);
  expect(view.rows().map((r) => r.top)).toEqual([-9, 1, 11, 21]);
  expect(itemAt).toHaveBeenCalledTimes(4);
  key(view, "End");
  expect(view.selectedIndex).toBe(999999);
  expect(view.rows().map((r) => r.index)).toEqual([999997, 999998, 999999]);
  key(view, "Home");
  expect(view.scrollTop).toBe(0);
  key(view, "ArrowDown");
  expect(view.selectedIndex).toBe(1);
  key(view, "ArrowUp");
  expect(view.selectedIndex).toBe(0);
  key(view, "F1");
  expect(() => view.select(-1)).toThrow();
  expect(() => new List({ rowHeight: 0, items: [] })).toThrow();
  const empty = new List({ rowHeight: 1, items: [] });
  key(empty, "End");
  expect(empty.rows()).toEqual([]);
});
it("dismisses menus on activation or escape", () => {
  const onChoose = vi.fn();
  const menu = new Menu({
    height: 40,
    rowHeight: 20,
    items: ["One", "Two"],
    onChoose,
  });
  menu.layout();
  menu.choose(1);
  expect(onChoose).not.toHaveBeenCalled();
  menu.open();
  expect(menu.focused).toBe(true);
  key(menu, "End");
  key(menu, "Enter");
  expect(onChoose).toHaveBeenCalledWith("Two", 1);
  expect(menu.visible).toBe(false);
  menu.open();
  key(menu, "Escape");
  expect(menu.focused).toBe(false);
  menu.disabled = true;
  menu.open();
  expect(menu.visible).toBe(false);
});
it("uses supplied clock deltas for focus hints", () => {
  const target = new TextInput();
  const hint = new Tooltip({ target });
  target.focus();
  hint.advance(0.25);
  expect(hint.visible).toBe(false);
  hint.advance(0.25);
  expect(hint.visible).toBe(true);
  target.blur();
  hint.advance(0);
  expect(hint.visible).toBe(false);
  expect(() => hint.advance(-1)).toThrow();
});
it("passes the skin a camera and pixel-sized surface after layout", () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera();
  const widget = new EmbeddedViewport({
    width: 63,
    height: 31,
    resolution: 2,
    camera,
    scene,
  });
  expect(widget.viewport()).toBeUndefined();
  widget.layout();
  expect(widget.scene).toBe(scene);
  expect(widget.viewport()).toMatchObject({
    camera,
    width: 126,
    height: 62,
    x: 0,
    y: 0,
  });
});
