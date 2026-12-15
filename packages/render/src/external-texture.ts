import type { MaterialTexture } from "@fourjs/materials";

let nextExternalId = 0;

/** Material map backed by an application-owned native sampling record. */
export class ExternalTexture implements MaterialTexture {
  readonly id = `external-texture-${++nextExternalId}`;
  readonly data = null;
  #owner: object | null;
  #record: object | null;

  constructor(
    readonly width: number,
    readonly height: number,
    owner: object,
    record: object,
  ) {
    if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0))
      throw new RangeError(
        "External texture dimensions must be positive integers.",
      );
    this.#owner = owner;
    this.#record = record;
  }

  get disposed(): boolean {
    return this.#record === null;
  }
  get version(): number {
    return Number(this.disposed);
  }

  externalRecord(owner: object): object | null {
    if (this.#owner && owner !== this.#owner)
      throw new TypeError(
        "External texture belongs to another graphics context or device.",
      );
    return this.#record;
  }

  /** Another independent wrapper borrowing the same host allocation and owner. */
  clone(): ExternalTexture {
    if (!this.#owner || !this.#record)
      throw new Error("Cannot clone a disposed external texture.");
    return new ExternalTexture(
      this.width,
      this.height,
      this.#owner,
      this.#record,
    );
  }

  /** Drops this wrapper's references. The caller retains ownership of the allocation. */
  dispose(): void {
    this.#record = this.#owner = null;
  }
}
