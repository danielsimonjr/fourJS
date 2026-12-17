# Christmas at Rockefeller Center

[Visit the plaza](https://danielsimonjr.com/fourJS/examples/rockefeller/). This fourJS example shows the Norway spruce above the skating rink in Midtown Manhattan.

## Run

Run the following commands at the repository root.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/rockefeller
```

Run `bun run rockefeller:build` for a production build. Serve `examples/rockefeller/dist` over HTTP. Use a browser with WebGL 2.

## Explore

- **Plaza** frames the tree, the Prometheus fountain and the rink.
- **Rink** puts the camera at a skater's eye level.
- **Garden** looks between the trumpet angels toward 30 Rockefeller Plaza.
- **Star** shows the crystal facets and the upper branches.
- **Tour** flies from the terrace to the ice and up past the star. The path repeats every 44 seconds.

Drag the scene to change the viewing angle. Scroll to zoom. Select a view again to reset the camera.
Use the snowflake and bulb controls to switch snowfall and tree lights independently.
Press Space with the scene in focus to pause or resume. The scene starts paused if the browser requests reduced motion.

## Model

[Rockefeller Center's tree description](https://www.rockefellercenter.com/magazine/events/the-virtual-lighting-before-christmas/) supplies the dimensions and star design.
The model uses metres. The spruce is 76 feet tall and about 50 feet wide.
The [rink](https://www.rockefellercenter.com/plan-your-day/skating/), architecture, sculpture and gardens are artistic reconstructions. Their dimensions and sightlines are approximate.

- [Spruce](spruce.ts) builds curved layers of branches. [Evergreen](evergreen.ts) draws four needle patterns into a texture and cuts out the gaps.
- [Lights](lights.ts) uses one instanced draw per view for 50,400 tree lights. The shader projects each glow from its position on a branch.
- [Ice](ice.ts) uses a planar reflection camera below the rink. A texture of skate marks distorts the reflected light.
- [Skaters](skaters.ts) uses inverse kinematics and skeletal animation to move 18 skaters along three lanes.
- [Architecture](architecture.ts) combines the stepped buildings in one mesh. The windows share a generated texture atlas.
- [Plaza](plaza.ts), [terrace](terrace.ts) and [garden](garden.ts) build the statue, fountain, flags, garlands and wire angels.

The example generates all geometry and textures locally. It uses no photographs or external rendering libraries.
