export const PACKAGE_NAME = "@fourjs/render-svg";

export { isSvgSupported, registerSvgRenderer } from "./register.js";
export type { SvgLineStyle, SvgWireframeStyle } from "./svg-renderer.js";
export { SVG_NAMESPACE, SvgRenderer, isSvgSurface } from "./svg-renderer.js";

export type {
  SvgSceneElementFactory,
  SvgSceneElementOptions,
} from "./scene-elements.js";

export type {
  SvgElement,
  SvgElementFactory,
  SvgSurface,
} from "./svg-surface.js";

export { projectScene } from "./scene-projector.js";
export type {
  ProjectedPrimitive,
  SceneProjection,
  SceneProjectionOptions,
} from "./scene-projector.js";
