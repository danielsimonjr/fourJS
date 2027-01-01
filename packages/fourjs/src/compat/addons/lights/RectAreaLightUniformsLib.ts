/**
 * Compatibility entry for the r187 `RectAreaLight` uniform setup.
 *
 * fourJS renderers integrate area lights by quadrature, so they need no
 * linearly transformed cosine (LTC) uniforms. {@link init} exists so that
 * ported setup code runs. `RectAreaLightTexturesLib` reports an error for code
 * that reads the tables themselves.
 */
export class RectAreaLightUniformsLib {
  /** Does nothing: fourJS area lights need no setup. */
  static init(): void {}
}
