import { AtmosphericSky, type Texture as NativeTexture } from "@fourjs/render";
import { MeshBasicMaterial } from "../../basic.js";
import { BackSide } from "../../material.js";
import { Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import { BoxGeometry } from "../../geometry.js";

/** Mutable uniform table exposed on {@link Sky.material}. */
export interface SkyUniforms {
  turbidity: { value: number };
  rayleigh: { value: number };
  mieCoefficient: { value: number };
  mieDirectionalG: { value: number };
  sunPosition: { value: Vector3 };
  up: { value: Vector3 };
}

/** Atmospheric sky dome mesh backed by native {@link AtmosphericSky} (Preetham daylight model). */
export class Sky extends Mesh<
  BoxGeometry,
  MeshBasicMaterial & { uniforms: SkyUniforms }
> {
  readonly isSky = true;
  readonly #sky: AtmosphericSky;

  constructor(faceSize = 129) {
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial({
      side: BackSide,
      depthWrite: false,
    }) as MeshBasicMaterial & { uniforms: SkyUniforms };
    material.uniforms = {
      turbidity: { value: 2 },
      rayleigh: { value: 1 },
      mieCoefficient: { value: 0.005 },
      mieDirectionalG: { value: 0.8 },
      sunPosition: { value: new Vector3(0, 1, 0) },
      up: { value: new Vector3(0, 1, 0) },
    };
    super(geometry, material);
    this.#sky = new AtmosphericSky({ faceSize });
  }

  /** Native RGBA16F radiance cube texture updated by {@link update}. */
  get skyTexture(): NativeTexture {
    return this.#sky.texture;
  }

  /** Re-evaluates the Preetham atmospheric scattering cube from current `material.uniforms`. */
  update(): void {
    const u = this.material.uniforms;
    const sun = u.sunPosition.value;
    this.#sky.update({
      turbidity: u.turbidity.value,
      rayleigh: u.rayleigh.value,
      mieCoefficient: u.mieCoefficient.value,
      mieDirectionalG: u.mieDirectionalG.value,
      sunPosition: [sun.x, sun.y, sun.z],
    });
  }

  override dispose(): void {
    this.#sky.texture.dispose();
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
