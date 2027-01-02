import {
  getNodeDefNames,
  resolveNodeDef,
  type MaterialXNodeDef,
  type MaterialXPortSpec,
} from "./MaterialXNodeDefs.js";

/** Aggregated input and output port interface for a MaterialX node category. */
export interface MaterialXNodeInterfaceEntry {
  readonly category: string;
  readonly inputs: Readonly<Record<string, MaterialXPortSpec>>;
  readonly outputs: Readonly<Record<string, MaterialXPortSpec>>;
}

const registry: Record<string, MaterialXNodeInterfaceEntry> = Object.create(
  null,
) as Record<string, MaterialXNodeInterfaceEntry>;

for (const name of getNodeDefNames()) {
  // Every listed name resolves: both lookups read one table.
  const def = resolveNodeDef(name) as MaterialXNodeDef;
  const existing = registry[def.category];
  const inputs: Record<string, MaterialXPortSpec> = existing
    ? { ...existing.inputs }
    : {};
  const outputs: Record<string, MaterialXPortSpec> = existing
    ? { ...existing.outputs }
    : {};
  for (const input of def.inputs) {
    if (!Object.hasOwn(inputs, input.name)) inputs[input.name] = input;
  }
  for (const output of def.outputs) {
    if (!Object.hasOwn(outputs, output.name)) outputs[output.name] = output;
  }
  registry[def.category] = { category: def.category, inputs, outputs };
}

/** Default registry mapping MaterialX node categories to their declared input/output interfaces. */
const MaterialXNodeInterfaceRegistry: Readonly<
  Record<string, MaterialXNodeInterfaceEntry>
> = Object.freeze(registry);

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default MaterialXNodeInterfaceRegistry;
