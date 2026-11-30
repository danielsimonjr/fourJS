import { Matrix3, Vector3, type Matrix4 } from "@fourjs/math";
import { createSceneLights, EXTRA_DIRECTIONAL_FLAG } from "@fourjs/render";

/** Face-center Lambert lighting for SVG's flat color fills. Vectors and light storage are reused. */
export class FaceLighting {
  readonly lights = createSceneLights();
  readonly normalMatrix = new Matrix3();
  readonly #a = new Vector3();
  readonly #b = new Vector3();
  readonly #c = new Vector3();
  readonly #center = new Vector3();
  readonly #normal = new Vector3();
  readonly #light = new Vector3();
  readonly #irradiance = new Vector3();
  readonly #rgb = [0, 0, 0];

  shade(
    positions: Float32Array,
    a: number,
    b: number,
    c: number,
    world: Matrix4,
    color: ArrayLike<number>,
    emissive?: ArrayLike<number>,
  ): number[] {
    this.#a.fromArray(positions, a * 3);
    this.#b.fromArray(positions, b * 3);
    this.#c.fromArray(positions, c * 3);
    const center = this.#center
      .copy(this.#a)
      .add(this.#b)
      .add(this.#c)
      .multiplyScalar(1 / 3)
      .applyMatrix4(world);
    const normal = this.#normal
      .crossVectors(this.#b.sub(this.#a), this.#c.sub(this.#a))
      .applyNormalMatrix(this.normalMatrix);
    const lights = this.lights;
    const light = this.#light;
    const sum = this.#irradiance.fromArray(lights.ambientColor);
    if (lights.hasDirectionalLight)
      sum.addScaledVector(
        light.fromArray(lights.directionalColor),
        Math.max(0, -normal.dot(lights.direction)),
      );
    for (let i = 0; i < lights.punctualCount; i++) {
      const flag = lights.punctualParams[4 * i + 3];
      let intensity;
      if (flag === EXTRA_DIRECTIONAL_FLAG)
        intensity = Math.max(
          0,
          -normal.dot(light.fromArray(lights.punctualDirections, 3 * i)),
        );
      else if (flag === 0) {
        light.fromArray(lights.punctualPositions, 3 * i).sub(center);
        const distance = light.length(),
          range = lights.punctualParams[4 * i];
        intensity =
          Math.max(0, normal.dot(light.normalize())) *
          (range > 0 ? Math.max(0, 1 - distance / range) : 1);
      } else continue;
      sum.addScaledVector(
        light.fromArray(lights.punctualColors, 3 * i),
        intensity,
      );
    }
    this.#rgb[0] = color[0] * sum.x + (emissive?.[0] ?? 0);
    this.#rgb[1] = color[1] * sum.y + (emissive?.[1] ?? 0);
    this.#rgb[2] = color[2] * sum.z + (emissive?.[2] ?? 0);
    return this.#rgb;
  }
}
