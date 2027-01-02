interface PointerEdit {
  pointerId: number;
  button: number;
  clientX: number;
  clientY: number;
}

/** Canvas members that the grade editors use. Each member is optional, so a headless element also works. */
export interface GradeCanvasInput {
  addEventListener?(type: string, callback: (event: Event) => void): void;
  removeEventListener?(type: string, callback: (event: Event) => void): void;
  getBoundingClientRect?(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  focus?(): void;
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
  setAttribute?(name: string, value: string): void;
  style?: { touchAction: string };
}

/** Keyboard event members that the grade editors read. */
export interface GradeCanvasKey {
  key: string;
  shiftKey?: boolean;
  preventDefault(): void;
}

/** Connects pointer drags and keyboard edits in normalized canvas coordinates. */
export function bindGradeCanvasInput(
  canvas: GradeCanvasInput,
  label: string,
  move: (x: number, y: number, start: boolean) => void,
  key: (event: GradeCanvasKey) => void,
): () => void {
  let pointer: number | undefined;
  const position = (event: PointerEdit, start: boolean) => {
    const rect = canvas.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    move(
      (event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height,
      start,
    );
  };
  const end = (event: Event) => {
    if ((event as unknown as PointerEdit).pointerId === pointer)
      pointer = undefined;
  };
  const handlers: Record<string, (event: Event) => void> = {
    pointerdown(event) {
      const edit = event as unknown as PointerEdit;
      if (edit.button !== 0 || pointer !== undefined) return;
      pointer = edit.pointerId;
      canvas.focus?.();
      canvas.setPointerCapture?.(pointer);
      position(edit, true);
    },
    pointermove(event) {
      const edit = event as unknown as PointerEdit;
      if (edit.pointerId === pointer) position(edit, false);
    },
    pointerup: end,
    pointercancel: end,
    lostpointercapture: end,
    keydown: (event) => key(event as unknown as GradeCanvasKey),
  };
  canvas.setAttribute?.("tabindex", "0");
  canvas.setAttribute?.("aria-label", label);
  if (canvas.style) canvas.style.touchAction = "none";
  for (const [type, listener] of Object.entries(handlers))
    canvas.addEventListener?.(type, listener);
  return () => {
    for (const [type, listener] of Object.entries(handlers))
      canvas.removeEventListener?.(type, listener);
    if (pointer !== undefined) canvas.releasePointerCapture?.(pointer);
    pointer = undefined;
  };
}
