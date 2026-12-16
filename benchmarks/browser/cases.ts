/** Target population for each browser workload, or the texture side in pixels. */
export const targets = {
  sprites: 100000,
  shapes: 50000,
  meshes: 100000,
  ui: 5000,
  glyphs: 20000,
  cpuParticles: 25000,
  gpuParticles: 100000,
  bodies: 5000,
  idle: 10000,
  sparse: 10000,
  mixed: 500,
  pick: 1,
  texture: 1024,
};
/** Selectable scenario name shared by the driver and the benchmark page. */
export type Scenario = keyof typeof targets;
/** One isolated browser trial, including discarded warmup and measured frames. */
export interface Options {
  scenario: Scenario;
  backend: "webgl2" | "webgpu";
  count: number;
  solver: "rapier" | "box2d";
  prepared?: boolean;
  smoke: boolean;
  warmup: number;
  frames: number;
}
