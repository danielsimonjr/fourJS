/**
 * §75's hidden DOM accessibility mirror (2026-09-06, A-13 remainder).
 *
 * ```ts
 * const mirror = installAccessibilityMirror(uiRoot, { document: window.document });
 * gravity.value = -9.81;          // slider setters push aria-valuenow
 * mute.disabled = true;           // checkbox setters push aria-disabled
 * mirror.dispose();               // removes the visually-hidden container
 * ```
 *
 * ## Why this is a function, not a widget method
 *
 * The same reason {@link installKeyboardTraversal} is a function: a mirror is a
 * property of a *tree* (or a forest of trees), it needs a host document this
 * package may not name, and it must stay **opt-in**. An application that never
 * imports this module never pays for it — `package.json` sets `sideEffects:
 * false`, so a bundler that tree-shakes unused `@fourjs/ui` exports drops this
 * file entirely. That is the payload-budget half of the DOM integration policy.
 *
 * ## DOM integration policy (decision, A-13 remainder)
 *
 * This package's tsconfig has no DOM lib, and the frozen dependency matrix
 * forbids naming host types. The document is therefore a duck-typed
 * {@link DocumentLike}: `createElement`, `body`, `getElementById`. Tests inject
 * a tiny fake; browsers pass `window.document`. Nothing here touches a canvas,
 * a renderer, or `@fourjs/four`'s `Application` — reduced motion is an option
 * the caller copies from `app.reducedMotion` when they have one.
 *
 * The container is the accessibility tree, so it is **not** `aria-hidden`.
 * It is clipped with visually-hidden CSS so a screen reader walks it and a
 * sighted user does not see a second set of controls over the canvas.
 *
 * The mirror creates an element for each focusable, labelled, or role-bearing
 * widget. Menu bars and breadcrumb bars also project their visible entries.
 * Authored {@link WidgetAccessibility} values win; when a control authored
 * none, the mirror infers the §73 role (`button`, `checkbox`, `switch`,
 * `radio`, `slider`, `progressbar`) from the class. It never writes that
 * inference back onto the widget — the accessibility record has one author
 * (see `checkable.ts`).
 *
 * ## Push updates
 *
 * Widget setters that already publish state (`disabled`, `checked`, a slider's
 * `value`, `label` / `role` / `accessibility`) notify installed mirrors through
 * `registerAccessibilitySync`. {@link AccessibilityMirror.sync} / `syncAll`
 * remain public for in-place mutations of the accessibility record, for
 * widgets added after install, and for a caller that would rather poll
 * {@link UIWidget.accessibilityVersion}.
 */

import type { Disposable, Unsubscribe } from "@fourjs/core";
import type { Node } from "@fourjs/scene";

import { Button } from "./button.js";
import { Checkbox, Toggle } from "./checkable.js";
import { BreadcrumbBar, MenuBar, StatusBar } from "./chrome-widgets.js";
import { AssetGrid, ToastHost } from "./studio-widgets.js";
import { ProgressIndicator } from "./progress.js";
import { RadioButton } from "./radio.js";
import { Slider } from "./slider.js";
import {
  registerAccessibilitySync,
  UIWidget,
  type WidgetAccessibility,
  type WidgetAccessibilityItem,
} from "./widget.js";

/**
 * A host document this package may not name — `window.document` in a browser,
 * a tiny fake in Node tests.
 *
 * Duck-typed on the three members the mirror actually calls. `matchMedia` and
 * `defaultView` are optional so a test document that has no notion of
 * preferences is still a {@link DocumentLike}.
 */
export interface DocumentLike {
  createElement(tagName: string): ElementLike;
  body: { appendChild(node: ElementLike): unknown } | null;
  getElementById(id: string): ElementLike | null;
  matchMedia?(query: string): MediaQueryLike;
  defaultView?: { matchMedia?(query: string): MediaQueryLike } | null;
}

type MediaChangeListener = (event: { readonly matches: boolean }) => void;

interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener?(type: "change", listener: MediaChangeListener): void;
  removeEventListener?(type: "change", listener: MediaChangeListener): void;
}

/**
 * Style bag the a11y mirror writes. Individual properties only — never
 * `cssText` (CSP `style-src` without `'unsafe-inline'`, §96).
 */
