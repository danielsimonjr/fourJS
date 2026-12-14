# Why fourJS exists

One page, outward-facing. The specification says _what_ fourJS is; this says _why anyone
would use it_. Companion to [`SPECIFICATION.md`](SPECIFICATION.md) §1–5.

## The problem

Today, an interactive 2D/3D application on the web is an integration project. A typical
stack glues together three.js (3D scene + rendering), Pixi or hand-rolled Canvas (2D),
Rapier or Matter (physics), GSAP or Theatre (animation/timelines), and a DOM overlay for
UI — five libraries, five scene models, five clocks, five coordinate conventions. The glue
is where projects bleed: physics bodies chased by render meshes a frame late, tweens
fighting physics for the same transform, 2D overlays that can't participate in picking,
milliseconds in one API and seconds in another, and no story at all for determinism or
replay.

## The bet

**The integration itself is the product.** fourJS puts 2D shapes, 3D meshes, text, UI,
rigid bodies, joints, and particle emitters in _one_ scene graph with _one_ clock, _one_
transform-authority model, _one_ event system, and _one_ set of conventions (Y-up, radians,
seconds — everywhere). Motion, animation, and physics are coequal with rendering, not
bolted on. Deterministic fixed-step simulation with snapshots and replay is a first-class
requirement (§33–34), which the glue-stack approach structurally cannot offer.

## Who it's for, in order

1. **Engineering/simulation web apps and digital twins** — dashboards, education, robotics
   visualization (§119). They need determinism, replay, explicit units, mixed 2D diagrams +
   3D models, and text/UI in-scene. This audience is underserved and is the beachhead.
2. **Interactive-content developers** (data-viz, explorables, playful sites) who currently
   pay the five-library tax for modest scenes.
3. **Game developers** — served, but not first; mature engines exist for pure games.

## What we are not claiming

Not a three.js replacement for photoreal rendering, not a Unity competitor, not a CAD/FEM
kernel (§5). Where an ecosystem is excellent (Rapier for solving, glTF for assets), fourJS
adapts to it rather than reinventing (§37).

## Migration from Three.js

~~Write side-by-side migration examples.~~ The [migration guide](guides/from-three.md) compares a nested transform and world-space query. Review API ergonomics with Three.js users before 1.0.

## Demo-first principle

The [§118 interactive demo](../examples/flagship/one-scene-everything-moves) combines scene objects, animation and physics. The [first animated scene](../examples/first-animated-scene) shows the smaller starting point.

## Open risks, stated plainly

- **Scope**: the spec promises more than any small team ships; the MVP tiers (§56, §120)
  and phase gates exist to force cuts early. Kill criteria beat zombie scope.
- ~~Resolve npm naming~~. The umbrella shipped as `@danielsimonjr/fourjs` in 0.1.0.
- **Incumbent gravity**: three.js's ecosystem is enormous; fourJS wins only where
  integration pain (determinism, mixed 2D/3D, physics-animation blending) dominates
  ecosystem breadth.
