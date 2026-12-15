# @fourjs/core

Shared foundation infrastructure — the dependency-free base of every other package. Part of [fourJS](../../README.md).

Implements §6a (component model), §6b (eventing), and the §83/§85 error model from [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 1 (§104), with later hoists of shared utilities.

## What's here

- **`EventEmitter`** — the one typed emitter API used by nodes and the application (§6b); re-entrant emissions queue and defer.
- **Component model (§6a)** — `Component`, `ComponentType`, `ComponentHost`, and `ComponentRegistry`; one component per type per host.
- **Errors** — `FourError` / `FourErrorCode` / `isFourError` (§83, §85).
- **Lifecycle** — `Disposable` and `disposeAll`.
- **`SeededRandom`** — xorshift128 with splitmix32 seeding; the deterministic RNG the §33–34 machinery relies on (`@fourjs/motion` and `@fourjs/particles` re-export it).
- **Replay checksums (§33)** — [`CHECKSUM_SEED` and `appendChecksumFloat`](src/checksum.ts) encode each number on a 1e-6 grid. The rigid and soft-body systems choose which state to visit and in what order. Use `@fourjs/diagnostics` for `hashFloats`, `hashText` and incremental checksums.
- **JSON utilities** — `JsonValue` and `cloneJsonValue` (refuses payloads carrying a `__proto__` own key).
- **`DEFAULT_GRAVITY_Y`** — the shared gravity convention (§7a: right-handed Y-up world; gravity is negative Y in both 2D and 3D).
- **Space modes (§8)** — `SpaceMode` and `isSimulationSpaceMode` describe the frames available to `RigidBody.space`. Use `NodeSpace` and `NodeSpaceView` in `@fourjs/scene` to declare and resolve per-view placement for overlays.
- **Units (§40)** — [`UnitSystem`](src/units.ts) supplies display and authoring conversions. Use `parseAngle` to read labelled degrees or radians. Engine APIs take radians, seconds and world units. A `PhysicsWorld` can use the length and mass scale factors to convert authored values at the solver boundary. Scene documents do not persist the display unit system.
- **Plugins (§81)** — `PluginHost` installs plugins and resolves the capabilities defined by individual packages.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/core`; publishes as `@danielsimonjr/fourjs-core`.

### Worker pool setup

Create a `WorkerPool` with a worker factory, or install one later with `setWorkerCreator(factory)`. The factory runs when a request needs a new worker. Replacing it affects future workers while the pool continues using existing workers for queued and active requests. Each factory call must return a fresh worker. A request submitted before a factory is available rejects and the pool can still be configured for subsequent requests.
