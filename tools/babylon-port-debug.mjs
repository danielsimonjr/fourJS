import { ParameterInspector } from "fourJS/diagnostics";
export { createRig } from "./babylon-port.mjs";

/** Attach the speed inspector and return the teardown to call before disposing the scene. */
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