export interface ElementStyleLike {
  position?: string;
  width?: string;
  height?: string;
  padding?: string;
  margin?: string;
  overflow?: string;
  clip?: string;
  clipPath?: string;
  whiteSpace?: string;
  border?: string;
  fontSize?: string;
}

/**
 * The handful of element operations the mirror uses. A fake implements these
 * as ordinary methods and fields; a real `HTMLElement` already has them.
 */
export interface ElementLike {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild(node: ElementLike): unknown;
  removeChild?(node: ElementLike): unknown;
  remove?(): void;
  parentNode?: { removeChild(node: ElementLike): unknown } | null;
  id?: string;
  tabIndex?: number;
  disabled?: boolean;
  checked?: boolean;
  type?: string;
  textContent?: string | null;
  style?: ElementStyleLike;
}

/**
 * A widget tree, or several sibling trees, to project into the DOM.
 *
 * A forest is the case a split-screen or a detached overlay wants: two UI
 * roots, one mirror, one accessibility tree.
 */
export type AccessibilityMirrorRoot = Node | readonly Node[];

/** Options for {@link installAccessibilityMirror}. */
export interface AccessibilityMirrorOptions {
  /**
   * Host document. Omit it in a browser (`globalThis.document` is used); pass
   * a fake in Node. Required when neither is available.
   */
  document?: DocumentLike;
  /**
   * Force the high-contrast hook. When omitted, the mirror consults
   * `matchMedia("(prefers-contrast: more)")` on the document if that exists.
   * `true` or a matching query writes `data-high-contrast` on the container
   * so host CSS can restyle the (visually hidden) tree — and, more usefully,
   * so an application skin can read the same bit.
   */
  highContrast?: boolean;
  /**
   * Scale applied as `font-size` on the mirror container, not on the canvas.
   * `1` (the default) leaves the host's font size alone.
   */
  fontScale?: number;
  /**
   * When `true`, widgets that animate should skip. Nothing in this MVP
   * animates; {@link prefersReducedMotion} is the hook those widgets will
   * read. Copy `app.reducedMotion` in here when the caller has an Application.
   */
  reducedMotion?: boolean;
}

/**
 * The installed §75 mirror: a visually-hidden container, a sync API, and a
 * disposer.
 */
export interface AccessibilityMirror extends Disposable {
  /** The visually-hidden container — the root of the projected tree. */
  readonly root: ElementLike;
  /** The {@link AccessibilityMirrorOptions.reducedMotion} that was installed. */
  readonly reducedMotion: boolean;
  /** Whether the high-contrast hook is active on {@link AccessibilityMirror.root}. */
  readonly highContrast: boolean;
  /** The {@link AccessibilityMirrorOptions.fontScale} written onto the container. */
  readonly fontScale: number;
  /** The projected element for `widget`, or `undefined` when it is not mirrored. */
  elementFor(widget: UIWidget): ElementLike | undefined;
  /** Pushes `widget`'s current accessibility surface into the DOM. */
  sync(widget: UIWidget): void;
  /** Re-walks every root and syncs (and drops stale projections). */
  syncAll(): void;
  /** Removes the container from the document. Idempotent. */
  dispose(): void;
}

/**
 * Clip-and-collapse style that hides the container from sighted users without
 * taking it out of the accessibility tree. `aria-hidden` would do the latter,
 * which is the opposite of why this container exists. Written as individual
 * properties so CSP `style-src` without `'unsafe-inline'` stays satisfied.
 */
const VISUALLY_HIDDEN: Readonly<Omit<ElementStyleLike, "fontSize">> =
  Object.freeze({
    position: "absolute",
    width: "1px",
    height: "1px",
    padding: "0",
    margin: "-1px",
    overflow: "hidden",
    clip: "rect(0, 0, 0, 0)",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    border: "0",
  });

const CONTRAST_QUERY = "(prefers-contrast: more)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const ELEMENT_ID_PREFIX = "four-a11y-";

/** Installed mirrors that asked for reduced motion — see {@link prefersReducedMotion}. */
let reducedMotionInstalls = 0;

/** Subscribers notified whenever {@link prefersReducedMotion} changes state. */
const reducedMotionListeners = new Set<(reduced: boolean) => void>();

function notifyReducedMotion(reduced: boolean): void {
  for (const listener of reducedMotionListeners) {
    try {
      listener(reduced);
    } catch {
      // Keep preference updates independent of subscriber failures.
    }
  }
}

