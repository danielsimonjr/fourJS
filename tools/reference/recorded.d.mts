export function encode(value: unknown, path?: string): unknown;
export function decode(data: unknown): unknown;
/** Read a named value. The recording run passes `live` to supply it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Read = <T = any>(name: string, live?: () => T) => T;

/**
 * Open the recording beside a test file. The returned function reads one named
 * value. With FOURJS_RECORD_REFERENCE set, it stores the result of `live` first.
 */
export function recorded(testUrl: string): Read & {
  /** Open one named group whose labels return their values in recorded order. */
  inOrder(name: string): Read;
};
