import { expect, it, vi } from "vitest";
import { ScrollView } from "../src/controls.js";
import { Await, Banner, BoardMessage, MessageBoard } from "../src/feedback.js";
import { Label } from "../src/label.js";
import { Panel } from "../src/panel.js";

it("pins a banner without taking its space out of scroll layout", () => {
  const view = new ScrollView({ width: 100, height: 50, padding: 2 });
  const banner = new Banner({
    sticky: true,
    height: 12,
    margin: { top: 3 },
    content: "Tools",
  });
  const body = new Banner({ height: 100 });
  view.add(new Panel({ height: 20 }), banner, body);
  view.layout();
  expect(banner.role).toBe("banner");
  expect(banner.layoutTop).toBe(25);
  expect(view.scrollBy(30)).toBe(30);
  expect(banner.layoutTop).toBe(5);
  expect(banner.layoutLeft).toBe(2);
  expect(body.layoutTop).toBe(7);
  banner.sticky = false;
  view.layout();
  expect(banner.layoutTop).toBe(-5);
  expect(body.layoutTop).toBe(7);
  const tools = banner.children[0];
  expect(tools).toBeInstanceOf(Label);
  banner.dispose();
  expect(tools instanceof Label && tools.disposed).toBe(true);
});

it("preserves normal placement and caller-owned content", () => {
  const logo = new Panel();
  const banner = new Banner({ content: logo, sticky: true });
  banner.applyLayout(10, -15);
  expect(banner.layoutTop).toBe(-15);
  expect(logo.parent).toBe(banner);
  banner.dispose();
  expect(logo.disposed).toBe(false);
  expect(new Banner().sticky).toBe(false);
});

it("anchors a growing stack to either edge and respects offsets", () => {
  const root = new Panel({ width: 300, height: 200 });
  const top = new MessageBoard();
  const bottom = new MessageBoard({ placement: "bottom", offset: [0, -8] });
  root.add(top, bottom);
  top.show({ message: "Start", width: 100 });
  bottom.show({ message: "Step 1", width: 80, height: 32 });
  const last = bottom.show({ message: "Step 2", width: 80, height: 32 });
  root.layout();
  expect(top.layoutLeft).toBe(100);
  expect(top.layoutTop).toBe(0);
  expect(bottom.layoutLeft).toBe(110);
  expect(bottom.layoutTop).toBe(124);
  expect(last.layoutTop).toBe(36);
  expect(last.role).toBe("status");
  expect(last.content.label).toBe("Step 2");
});

