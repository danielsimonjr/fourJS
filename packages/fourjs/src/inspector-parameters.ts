/** Browser element operations used by a parameter panel. */
export interface ParameterElement {
  ownerDocument: { createElement(tag: string): ParameterElement };
  textContent: string | null;
  value?: string;
  checked?: boolean;
  hidden?: boolean;
  setPointerCapture?(id: number): void;
  blur?(): void;
  setAttribute(name: string, value: string): void;
  append(...children: unknown[]): void;
  remove(): void;
  addEventListener(type: string, callback: () => void): void;
  removeEventListener(type: string, callback: () => void): void;
}

/** A bounded numeric parameter has a slider and an editable number field. */
export interface InspectorRange {
  min: number;
  max: number;
  step?: number;
}

/** A single parameter row or action, in registration order. */
export interface InspectorControl {
  /** Changes the label and accessible name without replacing the input. */
  rename(label: string): void;
  /** Controls the visibility of the entire row, including its auxiliary slider. */
  setVisible(visible: boolean): void;
}

/** A collapsible DOM inspector for reading and editing live application parameters. */
export class ParameterInspector {
  readonly #root: ParameterElement;
  readonly #controls: InspectorControl[] = [];
  readonly #refresh: (() => void)[] = [];
  readonly #detach: (() => void)[] = [];
  #disposed = false;

