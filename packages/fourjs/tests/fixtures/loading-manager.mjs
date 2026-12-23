/**
 * The three r187 LoadingManager behavior that the compatibility loaders use:
 * item counting, URL rewriting, lifecycle callbacks and aborts. Callers pass
 * their own manager, so the loaders only see this structural shape.
 */
export class LoadingManager {
  onStart = undefined;
  #abortController;
  #loading = false;
  #loaded = 0;
  #total = 0;
  #modifier;

  constructor(onLoad, onProgress, onError) {
    this.onLoad = onLoad;
    this.onProgress = onProgress;
    this.onError = onError;
  }

  get abortController() {
    return (this.#abortController ??= new AbortController());
  }

  itemStart(url) {
    this.#total++;
    if (!this.#loading) this.onStart?.(url, this.#loaded, this.#total);
    this.#loading = true;
  }

  itemEnd(url) {
    this.#loaded++;
    this.onProgress?.(url, this.#loaded, this.#total);
    if (this.#loaded !== this.#total) return;
    this.#loading = false;
    this.onLoad?.();
  }

  itemError(url) {
    this.onError?.(url);
  }

  resolveURL(url) {
    const name = url.normalize("NFC");
    return this.#modifier ? this.#modifier(name) : name;
  }

  setURLModifier(modifier) {
    this.#modifier = modifier;
    return this;
  }

  abort() {
    this.abortController.abort();
    this.#abortController = undefined;
    return this;
  }
}
