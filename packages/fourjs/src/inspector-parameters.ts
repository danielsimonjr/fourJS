/** Browser element operations used by a parameter panel. */
export interface ParameterElement {
  ownerDocument: { createElement(tag: string): ParameterElement };
  textContent: string | null;
  value?: string;
  checked?: boolean;
  hidden?: boolean;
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

/** A collapsible DOM inspector for reading and editing live application parameters. */
export class ParameterInspector {
  readonly #root: ParameterElement;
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
  #row(label: string, control: ParameterElement) {
    const row = this.#create("div"),
      wrapper = this.#create("label", label);
    wrapper.append(control);
    row.append(wrapper);
    this.#root.append(row);
    return row;
  }
  #watch(refresh: () => void) {
    refresh();
    this.#refresh.push(refresh);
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
    const row = this.#row(label, input);
    const slider = range && this.#create("input");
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
  /** Runs an application command and refreshes all displayed values. */
  addAction(label: string, action: () => void): this {
    const button = this.#create("button", label);
    button.setAttribute("type", "button");
    this.#root.append(button);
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
    this.#disposed = true;
    this.#root.remove();
  }
}
