import {
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
} from "@fourjs/input";
import { expect, it, vi } from "vitest";
import {
  Button,
  OptionGroup,
  Panel,
  Tabs,
  Toggle,
  Tooltip,
  collectFocusOrder,
} from "../src/index.js";

function press(target: Button, key: string) {
  const event = new SceneKeyEvent({ type: "keydown", target, key, code: key });
  dispatchKeyEvent(event, buildPropagationPath(target));
  return event.defaultPrevented;
}

it("keeps one tab stop and announces a selection exactly once", () => {
  const onChange = vi.fn();
  const group = new OptionGroup({ options: ["x", "y", "z"], onChange });
  const [x, y, z] = group.buttons;
  expect(group.selected).toBeNull();
  expect(group.role).toBe("radiogroup");
  expect(x.role).toBe("radio");
  expect(collectFocusOrder(group)).toEqual([x]);
  x.activate();
  expect(x.checked).toBe(true);
  expect(press(x, "Enter")).toBe(true);
  expect(press(x, "F1")).toBe(false);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(press(x, "ArrowLeft")).toBe(true);
  expect(z.focused).toBe(true);
  expect(x.checked).toBe(false);
  expect(z.checked).toBe(true);
  expect(collectFocusOrder(group)).toEqual([z]);
  y.disabled = true;
  press(z, "ArrowUp");
  expect(group.selected).toBe("x");
  press(x, "ArrowRight");
  expect(group.selected).toBe("z");
  press(z, "ArrowDown");
  expect(group.selected).toBe("x");
  press(x, "End");
  press(z, "Home");
  const changes = ["x", "z", "x", "z", "x", "z", "x"];
  expect(onChange.mock.calls.flat()).toEqual(changes);
  x.disabled = true;
  expect(collectFocusOrder(group)).toEqual([z]);
  z.disabled = true;
  press(x, "ArrowDown");
  expect(group.selected).toBe("x");
  expect(collectFocusOrder(group)).toEqual([]);
  group.dispose();
  expect(z.disposed).toBe(true);
  group.selected = "z";
  expect(group.selected).toBe("x");
});

it("ignores inactive groups and steps over unavailable choices", () => {
  const group = new OptionGroup({
    options: ["one", "two", "three"],
    selected: "one",
    optionWidth: 120,
    optionHeight: 40,
  });
  const [one, two, three] = group.buttons;
  group.layout();
  expect(two.measuredWidth).toBe(120);
  expect(three.measuredHeight).toBe(40);
  group.disabled = true;
  expect(collectFocusOrder(group)).toEqual([]);
  two.activate();
  expect(press(one, "ArrowDown")).toBe(false);
  group.disabled = false;
  group.enabled = false;
  two.activate();
  expect(press(one, "End")).toBe(false);
  group.enabled = true;
  expect(group.selected).toBe("one");
  two.visible = false;
  press(one, "ArrowRight");
  expect(group.selected).toBe("three");
  two.visible = true;
  two.enabled = false;
  press(three, "ArrowLeft");
  expect(group.selected).toBe("one");
});

it("rejects ambiguous configurations and unknown selections", () => {
  expect(new OptionGroup({ options: [] }).buttons).toHaveLength(0);
  expect(() => new OptionGroup({ options: ["x", "x"] })).toThrow(RangeError);
  expect(() => new Tabs({ contents: {} })).toThrow(RangeError);
  const same = new Panel();
  const contents = { a: same, b: same };
  expect(() => new Tabs({ contents })).toThrow(RangeError);
  const missing = { contents: { a: same }, activeTab: "b" };
  expect(() => new Tabs(missing)).toThrow(RangeError);
  expect(same.parent).toBeNull();
});

it("keeps pane state and moves focus out of a hidden nested pane", () => {
  const parent = new Panel();
  const nested = new Panel();
  const toggle = new Toggle({ checked: true });
  const back = new Button();
  nested.add(toggle);
  const onChange = vi.fn();
  const contents = { Edit: nested, Preview: back };
  const tabs = new Tabs({ contents, onChange });
  parent.add(tabs);
  const [edit, preview] = tabs.strip.buttons;
  expect(tabs.strip.role).toBe("tablist");
  expect(edit.role).toBe("tab");
  expect(tabs.activeTab).toBe("Edit");
  expect(collectFocusOrder(parent)).toEqual([edit, toggle]);
  toggle.focus();
  tabs.activeTab = "Preview";
  expect(preview.focused).toBe(true);
  expect(toggle.focused).toBe(false);
  expect(toggle.visible).toBe(true);
  expect(nested.parent?.visible).toBe(false);
  expect(collectFocusOrder(parent)).toEqual([preview, back]);
  press(preview, "ArrowLeft");
  expect(tabs.activeTab).toBe("Edit");
  expect(toggle.checked).toBe(true);
  expect(onChange.mock.calls.flat()).toEqual(["Preview", "Edit"]);
  expect(() => (tabs.activeTab = "Missing")).toThrow(RangeError);
  expect(tabs.activeTab).toBe("Edit");
  tabs.dispose();
  tabs.dispose();
  expect(nested.parent).toBeNull();
  expect(back.disposed).toBe(false);
  expect(tabs.strip.disposed).toBe(true);
});

it("respects an initial tab and preserves focus outside the control", () => {
  const tabs = new Tabs({
    contents: { a: new Button(), b: new Button() },
    activeTab: "b",
  });
  const root = new Panel();
  const other = new Button();
  root.add(other, tabs);
  other.focus();
  expect(tabs.activeTab).toBe("b");
  tabs.strip.buttons[0].activate();
  expect(other.focused).toBe(true);
  tabs.strip.buttons[0].focus();
  tabs.activeTab = "b";
  expect(tabs.strip.buttons[1].focused).toBe(true);
});

it("reports only changes to the toggle value", () => {
  const onChange = vi.fn();
  const toggle = new Toggle({ onChange });
  toggle.focus();
  press(toggle, " ");
  toggle.checked = true;
  toggle.checked = false;
  toggle.disabled = true;
  toggle.activate();
  expect(onChange.mock.calls.flat()).toEqual([true, false]);
});

it("fades on the application clock and resumes automatic tooltips", () => {
  const target = new Button();
  const tip = new Tooltip({ target, text: "Help", fadeInSec: 1 });
  expect(tip.text).toBe("Help");
  tip.text = "Help";
  tip.text = "Close";
  expect(tip.label).toBe("Close");
  target.focus();
  tip.advance(0.25);
  expect(tip.visible).toBe(false);
  tip.advance(0.5);
  expect(tip.opacity).toBe(0.25);
  tip.advance(2);
  expect(tip.opacity).toBe(1);
  tip.show = false;
  expect(tip.show).toBe(false);
  expect(tip.opacity).toBe(0);
  target.blur();
  tip.show = true;
  expect(tip.visible).toBe(true);
  tip.show = undefined;
  expect(tip.visible).toBe(false);
  target.focus();
  tip.advance(3);
  expect(tip.visible).toBe(true);
  target.dispose();
  tip.advance(1);
  expect(tip.visible).toBe(false);
});

it("supports manual hints and rejects invalid times", () => {
  const tip = new Tooltip({ show: true });
  expect(tip.text).toBe("");
  expect(tip.opacity).toBe(1);
  tip.show = undefined;
  expect(tip.visible).toBe(false);
  expect(() => tip.advance(-1)).toThrow(RangeError);
  expect(() => new Tooltip({ fadeInSec: NaN })).toThrow(RangeError);
  tip.dispose();
  tip.show = true;
  expect(tip.visible).toBe(false);
});
