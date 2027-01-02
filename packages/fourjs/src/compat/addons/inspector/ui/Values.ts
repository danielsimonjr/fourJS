import {
  createInspectorElement,
  createValueSpan,
  type InspectorElementLike,
  type InspectorInput,
} from "./utils.js";

function inputControl(type: string): InspectorInput {
  const input = createInspectorElement("input");
  input.type = type;
  return input;
}

function setNumericLimits(
  input: InspectorInput,
  min: number,
  max: number,
  step: number,
): void {
  input.min = Number.isFinite(min) ? String(min) : "";
  input.max = Number.isFinite(max) ? String(max) : "";
  input.step = String(step);
}

/** Base editable inspector control value with change listeners and visibility helpers. */
export class Value<T = unknown> {
  readonly domElement: InspectorElementLike;
  protected value: T;
  private readonly listeners: Array<(value: T) => void> = [];

  constructor(
    initialValue: T,
    element = createValueSpan(""),
    private readonly write: (value: T) => void = (value) => {
      element.textContent = String(value);
    },
  ) {
    this.value = initialValue;
    this.domElement = element;
    this.write(initialValue);
  }

  protected bindEdit(
    element: InspectorElementLike,
    event: "input" | "change",
    read: () => T,
  ): void {
    element.addEventListener(event, () => {
      this.setValue(read());
      this.dispatchChange();
    });
  }

  /** Returns the current control value. */
  getValue(): T {
    return this.value;
  }

  /** Sets the current control value. */
  setValue(value: T): this {
    this.value = value;
    this.write(value);
    return this;
  }

  /** Registers a listener invoked on {@link Value.dispatchChange}. */
  onChange(callback: (value: T) => void): this {
    this.listeners.push(callback);
    return this;
  }

  /** Notifies all registered change listeners with the current value. */
  dispatchChange(): void {
    for (const listener of this.listeners) listener(this.value);
  }

  /** Shows the control element. */
  show(): this {
    this.domElement.hidden = false;
    return this;
  }

  /** Hides the control element. */
  hide(): this {
    this.domElement.hidden = true;
    return this;
  }

  /** Returns a debounced wrapper around `fn` (runs synchronously when `delay <= 0`). */
  debounce<Args extends unknown[]>(
    fn: (...args: Args) => void,
    delay = 0,
  ): (...args: Args) => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (...args: Args) => {
      if (delay <= 0) {
        fn(...args);
        return;
      }
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn(...args);
      }, delay);
    };
  }
}

/** Clickable action button value control. */
export class ValueButton extends Value<string> {
  private readonly action?: () => void;

  constructor(label = "", onClick?: () => void) {
    const button = createInspectorElement("button");
    button.type = "button";
    super(label, button);
    this.action = onClick;
    button.addEventListener("click", () => this.click());
  }

  /** Invokes the button action and dispatches a change notification. */
  click(): void {
    this.action?.();
    this.dispatchChange();
  }
}

/** Boolean checkbox value control. */
export class ValueCheckbox extends Value<boolean> {
  constructor(initialValue = false) {
    const input = inputControl("checkbox");
    super(Boolean(initialValue), input, (value) => {
      input.checked = value;
    });
    this.bindEdit(input, "change", () => input.checked);
  }

  /** Returns the boolean checked state. */
  override getValue(): boolean {
    return this.value;
  }

  /** Sets the boolean checked state. */
  override setValue(value: boolean): this {
    return super.setValue(Boolean(value));
  }
}

/** Hex/CSS color value control. */
export class ValueColor extends Value<string> {
  constructor(initialValue = "#ffffff") {
    const input = inputControl("color");
    super(initialValue, input, (value) => {
      input.value = value;
    });
    this.bindEdit(input, "input", () => input.value);
  }

  /** Returns the current color string. */
  override getValue(): string {
    return this.value;
  }

  /** Sets the current color string. */
  override setValue(value: string): this {
    return super.setValue(String(value));
  }
}

/** Numeric input control with min/max/step clamping and pointer-scrub support. */
export class ValueNumber extends Value<number> {
  min: number;
  max: number;
  stepSize: number;
  dragEnabled = false;

  constructor(
    initialValue = 0,
    min = -Infinity,
    max = Infinity,
    stepSize = 0.01,
  ) {
    const input = inputControl("number");
    setNumericLimits(input, min, max, stepSize);
    super(initialValue, input, (value) => {
      input.value = String(value);
    });
    this.min = min;
    this.max = max;
    this.stepSize = stepSize;
    this.bindEdit(input, "change", () =>
      Number.isFinite(input.valueAsNumber)
        ? input.valueAsNumber
        : this.getValue(),
    );
  }

  /** Marks pointer-drag numeric scrubbing active on the control. */
  addDragHandler(): this {
    this.dragEnabled = true;
    return this;
  }

  /** Returns the numeric value. */
  override getValue(): number {
    return this.value;
  }

  /** Clamps and assigns the numeric value. */
  override setValue(value: number): this {
    const clamped = Math.max(this.min, Math.min(this.max, Number(value)));
    return super.setValue(clamped);
  }
}

/** Discrete dropdown selection value control. */
export class ValueSelect extends Value<string> {
  readonly options: string[];

  constructor(options: readonly string[] = [], initialValue = "") {
    const select = createInspectorElement("select");
    for (const value of options) {
      const option = createInspectorElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    }
    super(initialValue || (options[0] ?? ""), select, (value) => {
      select.value = value;
    });
    this.options = [...options];
    this.bindEdit(select, "change", () => select.value);
  }

  /** Returns the selected option value. */
  override getValue(): string {
    return this.value;
  }

  /** Updates the selected option value. */
  override setValue(value: string): this {
    return super.setValue(String(value));
  }
}

/** Bounded numeric range slider value control. */
export class ValueSlider extends Value<number> {
  min: number;
  max: number;
  stepSize: number;

  constructor(initialValue = 0, min = 0, max = 1, stepSize = 0.01) {
    const input = inputControl("range");
    setNumericLimits(input, min, max, stepSize);
    const clamped = Math.max(min, Math.min(max, initialValue));
    input.value = String(clamped);
    super(Number(input.value), input, (value) => {
      input.value = String(value);
    });
    this.min = min;
    this.max = max;
    this.stepSize = stepSize;
    this.bindEdit(input, "input", () => input.valueAsNumber);
  }

  /** Increments or decrements the slider value by `steps * stepSize`. */
  step(steps = 1): this {
    return this.setValue(this.value + steps * this.stepSize);
  }

  /** Returns the current numeric slider value. */
  override getValue(): number {
    return this.value;
  }

  /** Clamps and assigns the numeric slider value. */
  override setValue(value: number): this {
    const clamped = Math.max(this.min, Math.min(this.max, Number(value)));
    return super.setValue(clamped);
  }
}

/** Freeform string text input value control. */
export class ValueString extends Value<string> {
  constructor(initialValue = "") {
    const input = inputControl("text");
    super(String(initialValue), input, (value) => {
      input.value = value;
    });
    this.bindEdit(input, "input", () => input.value);
  }

  /** Returns the string value. */
  override getValue(): string {
    return this.value;
  }

  /** Sets the string value. */
  override setValue(value: string): this {
    return super.setValue(String(value));
  }
}
