import type * as THREE from "three";
import type { Mats } from "../kit";

/** Where a part gets built, and what it can reach from there. */
export type Site = {
  /** Rides the lift. Origin on the board, under the middle of the part. */
  root: THREE.Group;
  mats: Mats;
  /** Enough GPU for the expensive version. */
  fine: boolean;
  /** Something to tap: `value` goes out with the event. */
  target(mesh: THREE.Object3D, data: Record<string, unknown>): void;
  tell(name: string, payload: unknown): void;
};

export interface Part {
  trigger(value?: number | boolean): void;
  /** `near` is how much this is the thing being looked at. Returns whether anything moved enough to change a shadow. */
  update(dt: number, time: number, near: number): boolean;
}
