import type { ParameterElement } from "./inspector-parameters.js";

type Balance = { red: number; green: number; blue: number };
interface Pointer {
  pointerId: number;
  button: number;
  clientX: number;
  clientY: number;
}
interface WheelElement extends ParameterElement {
  getBoundingClientRect(): {
    width: number;
    height: number;
    left: number;
    top: number;
  };
}
const limit = (value: number) => Math.max(-1, Math.min(1, value));

/** Mounts a hue ring and a two-dimensional RGB balance control. */
export function mountGradeWheel(
  host: ParameterElement,
  name: string,
  read: () => Readonly<Record<string, number>>,
  change: (balance: Balance) => void,
) {
  const disc = host.ownerDocument.createElement("div") as WheelElement;
  const center = host.ownerDocument.createElement("span");
  const handle = host.ownerDocument.createElement("span");
  disc.setAttribute("role", "group");
  disc.setAttribute("aria-label", name + " color wheel");
  disc.setAttribute(
    "style",
    "position:relative;width:110px;max-width:100%;aspect-ratio:1;box-sizing:border-box;border:2px solid transparent;border-radius:50%;background:conic-gradient(from 90deg,red,yellow,lime,cyan,blue,magenta,red) padding-box;touch-action:none;cursor:crosshair",
  );
  center.setAttribute(
    "style",
    "position:absolute;inset:12px;border-radius:50%;background:linear-gradient(to right,transparent calc(50% - .5px),#48515b 50%,transparent calc(50% + .5px)),linear-gradient(to bottom,transparent calc(50% - .5px),#48515b 50%,transparent calc(50% + .5px)),#171a20",
  );
  disc.append(center, handle);
  host.append(disc);
  // The center of the handle can travel to six pixels inside the hue ring.
  function refresh() {
    const { red, green, blue } = read();
    const x = limit(2 * (red - (green + blue) / 2));
    const y = limit(Math.sqrt(3) * (green - blue));
    // The positioning box begins inside the two-pixel border.
    const position = (axis: number) =>
      `calc(${50 + 50 * axis}% - ${18 * axis}px)`;
    handle.setAttribute(
      "style",
      `position:absolute;pointer-events:none;box-sizing:border-box;width:10px;height:10px;border:2px solid #00aaff;border-radius:50%;background:white;transform:translate(-50%,-50%);left:${position(x)};top:${position(y)}`,
    );
  }
  let pointer: number | undefined;
  function move(event: Pointer) {
    if (event.pointerId !== pointer) return;
    const bounds = disc.getBoundingClientRect();
    const radius = bounds.width / 2 - 14;
    if (radius <= 0) return;
    const dx = event.clientX - bounds.left - bounds.width / 2;
    const dy = event.clientY - bounds.top - bounds.height / 2;
    // Radial saturation stops increasing at the inner edge of the hue ring.
    const scale = 0.5 / Math.max(radius, Math.hypot(dx, dy));
    const red = dx * scale;
    const vertical = Math.sqrt(3) * dy * scale;
    change({ red, green: (vertical - red) / 2, blue: (-vertical - red) / 2 });
    refresh();
  }
  function down(event: Pointer) {
    if (event.button !== 0 || pointer !== undefined) return;
    pointer = event.pointerId;
    disc.setPointerCapture?.(pointer);
    move(event);
  }
  function end(event: Pointer) {
    if (pointer === event.pointerId) pointer = undefined;
  }
  const handlers: [string, (event: Pointer) => void][] = [
    ["pointerdown", down],
    ["pointermove", move],
    ["pointerup", end],
    ["pointercancel", end],
    ["lostpointercapture", end],
  ];
  for (const [name, fn] of handlers)
    disc.addEventListener(name, fn as () => void);
  refresh();
  return {
    refresh,
    dispose: () => {
      for (const [name, fn] of handlers)
        disc.removeEventListener(name, fn as () => void);
      disc.remove();
    },
  };
}
