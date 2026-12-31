import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type ColorRGB } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { SpotLight, setNodeWorldMatrix } from "@fourjs/scene";

/** Native indexed marker also used for the compatibility helper. */
export function spotlightWireCone(): BufferGeometry {
  const segments = 32;
  const positions = new Float32Array((segments + 2) * 3),
    indices = [0, 1, 0, 2, 0, 18, 0, 10, 0, 26];
  positions[5] = 1;
  for (let i = 0; i < segments; i++) {
    const theta = (i * 2 * Math.PI) / segments,
      offset = (i + 2) * 3;
    positions[offset] = Math.cos(theta);
    positions[offset + 1] = Math.sin(theta);
    positions[offset + 2] = 1;
    indices.push(i + 2, 2 + ((i + 1) % segments));
  }
  return new BufferGeometry({
    positions,
    indices: new Uint16Array(indices),
    mode: "lines",
  });
}

/** Draws a spotlight's world-space cone, cardinal rays and axis with an optional fixed linear color. */
export class SpotLightHelper extends Mesh<UnlitMaterial> {
  readonly #matrix = new Matrix4();
  readonly #origin = new Vector3();
  readonly #direction = new Vector3();
  readonly #up = new Vector3(0, 1, 0);

  constructor(
    readonly light: SpotLight,
    public color?: ColorRGB,
  ) {
    super(spotlightWireCone(), new UnlitMaterial());
    this.castShadow = this.receiveShadow = false;
    this.update();
  }

  /** Refreshes the cone from the resolved emitter pose, range, outer angle and color. */
  update(): this {
    this.light.getWorldPosition(this.#origin);
    this.light.getWorldDirection(this.#direction);
    const length = this.light.range || 1000,
      width = length * Math.tan(this.light.outerConeAngle);
    this.#matrix
      .identity()
      .lookAt(this.#direction.add(this.#origin), this.#origin, this.#up);
    this.#matrix
      .scale(this.#direction.set(width, width, length))
      .setPosition(this.#origin);
    setNodeWorldMatrix(this, this.#matrix);
    const [r, g, b] = this.color ?? this.light.color;
    this.material.setColor(r, g, b);
    return this;
  }

  /** Releases the helper's geometry and material; the caller owns the spotlight. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
