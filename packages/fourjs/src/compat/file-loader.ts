import { reportLoadFailure } from "./console.js";
import {
  AssetManager,
  binaryLoader,
  createTextLoader,
  jsonLoader,
  textLoader,
  type AssetLoadOptions,
  type AssetLoader,
  type AssetRequestOptions,
} from "@fourjs/assets";
import {
  DefaultLoadingManager,
  type LoadingHooks,
  type LoadingManager,
} from "./loading-manager.js";
import { Cache } from "./loader-utils.js";

type Transfer = {
  loaded: number;
  total: number;
  lengthComputable: boolean;
};
type Progress = (event: Transfer) => void;

// Hosts without the DOM (including Node) still receive the three byte counters.
function progressEvent(loaded: number, total: number | null): Transfer {
  const { ProgressEvent } = globalThis as {
    ProgressEvent?: new (name: string, init: Transfer) => Transfer;
  };
  const data = { loaded, total: total ?? 0, lengthComputable: total !== null };
  return ProgressEvent ? new ProgressEvent("progress", data) : data;
}

/** Common transport configuration and balanced lifecycle for compatibility loaders. */
export class Loader<T = unknown, M extends LoadingHooks = LoadingManager> {
  static readonly DEFAULT_MATERIAL_NAME = "__DEFAULT";
  crossOrigin = "anonymous";
  path = "";
  resourcePath = "";
  withCredentials = false;
  requestHeader: Record<string, string> = {};
  priority: NonNullable<AssetRequestOptions["priority"]> = "auto";
  cache: NonNullable<AssetRequestOptions["cache"]> = "default";
  #controller?: AbortController;

  constructor(public manager: M | LoadingManager = DefaultLoadingManager) {}

  /** Set the policy exposed to image and format-specific loaders. */
  setCrossOrigin(value: string) {
    this.crossOrigin = value;
    return this;
  }
  /** Prepend a base directory before resolving the logical URL. */
  setPath(value: string) {
    this.path = value;
    return this;
  }
  /** Set the directory for companion assets referenced by a model. */
  setResourcePath(value: string) {
    this.resourcePath = value;
    return this;
  }
  /** Include credentials on cross-origin requests when explicitly enabled. */
  setWithCredentials(value: boolean) {
    this.withCredentials = value;
    return this;
  }
  /** Supply HTTP headers for subsequent transfers. */
  setRequestHeader(value: Record<string, string>) {
    this.requestHeader = value;
    return this;
  }
  /** Set the fetch scheduling hint. */
  setPriority(value: typeof this.priority) {
    this.priority = value;
    return this;
  }
  /** Choose the HTTP cache policy independently of decoded asset ownership. */
  setCache(value: typeof this.cache) {
    this.cache = value;
    return this;
  }

  /** Cancel outstanding transfers on this loader alone and permit retries. */
  abort() {
    const controller = this.#controller;
    this.#controller = undefined;
    controller?.abort();
    return this;
  }

  /** Deliver a parsed asset before its completion notification. */
  load(
    url: string,
    onLoad?: (value: T) => void,
    onProgress?: Progress,
    onError?: (error: unknown) => void,
  ): void {
    void this.request(url, onLoad, onProgress, onError ?? reportLoadFailure);
  }

  /** Promise counterpart, including support for subclasses overriding load. */
  loadAsync(url: string, onProgress?: Progress): Promise<T> {
    return new Promise((resolve, reject) => {
      this.load(url, resolve, onProgress, reject);
    });
  }

  /** Decode through the request's bounded native manager. The original
   * source path anchors companion files even after a rewrite to a blob URL. */
  protected fetchAndParse(
    _url: string,
    _assets: AssetManager<AbortSignal>,
    _options: AssetLoadOptions,
    _sourcePath: string,
  ): Promise<T> {
    throw new TypeError("A loader must implement load or fetchAndParse.");
  }

  /** Select the fetch credentials policy for this loader's network requests. */
  protected get includeCredentials(): boolean {
    return this.withCredentials;
  }