/**
 * Whether any installed mirror asked for reduced motion.
 *
 * The hook menu / tooltip (and any later animated control) will call. It is
 * `true` while at least one live mirror requests reduced motion explicitly
 * or matches `(prefers-reduced-motion: reduce)`.
 */
export function prefersReducedMotion(): boolean {
  return reducedMotionInstalls > 0;
}

/**
 * Subscribes to transitions of {@link prefersReducedMotion}.
 * Returns an unsubscriber; does not invoke `listener` immediately.
 */
export function onReducedMotionChange(
  listener: (reduced: boolean) => void,
): Unsubscribe {
  reducedMotionListeners.add(listener);
  return () => {
    reducedMotionListeners.delete(listener);
  };
}

/**
 * Returns `0` when {@link prefersReducedMotion} is active (or `seconds` is
 * non-positive / non-finite), otherwise returns `seconds` unchanged.
 * Intended for custom skins and controls implementing §75 reduced-motion
 * transitions without duplicating preference checks.
 */
export function effectiveTransitionDuration(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0 || prefersReducedMotion()) {
    return 0;
  }
  return seconds;
}

/**
 * Installs §75's hidden DOM accessibility mirror over `root` and returns it.
 *
 * Creates one visually-hidden container (appended to `document.body` when that
 * exists), projects every focusable / labelled / role-bearing widget under
 * `root`, and subscribes to widget setters so subsequent `disabled`,
 * `checked`, `value`, `label`, and `role` writes push into the projection.
 *
 * @throws Error when no {@link DocumentLike} was passed and
 * `globalThis.document` is missing — the Node-test case, which must inject.
 */
export function installAccessibilityMirror(
  root: AccessibilityMirrorRoot,
  options: AccessibilityMirrorOptions = {},
): AccessibilityMirror {
  return new DomAccessibilityMirror(root, options);
}

/** Prefix of every projected element id — `four-a11y-` plus the widget's node id. */
export function accessibilityElementId(widget: UIWidget): string {
  return ELEMENT_ID_PREFIX + widget.id;
}

class DomAccessibilityMirror implements AccessibilityMirror {
  readonly root: ElementLike;
  readonly highContrast: boolean;
  readonly fontScale: number;

  readonly #document: DocumentLike;
  readonly #roots: readonly Node[];
  readonly #elements = new Map<UIWidget, ElementLike>();
  readonly #items = new WeakMap<ElementLike, Map<string, ElementLike>>();
  #nextItemId = 0;
  readonly #unsubscribe: Unsubscribe;
  #disposed = false;
  #reducedMotion = false;
  readonly #unsubscribeMedia?: Unsubscribe;

  constructor(
    root: AccessibilityMirrorRoot,
    options: AccessibilityMirrorOptions,
  ) {
    this.#document = resolveDocument(options.document);
    this.#roots = Array.isArray(root) ? root : [root];
    this.fontScale = options.fontScale ?? 1;
    this.highContrast =
      options.highContrast ??
      resolveMediaQuery(this.#document, CONTRAST_QUERY)?.matches ??
      false;
    const reducedMotionQuery =
      options.reducedMotion === undefined
        ? resolveMediaQuery(this.#document, REDUCED_MOTION_QUERY)
        : undefined;

    const container = this.#document.createElement("div");
    container.id = "four-a11y-mirror";
    container.setAttribute("data-four-a11y", "mirror");
    const style = ensureStyle(container);
    applyVisuallyHiddenStyle(style, this.fontScale);
    if (this.highContrast) {
      container.setAttribute("data-high-contrast", "true");
    }
    this.#document.body?.appendChild(container);
    this.root = container;

    this.#unsubscribe = registerAccessibilitySync((widget) => {
      if (!this.#disposed) this.sync(widget);
    });
    this.syncAll();
    if (
      reducedMotionQuery?.addEventListener &&
      reducedMotionQuery.removeEventListener
    ) {
      const onChange: MediaChangeListener = ({ matches }) => {
        if (!this.#disposed) this.#updateReducedMotion(matches);
      };
      reducedMotionQuery.addEventListener("change", onChange);
      this.#unsubscribeMedia = () => {
        reducedMotionQuery.removeEventListener?.("change", onChange);
      };
    }
    this.#updateReducedMotion(
      options.reducedMotion ?? reducedMotionQuery?.matches ?? false,
    );
  }

  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  elementFor(widget: UIWidget): ElementLike | undefined {
    return this.#elements.get(widget);
  }

