import initScene, { type OffscreenSceneHandle } from "./scene.js";

interface WorkerScopeLike {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
}

interface WorkerInitMessage {
  readonly drawingSurface?: unknown;
  readonly width?: number;
  readonly height?: number;
  readonly pixelRatio?: number;
  readonly path?: string;
}

let activeHandle: OffscreenSceneHandle | null = null;

function installWorkerListener(): void {
  const scope = globalThis as unknown as Partial<WorkerScopeLike> & {
    readonly window?: unknown;
  };
  if (typeof scope.window !== "undefined") return;
  if (typeof scope.onmessage === "undefined") return;
  scope.onmessage = (event) => {
    const data = event.data as WorkerInitMessage | undefined;
    if (!data || typeof data !== "object") return;
    activeHandle?.dispose();
    activeHandle = initScene({
      canvas: data.drawingSurface ?? null,
      width: data.width ?? 300,
      height: data.height ?? 150,
      pixelRatio: data.pixelRatio ?? 1,
      path: data.path ?? "",
    });
  };
}

installWorkerListener();
