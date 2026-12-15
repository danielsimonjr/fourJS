/** Check a structural canvas or GL context without requiring browser globals. */
export function implementsMethods(
  value: unknown,
  methods: readonly string[],
): boolean {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  for (const name of methods) {
    if (typeof candidate[name] !== "function") return false;
  }
  return true;
}
