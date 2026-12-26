import type { AssetLoader } from "./asset-manager.js";
import { assetLoadFailure } from "./asset-transport.js";

/** Preserve format-specific diagnostics and typed refusals across direct and managed calls. */
export function decodeFailure(
  loader: string,
  cause: unknown,
  details: Record<string, unknown>,
): never {
  throw assetLoadFailure(
    cause instanceof Error ? cause.message : "Failed to decode " + loader,
    { loader, ...details },
    cause,
  );
}

/** Attach response context even when reading the encoded bytes fails. */
export function checkedLoad<T>(
  loader: string,
  load: AssetLoader<T>["load"],
  limits: Record<string, number>,
): AssetLoader<T>["load"] {
  return async (response, url, context) => {
    try {
      return await load(response, url, context);
    } catch (cause) {
      decodeFailure(loader, cause, { url, status: response.status, ...limits });
    }
  };
}
