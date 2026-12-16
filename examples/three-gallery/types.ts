import type { Scene } from "three";
/** A linkable scene with one adjustable parameter and a resettable clock. */
export interface Study {
  id: string;
  title: string;
  description: string;
  control: string;
  create(scene: Scene): (seconds: number, value: number) => void;
}
