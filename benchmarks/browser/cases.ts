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
export type Scenario = keyof typeof targets;
export interface Options {
  scenario: Scenario;
  backend: "webgl2" | "webgpu";
  count: number;
  smoke: boolean;
  warmup: number;
  frames: number;
}
