import { exportMeshSceneUsdz } from "../../../usdz.js";
import type { Object3D } from "../../object3d.js";

/** Options supported by {@link USDZExporter}. */
export interface USDZExporterOptions {
  readonly onlyVisible?: boolean;
  readonly quickLookCompatible?: boolean;
  readonly maxTextureSize?: number;
}

/** Export a compatibility scene or subtree into an uncompressed USDZ package backed by native exportMeshSceneUsdz. */
export class USDZExporter {
  parse(
    scene: Object3D,
    onDone?: (result: Uint8Array) => void,
    onError?: (error: unknown) => void,
    options: USDZExporterOptions = {},
  ): void {
    try {
      scene.updateMatrixWorld(true);
      const bytes = exportMeshSceneUsdz(scene.native, {
        onlyVisible: options.onlyVisible ?? true,
      });
      onDone?.(bytes);
    } catch (error) {
      if (onError) onError(error);
      else throw error;
    }
  }

  parseAsync(
    scene: Object3D,
    options: USDZExporterOptions = {},
  ): Promise<Uint8Array> {
    try {
      scene.updateMatrixWorld(true);
      return Promise.resolve(
        exportMeshSceneUsdz(scene.native, {
          onlyVisible: options.onlyVisible ?? true,
        }),
      );
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }
}
