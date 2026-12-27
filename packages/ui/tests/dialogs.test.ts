import {
  SceneKeyEvent,
  ScenePointerEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  dispatchPointerEvent,
  type KeyModifiers,
} from "@fourjs/input";
import type { Node } from "@fourjs/scene";
import { expect, it, vi } from "vitest";

import { Button } from "../src/button.js";
import { ChoiceDialog, Modal, choose } from "../src/dialogs.js";
import { installKeyboardTraversal } from "../src/keyboard.js";
import { Panel } from "../src/panel.js";
import { collectPickables, focusedWidget } from "../src/widget.js";

function key(
  root: Node,
  key: string,
  modifiers: Partial<KeyModifiers> = {},
  repeat = false,
) {
  const target = focusedWidget(root) ?? root;
  const event = new SceneKeyEvent({
    type: "keydown",
    key,
    code: key,
    target,
    modifiers,
    repeat,
  });
  dispatchKeyEvent(event, buildPropagationPath(target));
  return event;
}

function pointer(type: "pointerenter" | "pointerdown" | "click", target: Node) {
  const event = new ScenePointerEvent({
    type,
    pointerId: 1,
    ndcX: 0,
    ndcY: 0,
    target,
  });
  dispatchPointerEvent(event, buildPropagationPath(target));
  return event;
}

it("centers content, traps Tab and restores focus and root input", () => {
  const root = new Panel();
  const stop = installKeyboardTraversal(root);
  const outside = new Button();
  const onClose = vi.fn();
  const modal = new Modal({
    width: 500,
    height: 300,
    content: { width: 300, height: 200 },
    backgroundColor: "navy",
    blurBackground: true,
    onClose,
  });
  const first = new Button();
  const last = new Button();
  root.add(outside, modal);
  modal.content.add(first, new Button({ disabled: true }), last);
  outside.focus();
  const baseline = root.listenerCountAll();
  expect(modal.closed).toBe(true);
  modal.open();
  modal.open();
  root.layout();
  expect(modal.role).toBe("dialog");
  expect(modal.backgroundColor).toBe("navy");
  expect(modal.blurBackground).toBe(true);
  expect(modal.content.layoutLeft).toBe(100);
  expect(modal.content.layoutTop).toBe(50);
  expect(modal.content.position.z).toBeGreaterThan(0);
  expect(modal.position.z).toBeGreaterThan(outside.position.z);
  expect(collectPickables(root)).not.toContain(modal.content.hitArea);
  expect(first.focused).toBe(true);
  expect(key(root, "Tab", { shift: true }).defaultPrevented).toBe(true);
  expect(last.focused).toBe(true);
  key(root, "Tab");
  expect(first.focused).toBe(true);
  expect(key(root, "Tab", { ctrl: true }).defaultPrevented).toBe(false);
  expect(key(root, "Escape", { alt: true }).defaultPrevented).toBe(false);
  expect(key(root, "a", { meta: true }).defaultPrevented).toBe(false);
  expect(pointer("click", outside).propagationStopped).toBe(true);
  expect(pointer("pointerdown", outside).propagationStopped).toBe(true);
  expect(pointer("pointerdown", last).propagationStopped).toBe(false);
  expect(last.focused).toBe(true);
  key(root, "Escape");
  expect(outside.focused).toBe(true);
  expect(modal.visible).toBe(false);
  expect(root.listenerCountAll()).toBe(baseline);
  modal.close();
  expect(onClose).toHaveBeenCalledTimes(1);
  modal.open();
  modal.dispose();
  expect(modal.content.disposed).toBe(true);
  expect(first.disposed).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(2);
  modal.open();
  expect(modal.closed).toBe(true);
  stop();
});

