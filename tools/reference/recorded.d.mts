export function encode(value: unknown, path?: string): unknown;
export function decode(data: unknown): unknown;
/**
 * Open the recording beside a test file. The returned function reads one named
 * value. With FOURJS_RECORD_REFERENCE set, it stores the result of `live` first.
 */
export function recorded(
  testUrl: string,
): // eslint-disable-next-line @typescript-eslint/no-explicit-any
<T = any>(name: string, live?: () => T) => T;
