import { Module, type ModuleJSON } from "./Module.js";

/** Renderer tone-mapping and exposure settings card for color grading. */
export class RendererModule extends Module {
  constructor(
    initial: { toneMapping?: number; toneMappingExposure?: number } = {},
  ) {
    super(
      "renderer",
      "Renderer",
      { toneMapping: 0, toneMappingExposure: 1 },
      initial,
    );
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    return [rgb[0], rgb[1], rgb[2]];
  }

  override fromJSON(data: Partial<ModuleJSON> | null | undefined): void {
    super.fromJSON(data);
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