  constructor(host: ParameterElement, title: string) {
    this.#root = host.ownerDocument.createElement("details");
    this.#root.setAttribute("open", "");
    const summary = this.#create("summary", title);
    this.#root.append(summary);
    host.append(this.#root);
  }
  #create(tag: string, text?: string) {
    if (this.#disposed) throw new Error("Parameter inspector is disposed.");
    const el = this.#root.ownerDocument.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  #wire(el: ParameterElement, event: string, callback: () => void) {
    el.addEventListener(event, callback);
    this.#detach.push(() => el.removeEventListener(event, callback));
  }
  /** The individual controls, including actions, in their registration order. */
  get controls(): readonly InspectorControl[] {
    return this.#controls;
  }
  #register(
    row: ParameterElement,
    caption: ParameterElement,
    slider?: ParameterElement,
  ) {
    this.#controls.push({
      rename(label) {
        caption.textContent = label;
        slider?.setAttribute("aria-label", label + " slider");
      },
      setVisible(visible) {
        row.hidden = !visible;
      },
    });
  }
  #row(label: string, control: ParameterElement, slider?: ParameterElement) {
    const row = this.#create("div"),
      wrapper = this.#create("label"),
      caption = this.#create("span", label);
    wrapper.append(caption, control);
    row.append(wrapper);
    this.#root.append(row);
    this.#register(row, caption, slider);
    return row;
  }
  #watch(refresh: () => void) {
    refresh();
    this.#refresh.push(refresh);
  }
  #scrub(input: ParameterElement, commit: () => void, range?: InspectorRange) {
    if (!input.setPointerCapture) return;
    input.setAttribute("style", "touch-action: none");
    type Pointer = {
      pointerId: number;
      clientX: number;
      clientY: number;
      button: number;
    };
    let pointer: number | undefined;
    let x = 0,
      y = 0,
      initial = 0,
      dragging = false;
    const end = (event?: unknown) => {
      if ((event as Pointer).pointerId === pointer) pointer = undefined;
    };
    this.#wire(input, "pointerdown", (event?: unknown) => {
      const e = event as Pointer;
      if (e.button !== 0 || pointer !== undefined) return;
      pointer = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      initial = Number(input.value);
      dragging = false;
      input.setPointerCapture?.(pointer);
    });
    this.#wire(input, "pointermove", (event?: unknown) => {
      const e = event as Pointer;
      if (e.pointerId !== pointer) return;
      if (!dragging) {
        if (Math.abs(e.clientY - y) > 2) {
          dragging = true;
          y = e.clientY;
          input.blur?.();
        } else {
          if (Math.abs(e.clientX - x) > 2) pointer = undefined;
          return;
        }
      }
      const step = range ? (range.max - range.min) / 100 : 0.1;
      const value = initial + (y - e.clientY) * step;
      input.value = range ? String(value) : value.toFixed(1);
      commit();
    });
    this.#wire(input, "pointerup", end);
    this.#wire(input, "pointercancel", end);
    this.#wire(input, "lostpointercapture", end);
  }
  /** Adds a numeric input. A range synchronizes its value with a slider. */
  addNumber(
    label: string,
    read: () => number,
    write: (value: number) => void,
    range?: InspectorRange,
  ): this {
    if (
      range &&
      (!Number.isFinite(range.min) ||
        !Number.isFinite(range.max) ||
        range.max <= range.min ||
        !Number.isFinite(range.step ?? 1) ||
        (range.step ?? 1) <= 0)
    )
      throw new RangeError("Invalid numeric inspector range.");
    const input = this.#create("input");
    input.setAttribute("type", "number");
    input.setAttribute("step", "any");
    const slider = range && this.#create("input");
    const row = this.#row(label, input, slider);
    if (slider && range) {
      slider.setAttribute("type", "range");
      slider.setAttribute("aria-label", label + " slider");
      for (const el of [input, slider]) {
        el.setAttribute("min", String(range.min));
        el.setAttribute("max", String(range.max));
        el.setAttribute("step", String(range.step ?? 0.01));
      }
      row.append(slider);
    }
    const refresh = () => {
      const value = String(read());
      input.value = value;
      if (slider) slider.value = value;
    };
    const commit = (el: ParameterElement) => {
      const value = el.value?.trim();
      if (value && Number.isFinite(Number(value))) {
        const raw = Number(value);
        if (range && slider) {
          slider.value = String(Math.max(range.min, Math.min(range.max, raw)));
          write(Number(slider.value));
        } else write(raw);
      }
      refresh();
    };
    this.#wire(input, "change", () => commit(input));
    this.#scrub(input, () => commit(input), range);
    if (slider) this.#wire(slider, "input", () => commit(slider));
    this.#watch(refresh);
    return this;
  }
  /** Adds a checkbox bound to a live boolean. */
  addBoolean(
    label: string,
    read: () => boolean,
    write: (value: boolean) => void,
  ): this {
    const input = this.#create("input");
    input.setAttribute("type", "checkbox");
    this.#row(label, input);
    this.#wire(input, "change", () => {
      write(input.checked === true);
      this.refresh();
    });
    this.#watch(() => {
      input.checked = read();
    });
    return this;
  }
  /** Binds a select to application values without converting them to strings. */
  addChoice<T>(
    label: string,
    options: ReadonlyMap<string, T>,
    read: () => T,
    write: (value: T) => void,
  ): this {
    const select = this.#create("select"),
      values = [...options.values()];
    for (const [index, name] of [...options.keys()].entries()) {
      const option = this.#create("option", name);
      option.value = String(index);
      select.append(option);
    }
    this.#row(label, select);
    this.#wire(select, "change", () => {
      const index = values.findIndex((_, i) => String(i) === select.value);
      if (index >= 0) write(values[index]);
      this.refresh();
    });
    this.#watch(() => {
      select.value = String(values.indexOf(read()));
    });
    return this;
  }
  /** Adds a text field and writes each edit to the application. */
  addText(
    label: string,
    read: () => string,
    write: (value: string) => void,
  ): this {
    return this.#stringInput("text", label, read, write);
  }
  /** Adds an sRGB color picker. Values are six-digit HTML colors such as `#cc8833`. */
  addColor(
    label: string,
    read: () => string,
    write: (value: string) => void,
  ): this {
    return this.#stringInput("color", label, read, write);
  }
  #stringInput(
    type: "color" | "text",
    label: string,
    read: () => string,
    write: (value: string) => void,
  ): this {
    const input = this.#create("input");
    input.setAttribute("type", type);
    this.#row(label, input);
    this.#wire(input, "input", () => {
      write(input.value ?? "");
      this.refresh();
    });
    this.#watch(() => {
      const value = read();
      if (input.value !== value) input.value = value;
    });
    return this;
  }
  /** Mounts a custom editor in this group and releases its listeners when the group is disposed. */
  addCustom(mount: (host: ParameterElement) => () => void): this {
    const host = this.#create("div");
    this.#root.append(host);
    try {
      this.#detach.push(mount(host));
    } catch (error) {
      host.remove();
      throw error;
    }
    return this;
  }
  /** Runs an application command and refreshes all displayed values. */
  addAction(label: string, action: () => void): this {
    const button = this.#create("button", label);
    button.setAttribute("type", "button");
    this.#root.append(button);
    this.#register(button, button);
    this.#wire(button, "click", () => {
      action();
      this.refresh();
    });
    return this;
  }
  /** Reads external changes into the controls without writing application state. */
  refresh(): void {
    for (const refresh of this.#refresh) refresh();
  }
  /** Disconnects the handlers and removes the panel while preserving its host. */
  dispose(): void {
    for (const detach of this.#detach) detach();
    this.#detach.length = 0;
    this.#refresh.length = 0;
    this.#controls.length = 0;
    this.#disposed = true;
    this.#root.remove();
  }
}
