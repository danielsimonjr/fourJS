// Application lifecycle, diagnostics and the shared §81 plugin capability tokens.
// Keep these re-exports bound to their owners so token identity is stable.
export type {
  ApplicationEventMap,
  ApplicationOptions,
  PhysicsWorldContext,
  PhysicsWorldFactory,
  SurfaceObserver,
  SurfaceResize,
} from "../application.js";
export { Application, registerPhysicsWorld } from "../application.js";
export { FrameTimer } from "../frame-timer.js";
export { readLiveResourceCounts } from "../live-resource-counts.js";
export {
  ASSET_LOADERS,
  COMPONENT_SERIALIZERS,
  COMPUTE_WORKLOADS,
  EDITOR_TOOLS,
  RENDERER_REGISTRY,
  RENDER_GRAPH,
  SCENE_MIGRATIONS,
  SHADER_OPERATORS,
  SIMULATION_SYSTEMS,
  PATH_PLANNERS,
  SOLVER_REGISTRY,
  UI_CONTROLS,
  EditorToolRegistry,
  type EditorToolFactory,
} from "../plugins.js";