it("restores focus when nested dialogs close in either order", () => {
  const root = new Panel();
  const original = new Button();
  const first = new Modal();
  const second = new Modal({ closeOnEscape: false });
  root.add(original, first, second);
  original.focus();
  first.open();
  key(root, "Tab");
  expect(first.focused).toBe(true);
  second.open();
  expect(second.focused).toBe(true);
  key(root, "Escape");
  expect(second.closed).toBe(false);
  original.focus();
  expect(key(root, "a").propagationStopped).toBe(true);
  key(root, "Tab");
  expect(second.focused).toBe(true);
  first.close();
  expect(second.focused).toBe(true);
  second.close();
  expect(original.focused).toBe(true);
  first.open();
  second.open();
  second.close();
  expect(first.focused).toBe(true);
  first.close();
  expect(original.focused).toBe(true);
});

it("distinguishes a backdrop press from a press inside the modal", () => {
  const modal = new Modal({ disabled: true, clickBackgroundToClose: true });
  modal.open();
  expect(modal.closed).toBe(true);
  modal.disabled = false;
  modal.enabled = false;
  modal.open();
  expect(modal.closed).toBe(true);
  modal.enabled = true;
  modal.open();
  pointer("pointerdown", modal.content);
  expect(modal.closed).toBe(false);
  pointer("pointerdown", modal);
  expect(modal.closed).toBe(true);
  expect(focusedWidget(modal)).toBeNull();
  modal.open();
  new Panel().add(modal);
  expect(modal.closed).toBe(true);
});

const choices = { label: "City", options: ["Kyoto", "Roma", "Lima", "Oslo"] };

it("filters both host and keyboard edits without losing focus", async () => {
  const root = new Panel();
  const onChoose = vi.fn();
  const onClose = vi.fn();
  const pending = choose(root, {
    ...choices,
    onChoose,
    onClose,
    showTextFilter: true,
    visibleRows: 1,
    selectedColor: "teal",
  });
  const { dialog } = pending;
  const input = dialog.filter!;
  expect(dialog.prompt.text).toBe("City");
  expect(dialog.optionLabels[0].text).toBe("Kyoto");
  expect(dialog.selectedColor).toBe("teal");
  expect(dialog.optionsContainer.role).toBe("listbox");
  expect(dialog.buttons[0].checked).toBe(true);
  expect(input.focused).toBe(true);
  key(root, "M");
  expect(dialog.matches).toEqual(["Roma", "Lima"]);
  expect(dialog.buttons[0].checked).toBe(false);
  expect(dialog.selectedIndex).toBe(1);
  key(root, "ArrowUp");
  expect(dialog.selectedIndex).toBe(1);
  key(root, "ArrowDown");
  expect(dialog.buttons[2].visible).toBe(true);
  expect(dialog.buttons[1].enabled).toBe(false);
  key(root, "ArrowDown");
  expect(dialog.selectedIndex).toBe(2);
  expect(input.focused).toBe(true);
  input.select(0, 1);
  input.insert("z");
  expect(dialog.matches).toEqual([]);
  expect(dialog.selectedIndex).toBe(-1);
  expect(dialog.confirm()).toBe(false);
  key(root, "Enter");
  expect(dialog.closed).toBe(false);
  key(root, "Backspace");
  expect(dialog.selectedIndex).toBe(0);
  input.insert("osl");
  expect(dialog.matches).toEqual(["Oslo"]);
  input.insert("");
  key(root, "Enter", {}, true);
  expect(dialog.closed).toBe(false);
  key(root, "Enter");
  expect(dialog.closed).toBe(true);
  pending.cancel();
  expect(await pending).toBe("Oslo");
  expect(onChoose).toHaveBeenCalledWith("Oslo", 3);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(dialog.disposed).toBe(true);
  expect(input.disposed).toBe(true);
  expect(root.children).toHaveLength(0);
});