  /** Keep one manager item open through transport and per-request decoding. */
  protected async request(
    url: string,
    onLoad: ((value: T) => void) | undefined,
    onProgress: Progress | undefined,
    onError: (error: unknown) => void,
    decode: (
      url: string,
      assets: AssetManager<AbortSignal>,
      options: AssetLoadOptions,
      sourcePath: string,
    ) => Promise<T> = this.fetchAndParse.bind(this),
    discard?: (value: T) => void,
  ) {
    const manager = this.manager;
    let resolved: string | undefined;
    let assets: AssetManager<AbortSignal> | undefined;
    try {
      const sourcePath = this.path + url;
      const path = manager.resolveURL(sourcePath);
      const own = (this.#controller ??= new AbortController()).signal;
      const group = manager.abortController?.signal;
      const signal = group ? AbortSignal.any([own, group]) : own;
      // A concurrent load may set a different policy before a model requests
      // its companion files. Keep all requests under the original settings.
      const request: AssetRequestOptions = {
        headers: { ...this.requestHeader },
        credentials: this.includeCredentials ? "include" : "same-origin",
        priority: this.priority,
        cache: this.cache,
      };
      assets = new AssetManager<AbortSignal>({
        abortController: () => new AbortController(),
        requestOptions: () => request,
      });
      resolved = path;
      manager.itemStart(path);
      const value = await decode(
        path,
        assets,
        {
          signal,
          onProgress: onProgress
            ? ({ loaded, total }) => onProgress(progressEvent(loaded, total))
            : undefined,
        },
        sourcePath,
      );
      if (signal.aborted) discard?.(value);
      signal.throwIfAborted();
      onLoad?.(value);
    } catch (error) {
      try {
        onError(error);
      } finally {
        if (resolved !== undefined) manager.itemError(resolved);
      }
    } finally {
      assets?.dispose();
      if (resolved !== undefined) manager.itemEnd(resolved);
    }
  }
}

type ResponseType = "" | "text" | "arraybuffer" | "blob" | "document" | "json";

function decoder(type: ResponseType, mime: string): AssetLoader<unknown> {
  if (type === "arraybuffer") return binaryLoader;
  if (type === "json") return jsonLoader;
  if (type === "blob")
    return {
      name: "blob",
      async load(response) {
        return new Blob([await response.arrayBuffer()], {
          type: response.headers?.get("content-type") ?? "",
        });
      },
    };
  const charset = /;\s*charset\s*=\s*["']?([^\s;"']+)/i.exec(mime)?.[1];
  const text = charset ? createTextLoader(charset) : textLoader;
  if (type !== "document") return text;
  return {
    name: "document",
    async load(response, url) {
      const { DOMParser } = globalThis as {
        DOMParser?: new () => {
          parseFromString(data: string, type: string): unknown;
        };
      };
      if (!DOMParser) throw new Error("Document loading requires DOMParser.");
      const mediaType =
        mime || response.headers?.get("content-type") || "application/xml";
      return new DOMParser().parseFromString(
        await text.load(response, url),
        mediaType.split(";")[0].trim(),
      );
    },
  };
}

/** Fetch text, binary data, JSON, blobs or browser documents using fourJS asset I/O. */
export class FileLoader extends Loader<unknown> {
  responseType: ResponseType = "";
  mimeType = "";

  /** Choose the decoded value. The empty string selects text. */
  setResponseType(value: ResponseType) {
    this.responseType = value;
    return this;
  }
  /** Set the document media type or an explicit text charset. */
  setMimeType(value: string) {
    this.mimeType = value;
    return this;
  }
  protected override fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    const loader = decoder(this.responseType, this.mimeType);
    if (
      !Cache.enabled ||
      this.includeCredentials ||
      Object.keys(this.requestHeader).length ||
      this.cache !== "default"
    )
      return assets.load(url, loader, options);
    // Distinct representations must not share a cached value.
    const key =
      this.responseType || this.mimeType
        ? "file-representation:" +
          JSON.stringify([url, this.responseType, this.mimeType])
        : "file:" + url;
    const hit = Cache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    return assets.load(url, loader, options).then((value) => {
      Cache.add(key, value);
      return value;
    });
  }
}
