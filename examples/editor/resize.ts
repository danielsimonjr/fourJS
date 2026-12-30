import { byId, ui } from "./controls.ts";
import { preference, remember } from "./preferences.ts";

/** Pointer and keyboard resize for the inspector. Mobile uses the stacked layout. */
export function resizer() {
  const splitter = ui("div", "splitter");
  const inspector = document.querySelector("aside")!;
  inspector.prepend(splitter);
  splitter.role = "separator";
  splitter.ariaLabel = "Inspector width";
  splitter.ariaOrientation = "vertical";
  splitter.tabIndex = 0;
  splitter.setAttribute("aria-controls", byId("panels").id);
  let width = Number(preference("width", "0"));
  const clamp = (value: number) =>
    Math.round(
      Math.min(Math.max(300, value), Math.min(640, innerWidth * 0.55)),
    );
  function resize(next = width) {
    const root = document.documentElement;
    if (next && Number.isFinite(next))
      root.style.setProperty("--panel", clamp(next) + "px");
    else root.style.removeProperty("--panel");
    splitter.setAttribute("aria-valuemin", "300");
    splitter.setAttribute("aria-valuemax", String(clamp(640)));
    splitter.setAttribute("aria-valuenow", String(inspector.offsetWidth));
  }
  function save(next: number) {
    width = next ? clamp(next) : 0;
    remember("width", String(width));
    resize();
  }
  splitter.onpointerdown = (event) => {
    if (event.button !== 0) return;
    splitter.setPointerCapture(event.pointerId);
    splitter.classList.add("dragging");
  };
  splitter.onpointermove = (event) => {
    if (splitter.hasPointerCapture(event.pointerId))
      resize(innerWidth - event.clientX);
  };
  splitter.onpointerup = (event) => {
    if (splitter.hasPointerCapture(event.pointerId))
      save(innerWidth - event.clientX);
  };
  splitter.onlostpointercapture = () => {
    splitter.classList.remove("dragging");
    resize();
  };
  splitter.ondblclick = () => save(0);
  splitter.onkeydown = (event) => {
    const step = event.shiftKey ? 50 : 10;
    if (event.key === "ArrowLeft") save(inspector.offsetWidth + step);
    else if (event.key === "ArrowRight") save(inspector.offsetWidth - step);
    else if (event.key === "Home") save(300);
    else if (event.key === "End") save(640);
    else if (event.key === "Enter") save(0);
    else return;
    event.preventDefault();
  };
  window.addEventListener("resize", () => resize());
  resize();
}