it("wraps arrows, highlights hover and confirms on click", async () => {
  const root = new Panel({ width: 640, height: 480 });
  const pending = choose(root, { ...choices, cyclicalNav: true });
  const dialog = pending.dialog;
  const last = dialog.buttons[3];
  const changed = vi.fn();
  last.skin = { onStateChange: changed };
  changed.mockClear();
  expect(dialog.filter).toBeNull();
  expect(dialog.measuredWidth).toBe(640);
  expect(dialog.measuredHeight).toBe(480);
  expect(dialog.select(1.2)).toBe(false);
  key(root, "ArrowUp");
  expect(last.focused).toBe(true);
  expect(last.checked).toBe(true);
  expect(changed).toHaveBeenCalled();
  key(root, "ArrowDown");
  expect(dialog.selectedIndex).toBe(0);
  pointer("pointerenter", dialog.buttons[2]);
  expect(dialog.selectedIndex).toBe(2);
  pointer("click", last);
  expect(await pending).toBe("Oslo");
  expect(last.disposed).toBe(true);
  expect(last.skin).toBeNull();
  expect(dialog.buttons[0].children[0]).toMatchObject({ disposed: true });
});

it("retains duplicate indexes and refuses reactivation", async () => {
  const onChoose = vi.fn();
  const dialog = new ChoiceDialog({
    label: "Duplicate",
    options: ["A", "B", "A"],
    onChoose,
  });
  expect(dialog.select(0)).toBe(false);
  expect(dialog.confirm()).toBe(false);
  dialog.open();
  dialog.disabled = true;
  expect(dialog.select(1)).toBe(false);
  expect(dialog.confirm()).toBe(false);
  dialog.disabled = false;
  dialog.buttons[2].activate();
  expect(await dialog.result).toBe("A");
  expect(onChoose).toHaveBeenCalledWith("A", 2);
  dialog.open();
  expect(dialog.closed).toBe(true);
  dialog.buttons[0].activate();
  expect(onChoose).toHaveBeenCalledTimes(1);
  dialog.dispose();
});

it("settles empty, disabled, cancelled and disposed choices", async () => {
  const root = new Panel();
  const empty = choose(root, { ...choices, options: [], cyclicalNav: true });
  key(root, "ArrowUp");
  key(root, "ArrowDown");
  key(root, "Enter");
  expect(empty.dialog.selectedIndex).toBe(-1);
  key(root, "Escape");
  expect(await empty).toBeNull();
  const disabled = choose(root, { ...choices, disabled: true });
  expect(await disabled).toBeNull();
  const pending = choose(root, choices);
  pending.cancel();
  pending.cancel();
  expect(await pending).toBeNull();
  const backdrop = choose(root, { ...choices, clickBackgroundToClose: true });
  pointer("pointerdown", backdrop.dialog);
  expect(await backdrop).toBeNull();
  const last = choose(root, choices);
  last.dialog.dispose();
  expect(await last).toBeNull();
  expect(root.children).toHaveLength(0);
  expect(root.listenerCountAll()).toBe(new Panel().listenerCountAll());
  expect(() => new ChoiceDialog({ ...choices, visibleRows: 0 })).toThrow(
    RangeError,
  );
});

it("offers paging to pointer users without dismissing through a control", async () => {
  const root = new Panel();
  const outside = new Button();
  const activate = vi.fn();
  outside.on("uiactivate", activate);
  root.add(outside);
  const pending = choose(root, {
    ...choices,
    visibleRows: 2,
    clickBackgroundToClose: true,
  });
  const { dialog } = pending;
  pointer("pointerdown", outside);
  pointer("click", outside);
  expect(activate).not.toHaveBeenCalled();
  expect(dialog.closed).toBe(false);
  expect(dialog.previousPage.visible).toBe(false);
  pointer("click", dialog.nextPage);
  expect(dialog.buttons[3].visible).toBe(true);
  expect(dialog.nextPage.visible).toBe(false);
  pointer("click", dialog.previousPage);
  expect(dialog.buttons[0].visible).toBe(true);
  pointer("click", dialog.nextPage);
  pointer("click", dialog.buttons[2]);
  expect(await pending).toBe("Lima");
});

it("cancels a pending choice if its containing layer is detached", async () => {
  const root = new Panel();
  const layer = new Panel();
  const before = new Button();
  root.add(before, layer);
  before.focus();
  const baseline = root.listenerCountAll();
  const pending = choose(layer, choices);
  root.remove(layer);
  expect(await pending).toBeNull();
  expect(root.listenerCountAll()).toBe(baseline);
  expect(before.focused).toBe(true);
});
