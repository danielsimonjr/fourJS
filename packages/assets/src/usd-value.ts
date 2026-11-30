/** An authored scalar, tuple, array or dictionary in a USD layer. */
export type UsdValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | UsdValue[]
  | ReadonlyMap<string, UsdValue>;