  sync(widget: UIWidget): void {
    if (this.#disposed) return;
    if (!isProjected(widget) || !isReachable(widget, this.#roots)) {
      this.#drop(widget);
      return;
    }
    let element = this.#elements.get(widget);
    const role = roleOf(widget);
    if (element === undefined) {
      element = this.#document.createElement(tagForRole(role));
      element.id = accessibilityElementId(widget);
      applyInputType(element, role);
      this.root.appendChild(element);
      this.#elements.set(widget, element);
    }
    writeProjection(element, widget, role);
    const active = this.#syncItems(element, widget.accessibilityItems);
    if (widget instanceof AssetGrid) {
      element.setAttribute(
        "aria-rowcount",
        String(Math.ceil(widget.filteredItems.length / widget.columns)),
      );
      element.setAttribute("aria-colcount", String(widget.columns));
      writeAttribute(
        element,
        "aria-multiselectable",
        widget.multiSelect || undefined,
      );
    }
    if (active !== undefined || this.#items.has(element)) {
      writeAttribute(element, "aria-activedescendant", active);
    }
    if (widget instanceof MenuBar) this.#syncMenuBar(element, widget);
    if (widget instanceof BreadcrumbBar) this.#syncBreadcrumbs(element, widget);
  }

  readonly #children = new WeakMap<ElementLike, ElementLike[]>();

  #child(parent: ElementLike, index: number, tag: string): ElementLike {
    let children = this.#children.get(parent);
    if (children === undefined) {
      children = [];
      this.#children.set(parent, children);
    }
    let child = children[index];
    if (child === undefined) {
      child = this.#document.createElement(tag);
      children.push(child);
      parent.appendChild(child);
    }
    return child;
  }

  #trimChildren(parent: ElementLike, count: number): void {
    const children = this.#children.get(parent);
    if (children === undefined) return;
    for (const child of children.splice(count)) detach(child);
  }

