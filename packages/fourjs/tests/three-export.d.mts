/** Number the generated node and texture IDs by document order, not process order. */
export function stableIds(document: unknown): unknown;
/**
 * Check an exported document against the recorded one that three r187 loaded,
 * then return what its ObjectLoader read from that document.
 */
export function readByThree(
  reference: (name: string) => unknown,
  name: string,
  written: unknown,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any;
