import { ShaderGraphError, ShaderStackTrace } from "@fourjs/materials";
import { ChainMap, InspectorBase } from "@fourjs/render";
import { Color } from "./basic.js";

export {
  ChainMap,
  InspectorBase,
  ShaderGraphError as NodeError,
  ShaderStackTrace as StackTrace,
};

/** Storage/texture binding access qualifiers matching r187 NodeAccess. */
export const NodeAccess = /* @__PURE__ */ Object.freeze({
  READ_ONLY: "readOnly",
  READ_WRITE: "readWrite",
  WRITE_ONLY: "writeOnly",
} as const);

/** Shader pipeline stage identifiers matching r187 NodeShaderStage. */
export const NodeShaderStage = /* @__PURE__ */ Object.freeze({
  VERTEX: "vertex",
  FRAGMENT: "fragment",
} as const);

/** Update cadence identifiers matching r187 NodeUpdateType. */
export const NodeUpdateType = /* @__PURE__ */ Object.freeze({
  NONE: "none",
  FRAME: "frame",
  RENDER: "render",
  OBJECT: "object",
  RENDER_ONCE: "renderOnce",
  FRAME_ONCE: "frameOnce",
} as const);

/** Shader value type names matching r187 NodeType. */
export const NodeType = /* @__PURE__ */ Object.freeze({
  FLOAT: "float",
  INT: "int",
  UINT: "uint",
  BOOL: "bool",
  VEC2: "vec2",
  VEC3: "vec3",
  VEC4: "vec4",
  IVEC2: "ivec2",
  IVEC3: "ivec3",
  IVEC4: "ivec4",
  UVEC2: "uvec2",
  UVEC3: "uvec3",
  UVEC4: "uvec4",
  BVEC2: "bvec2",
  BVEC3: "bvec3",
  BVEC4: "bvec4",
  MAT2: "mat2",
  MAT3: "mat3",
  MAT4: "mat4",
  COLOR: "color",
  STRING: "string",
  TEXTURE: "texture",
  CUBE_TEXTURE: "cubeTexture",
  TEXTURE_3D: "texture3D",
  SAMPLER: "sampler",
} as const);

/** Default ordered node build stages matching r187. */
export const defaultBuildStages = /* @__PURE__ */ Object.freeze([
  "setup",
  "analyze",
  "generate",
] as const);

/** Default ordered shader build stages matching r187. */
export const defaultShaderStages = /* @__PURE__ */ Object.freeze([
  "fragment",
  "vertex",
] as const);

/** Shader stage list matching r187. */
export const shaderStages = /* @__PURE__ */ Object.freeze([
  "fragment",
  "vertex",
] as const);

/** Standard 4-lane vector component names matching r187. */
export const vectorComponents = /* @__PURE__ */ Object.freeze([
  "x",
  "y",
  "z",
  "w",
] as const);

interface RendererStateHost {
  autoClear?: boolean;
  autoClearColor?: boolean;
  autoClearDepth?: boolean;
  autoClearStencil?: boolean;
  toneMapping?: number;
  toneMappingExposure?: number;
  outputColorSpace?: string;
  getClearColor?(target: Color): Color;
  setClearColor?(color: Color, alpha?: number): void;
  getClearAlpha?(): number;
  setClearAlpha?(alpha: number): void;
  getRenderTarget?(): unknown;
  setRenderTarget?(target: unknown): void;
}

interface SceneStateHost {
  background?: unknown;
  environment?: unknown;
  fog?: unknown;
  overrideMaterial?: unknown;
}

/** Snapshot of renderer state captured by RendererUtils. */
export interface SavedRendererState {
  clearColor: Color;
  clearAlpha: number;
  autoClear: boolean;
  autoClearColor: boolean;
  autoClearDepth: boolean;
  autoClearStencil: boolean;
  toneMapping: number | undefined;
  toneMappingExposure: number | undefined;
  outputColorSpace: string | undefined;
  renderTarget: unknown;
  background?: unknown;
  environment?: unknown;
  fog?: unknown;
  overrideMaterial?: unknown;
}

function resetRendererState(
  renderer: RendererStateHost,
  state?: Partial<SavedRendererState>,
): SavedRendererState {
  const clearColor = new Color();
  renderer.getClearColor?.(clearColor);
  const saved: SavedRendererState = {
    clearColor,
    clearAlpha: renderer.getClearAlpha?.() ?? 1,
    autoClear: renderer.autoClear ?? true,
    autoClearColor: renderer.autoClearColor ?? true,
    autoClearDepth: renderer.autoClearDepth ?? true,
    autoClearStencil: renderer.autoClearStencil ?? true,
    toneMapping: renderer.toneMapping,
    toneMappingExposure: renderer.toneMappingExposure,
    outputColorSpace: renderer.outputColorSpace,
    renderTarget: renderer.getRenderTarget?.() ?? null,
    ...state,
  };
  renderer.autoClear = true;
  renderer.autoClearColor = true;
  renderer.autoClearDepth = true;
  renderer.autoClearStencil = true;
  return saved;
}

function restoreRendererState(
  renderer: RendererStateHost,
  state: SavedRendererState,
): void {
  renderer.setClearColor?.(state.clearColor, state.clearAlpha);
  renderer.setClearAlpha?.(state.clearAlpha);
  renderer.autoClear = state.autoClear;
  renderer.autoClearColor = state.autoClearColor;
  renderer.autoClearDepth = state.autoClearDepth;
  renderer.autoClearStencil = state.autoClearStencil;
  if (state.toneMapping !== undefined) renderer.toneMapping = state.toneMapping;
  if (state.toneMappingExposure !== undefined)
    renderer.toneMappingExposure = state.toneMappingExposure;
  if (state.outputColorSpace !== undefined)
    renderer.outputColorSpace = state.outputColorSpace;
  renderer.setRenderTarget?.(state.renderTarget);
}

function resetSceneState(
  scene: SceneStateHost,
  state?: Partial<SavedRendererState>,
): SavedRendererState {
  const saved = (state ?? {}) as SavedRendererState;
  saved.background = scene.background;
  saved.environment = scene.environment;
  saved.fog = scene.fog;
  saved.overrideMaterial = scene.overrideMaterial;
  scene.background = null;
  scene.environment = null;
  scene.fog = null;
  scene.overrideMaterial = null;
  return saved;
}

function restoreSceneState(
  scene: SceneStateHost,
  state: SavedRendererState,
): void {
  scene.background = state.background;
  scene.environment = state.environment;
  scene.fog = state.fog;
  scene.overrideMaterial = state.overrideMaterial;
}

function resetRendererAndSceneState(
  renderer: RendererStateHost,
  scene: SceneStateHost,
  state?: Partial<SavedRendererState>,
): SavedRendererState {
  const saved = resetRendererState(renderer, state);
  return resetSceneState(scene, saved);
}

function restoreRendererAndSceneState(
  renderer: RendererStateHost,
  scene: SceneStateHost,
  state: SavedRendererState,
): void {
  restoreRendererState(renderer, state);
  restoreSceneState(scene, state);
}

/** Renderer and scene state save/restore helpers matching r187 RendererUtils. */
export const RendererUtils = /* @__PURE__ */ Object.freeze({
  resetRendererState,
  restoreRendererState,
  resetSceneState,
  restoreSceneState,
  resetRendererAndSceneState,
  restoreRendererAndSceneState,
});