it("carries leftover time into the fade and closes exactly once", () => {
  const board = new MessageBoard({ fadeOutSec: 1 });
  const onClose = vi.fn();
  const row = board.show({ message: "Saved", durationSec: 2, onClose });
  const onContentChange = vi.fn();
  row.skin = { onContentChange };
  board.advance(0);
  board.advance(1);
  expect(row.opacity).toBe(1);
  board.advance(1.25);
  expect(row.opacity).toBe(0.75);
  expect(onContentChange).toHaveBeenCalledWith(row);
  expect(row.closerButton?.activate()).toBe(false);
  row.dismiss();
  expect(onClose).not.toHaveBeenCalled();
  board.advance(0.75);
  expect(row.opacity).toBe(0);
  expect(row.closed).toBe(true);
  expect(row.parent).toBeNull();
  expect(row.content.disposed).toBe(true);
  expect(row.closerButton?.disposed).toBe(true);
  expect(board.children).toHaveLength(0);
  row.dismiss();
  row.advance(2);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("supports custom closers and persistent or buttonless rows", () => {
  const board = new MessageBoard({ fadeOutSec: 0 });
  const icon = new Panel();
  const body = new Panel();
  const first = board.show({ message: body, closer: icon });
  const second = board.show({ message: "Waiting", closer: null });
  board.advance(100);
  expect(first.closed).toBe(false);
  expect(first.closerButton?.label).toBe("Dismiss");
  expect(icon.parent).toBe(first.closerButton);
  expect(first.closerButton?.activate()).toBe(true);
  expect(first.closed).toBe(true);
  expect(icon.disposed).toBe(false);
  expect(body.disposed).toBe(false);
  expect(second.closerButton).toBeNull();
  expect(second.closed).toBe(false);
  second.dismiss();
  expect(second.closed).toBe(true);
});

it("starts the fade at expiry and can finish it in a single tick", () => {
  const row = new BoardMessage({ message: "Done", durationSec: 1 });
  row.advance(1);
  expect(row.opacity).toBe(1);
  expect(row.closed).toBe(false);
  row.advance(0.3);
  expect(row.closed).toBe(true);
  const board = new MessageBoard();
  const late = board.show({ message: "Sent", durationSec: 2 });
  board.advance(4);
  expect(late.closed).toBe(true);
});

it("ticks a snapshot when callbacks dismiss siblings or add rows", () => {
  const board = new MessageBoard({ fadeOutSec: 0 });
  const added = vi.fn();
  board.show({
    message: "First",
    durationSec: 1,
    onClose() {
      second.dismiss();
      board.show({ message: "New", durationSec: 1, onClose: added });
    },
  });
  const second = board.show({ message: "Next" });
  const third = board.show({ message: "Third", durationSec: 1 });
  board.add(new Panel());
  board.advance(3);
  expect(second.closed).toBe(true);
  expect(third.closed).toBe(true);
  expect(added).not.toHaveBeenCalled();
  board.advance(1);
  expect(added).toHaveBeenCalledOnce();
});

it("disposes outstanding rows silently and validates times", () => {
  const board = new MessageBoard();
  const onClose = vi.fn();
  const row = board.show({ message: "Open", onClose });
  const decoration = new Panel();
  board.add(decoration);
  decoration.dispose();
  board.remove(decoration);
  const extra = new Panel();
  board.add(extra);
  expect(() => board.advance(Infinity)).toThrow(RangeError);
  expect(() => row.advance(-1)).toThrow(RangeError);
  expect(() => new MessageBoard({ fadeOutSec: NaN })).toThrow(RangeError);
  expect(() => board.show({ message: "Bad", durationSec: -1 })).toThrow();
  board.dispose();
  expect(onClose).not.toHaveBeenCalled();
  expect(row.closed).toBe(true);
  expect(extra.disposed).toBe(false);
  expect(() => board.show({ message: "Bad" })).toThrow(/disposed/);
});

it("replaces the placeholder and publishes the resolved value", async () => {
  const body = new Panel();
  const view = new Await({
    value: Promise.resolve(42),
    loading: "Loading",
    render: () => body,
  });
  const placeholder = view.content;
  expect(placeholder?.label).toBe("Loading");
  expect(view.role).toBe("status");
  expect(view.status).toBe("pending");
  const onContentChange = vi.fn();
  view.skin = { onContentChange };
  await view.settled;
  expect(view.result).toEqual({ status: "fulfilled", value: 42 });
  expect(view.content).toBe(body);
  expect(placeholder?.disposed).toBe(true);
  expect(onContentChange).toHaveBeenCalledWith(view);
  expect(view.children).toHaveLength(1);
  view.dispose();
  expect(body.disposed).toBe(false);
  expect(view.content).toBeNull();
});

it("shows rejection and renderer errors, then allows a retry", async () => {
  const failure = new Error("Offline");
  const onError = vi.fn(() => "Retry");
  const view = new Await<number>({
    value: Promise.reject(failure),
    render(value) {
      if (value === 0) throw new Error("Invalid response");
      return String(value);
    },
    onError,
  });
  await view.settled;
  expect(view.result).toEqual({ status: "rejected", reason: failure });
  expect(onError).toHaveBeenCalledWith(failure);
  expect(view.content?.label).toBe("Retry");
  const next = view.setValue(Promise.resolve(0));
  expect(view.content).toBeNull();
  expect(view.status).toBe("pending");
  expect(view.settled).toBe(next);
  await next;
  expect(onError).toHaveBeenCalledTimes(2);
  expect(view.status).toBe("rejected");
  await view.setValue(Promise.resolve(5));
  expect(view.content?.label).toBe("5");
  expect(view.status).toBe("fulfilled");
});

it("can render no content while pending or rejected", async () => {
  const reason = new Error("failure");
  const view = new Await<string>({
    value: Promise.reject(reason),
    render: (value) => value,
  });
  expect(view.content).toBeNull();
  await view.settled;
  expect(view.content).toBeNull();
  expect(view.result).toEqual({ status: "rejected", reason });
});

it("ignores superseded resolutions and rejections", async () => {
  const render = vi.fn((value: string) => value);
  const onError = vi.fn(() => "Failed");
  const view = new Await({ value: Promise.resolve("old"), render, onError });
  const first = view.settled;
  const second = view.setValue(Promise.reject(new Error("old")));
  await view.setValue(Promise.resolve("new"));
  await Promise.all([first, second]);
  expect(render).toHaveBeenCalledOnce();
  expect(onError).not.toHaveBeenCalled();
  expect(view.content?.label).toBe("new");
});

it("does not apply a result after disposal inside the renderer", async () => {
  const view: Await<string> = new Await({
    value: Promise.resolve("old"),
    render(value) {
      view.dispose();
      return value;
    },
  });
  await view.settled;
  expect(view.content).toBeNull();
  expect(() => view.setValue(Promise.resolve("new"))).toThrow(/disposed/);
});

it("disposal ignores outstanding work and frees generated labels", async () => {
  const render = vi.fn(() => "finished");
  const view = new Await({
    value: Promise.resolve(1),
    loading: "Pending",
    render,
  });
  const placeholder = view.content;
  view.dispose();
  view.dispose();
  await view.settled;
  expect(placeholder?.disposed).toBe(true);
  expect(render).not.toHaveBeenCalled();
});
