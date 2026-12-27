import runtime, { type Van } from "../van/upstream/van.js";

export type * from "../van/upstream/van.js";

/** Opt-in reactive DOM renderer. The retained widget tree stays independent. */
export const van: Van = runtime;

// oxlint-disable-next-line import/no-default-export -- VanJS default import compatibility.
export default van;
