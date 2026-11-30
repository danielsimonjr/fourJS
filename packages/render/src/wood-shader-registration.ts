/** Fixed native shader fragments installed before the first Standard material program compiles. */
export interface WoodShaderRegistration {
  glsl: string;
  wgsl: string;
}
/** Optional live wood evaluator. Ordinary Standard material builds omit its code. */
export let woodShaders: WoodShaderRegistration | undefined;
/** Installs the native backend wood field implementations. */
export function setWoodShaders(value: WoodShaderRegistration): void {
  woodShaders = value;
}