  #syncMenuBar(bar: ElementLike, widget: MenuBar): void {
    const menus = widget.menus;
    const prefix = accessibilityElementId(widget);
    let activeId: string | undefined;
    for (const [index, menu] of menus.entries()) {
      const group = this.#child(bar, index, "div");
      group.setAttribute("role", "none");
      const trigger = this.#child(group, 0, "span");
      const triggerId = `${prefix}-menu-${index}`;
      const open = menu.id === widget.openMenuId;
      trigger.setAttribute("id", triggerId);
      trigger.setAttribute("role", "menuitem");
      trigger.setAttribute("aria-haspopup", "menu");
      trigger.setAttribute("aria-expanded", String(open));
      writeOptionalAttribute(
        trigger,
        "aria-disabled",
        menu.disabled ? "true" : undefined,
      );
      if (trigger.textContent !== menu.label) trigger.textContent = menu.label;
      if (index === widget.focusedMenuIndex) activeId = triggerId;
      if (!open) {
        this.#trimChildren(group, 1);
        continue;
      }
      const popup = this.#child(group, 1, "div");
      popup.setAttribute("role", "menu");
      popup.setAttribute("aria-labelledby", triggerId);
      for (const [itemIndex, item] of menu.items.entries()) {
        const command = this.#child(popup, itemIndex, "span");
        const commandId = `${triggerId}-item-${itemIndex}`;
        command.setAttribute("id", commandId);
        command.setAttribute("role", item.separator ? "separator" : "menuitem");
        writeOptionalAttribute(
          command,
          "aria-disabled",
          !item.separator && item.disabled ? "true" : undefined,
        );
        const label = item.separator ? "" : item.label;
        if (command.textContent !== label) command.textContent = label;
        if (itemIndex === widget.activeItemIndex) activeId = commandId;
      }
      this.#trimChildren(popup, menu.items.length);
    }
    this.#trimChildren(bar, menus.length);
    writeOptionalAttribute(
      bar,
      "aria-activedescendant",
      roleOf(widget) === "menubar" && !widget.disabled ? activeId : undefined,
    );
  }

  #syncBreadcrumbs(nav: ElementLike, widget: BreadcrumbBar): void {
    const prefix = accessibilityElementId(widget);
    const group = this.#child(nav, 0, "div");
    group.setAttribute("role", "group");
    group.setAttribute("tabindex", String(tabIndexOf(widget)));
    nav.setAttribute("tabindex", "-1");
    const list = this.#child(group, 0, "ol");
    const entries = widget.visibleSegments();
    let activeId: string | undefined;
    for (const [index, entry] of entries.entries()) {
      const row = this.#child(list, index, "li");
      const label = this.#child(row, 0, "span");
      const id = `${prefix}-breadcrumb-${index}`;
      label.setAttribute("id", id);
      const text = entry.kind === "segment" ? entry.segment.label : "…";
      if (label.textContent !== text) label.textContent = text;
      writeOptionalAttribute(
        label,
        "role",
        entry.kind === "ellipsis" ? "img" : undefined,
      );
      writeOptionalAttribute(
        label,
        "aria-label",
        entry.kind === "ellipsis"
          ? `${entry.hiddenCount} hidden segments`
          : undefined,
      );
      writeOptionalAttribute(
        label,
        "aria-current",
        index === entries.length - 1 ? "page" : undefined,
      );
      if (entry.kind === "segment" && entry.index === widget.activeIndex) {
        activeId = id;
      }
    }
    this.#trimChildren(list, entries.length);
    writeOptionalAttribute(
      group,
      "aria-activedescendant",
      widget.disabled ? undefined : activeId,
    );
  }

  syncAll(): void {
    if (this.#disposed) return;
    const live = new Set<UIWidget>();
    const collected: UIWidget[] = [];
    for (let i = 0; i < this.#roots.length; i += 1) {
      collectProjected(this.#roots[i], collected);
    }
    for (let i = 0; i < collected.length; i += 1) {
      const widget = collected[i];
      live.add(widget);
      this.sync(widget);
    }
    for (const widget of this.#elements.keys()) {
      if (!live.has(widget)) this.#drop(widget);
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#unsubscribe();
    this.#unsubscribeMedia?.();
    this.#elements.clear();
    detach(this.root);
    this.#updateReducedMotion(false);
  }

  #updateReducedMotion(reduced: boolean): void {
    if (reduced === this.#reducedMotion) return;
    this.#reducedMotion = reduced;
    writeAttribute(this.root, "data-reduced-motion", reduced || undefined);
    const previous = prefersReducedMotion();
    reducedMotionInstalls += reduced ? 1 : -1;
    const current = prefersReducedMotion();
    if (current !== previous) notifyReducedMotion(current);
  }

  /** Projects items under the parent and returns the active descendant ID. */
  #syncItems(
    parent: ElementLike,
    items: readonly WidgetAccessibilityItem[],
  ): string | undefined {
    const previous = this.#items.get(parent);
    if (items.length === 0 && previous === undefined) return undefined;
    const order = previous ? [...previous.keys()] : [];
    const next = new Map<string, ElementLike>();
    let active: string | undefined;
    for (const item of items) {
      let element = previous?.get(item.key);
      if (element === undefined) {
        element = this.#document.createElement("div");
        element.id = parent.id + "-" + String(this.#nextItemId++);
      }
      writeItem(element, item);
      const childActive = this.#syncItems(element, item.children ?? []);
      if (item.active ?? item.selected) active = element.id;
      if (childActive !== undefined) active = childActive;
      next.set(item.key, element);
    }
    for (const [key, element] of previous ?? []) {
      if (!next.has(key)) detach(element);
    }
    // Appending an element that is already a child moves it to the end.
    if (
      order.length !== next.size ||
      items.some((it, i) => it.key !== order[i])
    ) {
      for (const element of next.values()) parent.appendChild(element);
    }
    this.#items.set(parent, next);
    return active;
  }

  #drop(widget: UIWidget): void {
    const element = this.#elements.get(widget);
    if (element === undefined) return;
    this.#elements.delete(widget);
    detach(element);
  }
}

function resolveDocument(explicit: DocumentLike | undefined): DocumentLike {
  if (explicit !== undefined) return explicit;
  const fallback = (globalThis as { document?: DocumentLike }).document;
  if (
    fallback !== undefined &&
    typeof fallback.createElement === "function" &&
    typeof fallback.getElementById === "function"
  ) {
    return fallback;
  }
  throw new Error(
    "installAccessibilityMirror: no DocumentLike available — pass " +
      "options.document in tests, or call from a browser that has document.",
  );
}

function resolveMediaQuery(
  document: DocumentLike,
  query: string,
): MediaQueryLike | undefined {
  return (
    document.defaultView?.matchMedia?.(query) ?? document.matchMedia?.(query)
  );
}

function ensureStyle(element: ElementLike): ElementStyleLike {
  if (element.style === undefined) {
    element.style = {};
  }
  return element.style;
}

function applyVisuallyHiddenStyle(
  style: ElementStyleLike,
  fontScale: number,
): void {
  style.position = VISUALLY_HIDDEN.position;
  style.width = VISUALLY_HIDDEN.width;
  style.height = VISUALLY_HIDDEN.height;
  style.padding = VISUALLY_HIDDEN.padding;
  style.margin = VISUALLY_HIDDEN.margin;
  style.overflow = VISUALLY_HIDDEN.overflow;
  style.clip = VISUALLY_HIDDEN.clip;
  style.clipPath = VISUALLY_HIDDEN.clipPath;
  style.whiteSpace = VISUALLY_HIDDEN.whiteSpace;
  style.border = VISUALLY_HIDDEN.border;
  style.fontSize = `${String(fontScale)}em`;
}

function detach(element: ElementLike): void {
  if (typeof element.remove === "function") {
    element.remove();
    return;
  }
  const parent = element.parentNode;
  if (
    parent !== null &&
    parent !== undefined &&
    typeof parent.removeChild === "function"
  ) {
    parent.removeChild(element);
  }
}

function writeOptionalAttribute(
  element: ElementLike,
  name: string,
  value: string | undefined,
): void {
  if (value === undefined) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

function collectProjected(node: Node, out: UIWidget[]): void {
  if (!node.visible || !node.enabled) return;
  if (node instanceof UIWidget && isProjected(node)) {
    out.push(node);
  }
  const children = node.children;
  for (let i = 0; i < children.length; i += 1) {
    collectProjected(children[i], out);
  }
}

/**
 * Whether `widget` belongs in the projection: focusable, labelled, or carrying
 * (or inferring) a role. Disabled widgets stay — they are the ones
 * `aria-disabled` exists to announce — and disposed ones leave.
 */
function isProjected(widget: UIWidget): boolean {
  if (widget.disposed) return false;
  return (
    widget.focusable ||
    authoredLabel(widget) !== undefined ||
    roleOf(widget) !== undefined
  );
}

/** Whether `widget` still sits under one of the installed roots. */
function isReachable(widget: UIWidget, roots: readonly Node[]): boolean {
  for (let i = 0; i < roots.length; i += 1) {
    if (isUnderRoot(widget, roots[i])) return true;
  }
  return false;
}

/**
 * Walks from `node` to the tree top. Hidden or `enabled = false` ancestors
 * prune the same way `collectFocusOrder` does; `disabled` is not a prune —
 * it is a state the mirror announces.
 */
function isUnderRoot(node: Node, root: Node): boolean {
  let current: Node | null = node;
  while (current !== null) {
    if (!current.visible || !current.enabled) return false;
    if (current === root) return true;
    current = current.parent;
  }
  return false;
}

function authoredLabel(widget: UIWidget): string | undefined {
  const label = widget.label;
  return label === undefined || label === "" ? undefined : label;
}

function authoredDescription(widget: UIWidget): string | undefined {
  const description = widget.accessibility?.description;
  return description === undefined || description === ""
    ? undefined
    : description;
}

function roleOf(widget: UIWidget): string | undefined {
  const authored = widget.role;
  if (authored !== undefined && authored !== "") return authored;
  if (widget instanceof Slider) return "slider";
  if (widget instanceof ProgressIndicator) return "progressbar";
  if (widget instanceof RadioButton) return "radio";
  if (widget instanceof Checkbox) return "checkbox";
  if (widget instanceof Toggle) return "switch";
  if (widget instanceof Button) return "button";
  return undefined;
}

function tagForRole(role: string | undefined): string {
  switch (role) {
    case "button":
      return "button";
    case "checkbox":
    case "radio":
    case "slider":
    case "switch":
      return "input";
    case "progressbar":
      return "progress";
    default:
      return "div";
  }
}

function applyInputType(element: ElementLike, role: string | undefined): void {
  if (role === "checkbox" || role === "switch") {
    element.type = "checkbox";
  } else if (role === "radio") {
    element.type = "radio";
  } else if (role === "slider") {
    element.type = "range";
  }
}

function writeProjection(
  element: ElementLike,
  widget: UIWidget,
  role: string | undefined,
): void {
  if (role !== undefined) {
    element.setAttribute("role", role);
  } else {
    element.removeAttribute("role");
  }

  const label = authoredLabel(widget);
  if (label !== undefined) {
    element.setAttribute("aria-label", label);
  } else {
    element.removeAttribute("aria-label");
  }

  const description = authoredDescription(widget);
  if (description !== undefined) {
    element.setAttribute("aria-description", description);
  } else {
    element.removeAttribute("aria-description");
  }

  if (widget instanceof StatusBar) {
    const text = widget.items
      .filter((item) => item.visible)
      .map((item) => item.text)
      .join(". ");
    if (element.textContent !== text) element.textContent = text;
  } else if (widget instanceof ToastHost) {
    const text = widget.toasts.map((toast) => toast.message).join(". ");
    if (element.textContent !== text) element.textContent = text;
  }

  if (widget.disabled) {
    element.setAttribute("aria-disabled", "true");
    element.disabled = true;
  } else {
    element.removeAttribute("aria-disabled");
    element.disabled = false;
  }

  const expanded = widget.accessibility?.expanded;
  if (expanded === undefined) element.removeAttribute("aria-expanded");
  else element.setAttribute("aria-expanded", String(expanded));

  const checked = widget.checked;
  const selectable = role === "tab" || role === "option";
  if (!selectable || checked === null) element.removeAttribute("aria-selected");
  if (checked !== null && selectable) {
    element.removeAttribute("aria-checked");
    element.setAttribute("aria-selected", String(checked));
  } else if (checked !== null) {
    element.setAttribute("aria-checked", checked ? "true" : "false");
    element.checked = checked;
  } else {
    element.removeAttribute("aria-checked");
  }

  const tabIndex = tabIndexOf(widget);
  element.tabIndex = tabIndex;
  element.setAttribute("tabindex", String(tabIndex));

  writeValue(element, widget);
}

function tabIndexOf(widget: UIWidget): number {
  const authored = widget.accessibility?.tabIndex;
  if (authored !== undefined) return authored;
  if (widget.focusable && !widget.disabled) return 0;
  return -1;
}

function writeValue(element: ElementLike, widget: UIWidget): void {
  if (widget instanceof Slider) {
    element.setAttribute("aria-valuemin", String(widget.min));
    element.setAttribute("aria-valuemax", String(widget.max));
    element.setAttribute("aria-valuenow", String(widget.value));
    return;
  }
  if (widget instanceof ProgressIndicator) {
    element.setAttribute("aria-valuemin", String(widget.min));
    element.setAttribute("aria-valuemax", String(widget.max));
    if (widget.indeterminate) {
      element.removeAttribute("aria-valuenow");
    } else {
      element.setAttribute("aria-valuenow", String(widget.value));
    }
    return;
  }
  const value = widget.accessibilityValue;
  writeAttribute(element, "aria-valuemin", value?.min);
  writeAttribute(element, "aria-valuemax", value?.max);
  writeAttribute(element, "aria-valuenow", value?.now);
  writeAttribute(element, "aria-valuetext", value?.text);
  writeAttribute(element, "aria-orientation", value?.orientation);
}

/** Writes an attribute, or removes it when `value` is `undefined`. */
function writeAttribute(
  element: ElementLike,
  name: string,
  value: string | number | boolean | undefined,
): void {
  if (value === undefined) element.removeAttribute(name);
  else element.setAttribute(name, String(value));
}

function writeItem(element: ElementLike, item: WidgetAccessibilityItem): void {
  element.setAttribute("role", item.role);
  element.setAttribute("aria-label", item.label);
  writeAttribute(element, "aria-level", item.level);
  writeAttribute(element, "aria-expanded", item.expanded);
  writeAttribute(element, "aria-selected", item.selected);
  writeAttribute(element, "aria-checked", item.checked);
  writeAttribute(element, "aria-pressed", item.pressed);
  writeAttribute(element, "aria-haspopup", item.hasPopup);
  writeAttribute(element, "aria-disabled", item.disabled || undefined);
  writeAttribute(element, "aria-rowindex", item.rowIndex);
  writeAttribute(element, "aria-colindex", item.columnIndex);
}

/** Re-export so a reader of this module does not have to bounce to widget.ts. */
export type { WidgetAccessibility };
