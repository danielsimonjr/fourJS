/**
 * Reads bytes as the characters U+0000 to U+00FF.
 *
 * The bytes are passed to `String.fromCharCode` in runs short enough for
 * every engine's argument limit, whatever the length of the input.
 */
export function latin1(bytes: Uint8Array): string {
  if (bytes.length <= 4096) return String.fromCharCode(...bytes);
  let text = "";
  for (let at = 0; at < bytes.length; at += 4096)
    text += String.fromCharCode(...bytes.subarray(at, at + 4096));
  return text;
}
