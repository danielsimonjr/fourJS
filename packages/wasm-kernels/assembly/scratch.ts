/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}
