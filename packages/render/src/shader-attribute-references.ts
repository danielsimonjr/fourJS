import type { BufferAttribute } from "@fourjs/geometry";
import type { NodeMaterial } from "@fourjs/materials";
import type { Node } from "@fourjs/scene";
import type { NodeRenderItem } from "./render-list.js";
import {
  enableShaderDrawSources,
  shaderDrawSource,
} from "./shader-draw-sources.js";

/** Resolve one named graph input from the object being drawn or from a captured application object. */
export type ShaderAttributeReference = (
  object: Node | undefined,
) => BufferAttribute | null | undefined;

let references:
  | WeakMap<NodeMaterial, ReadonlyMap<string, ShaderAttributeReference>>
  | undefined;

let derived:
  WeakMap<NodeMaterial, Map<string, ShaderAttributeReference>> | undefined;

/** Add a derived input alongside user-authored attribute references.
 * @internal
 */
export function setDerivedShaderAttribute(
  material: NodeMaterial,
  name: string,
  read: ShaderAttributeReference,
): void {
  const materials = (derived ??= new WeakMap());
  let inputs = materials.get(material);
  if (!inputs)
    materials.set(
      material,
      (inputs = new Map<string, ShaderAttributeReference>()),
    );
  inputs.set(name, read);
}

/** Set the material's per-object vertex and instance streams. Pass null to restore its geometry attributes. */
export function setShaderAttributeReferences(
  material: NodeMaterial,
  readers: Readonly<Record<string, ShaderAttributeReference>> | null,
): void {
  if (readers === null) {
    references?.delete(material);
    return;
  }
  enableShaderDrawSources();
  (references ??= new WeakMap()).set(
    material,
    new Map(Object.entries(readers)),
  );
}

/** Return undefined for an ordinary geometry input, or null for a referenced stream missing on this draw. */
export function resolveShaderAttributeReference(
  item: NodeRenderItem,
  name: string,
): BufferAttribute | null | undefined {
  const read =
    references?.get(item.material)?.get(name) ??
    derived?.get(item.material)?.get(name);
  return read ? (read(shaderDrawSource(item.worldMatrix)) ?? null) : undefined;
}

let geometryRates: WeakMap<NodeMaterial, ReadonlySet<string>> | undefined;

/** Let selected named vertex inputs take their step rate from each draw's geometry. */
export function setGeometryAttributeRates(
  material: NodeMaterial,
  names: ReadonlySet<string>,
): void {
  if (names.size === 0) geometryRates?.delete(material);
  else (geometryRates ??= new WeakMap()).set(material, new Set(names));
}

/** Explicit graph declarations remain strict unless the author selected rate inference. */
export function usesGeometryAttributeRate(
  material: NodeMaterial,
  name: string,
): boolean {
  return geometryRates?.get(material)?.has(name) ?? false;
}
