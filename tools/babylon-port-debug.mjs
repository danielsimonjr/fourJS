import { ParameterInspector } from "fourJS/diagnostics";
export { createRig } from "./babylon-port.mjs";

// The application owns the overlay. Hide it before disposing the scene.
export function showInspector({ app, controls }, host) {
  const panel = new ParameterInspector(host, "Rig controls");
  panel.addNumber(
    "Speed",
    () => controls.speed,
    (value) => {
      controls.speed = value;
    },
    { min: 0, max: 2, step: 0.25 },
  );
  const off = app.on("render", () => panel.refresh());
  return () => {
    off();
    panel.dispose();
  };
}
