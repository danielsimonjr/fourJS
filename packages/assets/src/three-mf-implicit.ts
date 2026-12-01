/** Namespace of the 3MF Consortium's implicit-function resources. */
export const implicitNamespace =
  "http://schemas.3mf.io/3dmanufacturing/implicit/2023/12";

/** An ordered implicit-function declaration, operation, port group or typed port. */
export interface ThreeMfFunctionElement {
  readonly namespace: string;
  readonly name: string;
  /** Original attributes include identifiers, graph references, constants and display names. */
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly ThreeMfFunctionElement[];
}

/** A data-only implicit function with an ID scoped to the owning 3MF model part. */
export interface ThreeMfImplicitFunction {
  readonly id: number;
  readonly source: { readonly part: string; readonly id: number };
  readonly declaration: ThreeMfFunctionElement;
}
