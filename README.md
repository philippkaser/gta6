# Neon Horizon — Vice Coast

An open-world, third-person action-driving sandbox that runs in a browser tab. Built with **Bun**,
**Vite** and **React Three Fiber**. Every building, vehicle, pedestrian, sound effect and radio track is
generated at runtime — the repository ships no models, textures or audio files.

```bash
bun install
bun run dev        # http://localhost:5173
bun run build      # typecheck + production bundle into dist/
bun run preview    # serve the production build
bun test           # headless simulation tests
bun run check      # typecheck + tests
```

Because the game layer imports neither React nor Three.js, the entire world can be
built, stepped and asserted on without a browser — `tests/sim.test.ts` covers city
generation, traffic, crowds, vehicle physics, combat, the wanted system, missions
and long-run numerical stability, plus rotorcraft and boat physics, faction hostility, and the
incident dispatcher.

## What is in the city

| | |
|---|---|
| World | ~2.4 km² island, 1024 grid cells, 10 districts, a canal with three causeways, an airport, beaches and a working port |
| Buildings | ~4,100 procedurally massed structures with setbacks, rooftop plant, aircraft beacons and per-window interior lighting |
| Land, air and sea | 20 vehicle classes across three physics models — arcade cars with lateral slip, rotorcraft with collective and cyclic, and boats that ride the actual wave field |
| Traffic | A live road graph with lane discipline, two-phase signals, queueing, collision damage, and civilians that pull over for sirens |
| Crowds | Pedestrians on the sidewalk network with walk cycles, panic and flight |
| Factions | Police, three street crews and mission enemies, each shooting anyone from a hostile faction. Turf wars start and finish without the player |
| Police | Five-star wanted system with escalating pursuit units, foot patrols, a searchlight helicopter from three stars, and a cool-down you beat by actually breaking contact |
| Living city | An incident dispatcher: bodies bring an ambulance, burning cars bring a fire crew who put the fire out, firefights bring police — all driving the real road network |
| Missions | 12 story missions across 4 arcs, plus 7 repeatable challenge modes |
| Collectibles | 60 hidden neon sigils, weapon crates, health/armor/ammo drops, 7 gun stores |
| Weapons | 10 weapons — melee, hitscan and projectile, with recoil, spread, reloads and splash damage |
| Audio | 6 generative radio stations, synthesised engines, sirens, gunfire and explosions — all Web Audio, zero assets |

## How it is put together

The simulation and the renderer are deliberately separate.

**`src/game/`** is plain TypeScript with no React and no Three.js. `world/runtime.ts` holds the entire
mutable world in pre-allocated pools; `engine.ts` advances it on a fixed 60 Hz timestep with an
accumulator, so physics stays stable regardless of frame rate. Systems (`systems/*.ts`) are pure
functions over that state: vehicles, traffic, pedestrians, police, combat, missions, collision.

**`src/components/`** and **`src/three/`** only read that state and push it into GPU buffers. Nothing in
the render layer owns gameplay state, and nothing in the game layer imports Three.js.

React is used for the shell and the HUD, never per frame: the store is synced at ~11 Hz, and everything
that moves every frame writes directly into `InstancedMesh` matrices from a single `useFrame`.

### Rendering notes

- **One draw call per entity class.** Buildings, cars, wheels, lamps, limbs and particles are all
  instanced. Props with thousands of instances (street lamps, trees) are *streamed* — only the few
  hundred within a few cells of the player are ever submitted, refilled when the player changes cell.
- **The streets are a shader, not geometry.** The entire road network — asphalt, lane markings,
  crosswalks, kerbs, paving slabs, sand, lawn, runway striping, puddles and the analytic pools of light
  under every street lamp — is one plane whose fragment shader reads the district grid from a 32×32
  data texture.
- **Facades are procedural too.** Buildings share one `MeshStandardMaterial` patched via
  `onBeforeCompile`; the window grid, lit interiors, shopfront neon and rooftop beacons are derived
  from the instance matrix, so 5,000 buildings cost one material and one draw call.
- **Everything stays PBR.** Custom shading is injected into the standard material rather than replacing
  it, so shadows, fog and tone mapping keep working on the procedural surfaces.
- A single palette module (`three/env.ts`) drives sun position, sky, fog, both key lights and every
  custom shader from one in-game clock, so the day/night cycle and weather stay consistent everywhere.
- **The sky is baked into an environment map** each time it moves enough to matter, so wet asphalt,
  car paint and glass have something real to reflect.
- **Light shafts are geometry, not a post pass** — a cone whose alpha falls off from its axis and along
  its length, which is cheap, works from inside the beam, and gives headlights and the police
  searchlight presence at night.
- **Damage is a vertex shader.** A per-instance `aDamage` attribute crumples panels along their normals
  and dulls the clearcoat, so a car that has been shot at looks like one.

There is deliberately **no SSAO**: this version of `postprocessing` shares one depth texture between the
composer's input and output buffers, so any effect sampling depth while writing colour forms a
framebuffer feedback loop (`GL_INVALID_OPERATION`, confirmed in a browser). Contact shading comes from a
tightened, higher-resolution shadow cascade instead.

## Controls

`WASD` move/drive · mouse look · `LMB` fire · `RMB` aim · `Shift` sprint · `Space` jump / handbrake ·
`F` enter or exit a vehicle · `R` reload · `Q`/`E`/wheel cycle weapons · `1`–`0` select weapon ·
`H` horn · `V` siren · `[`/`]` radio · `M` map · `Esc` pause.

In a helicopter: `W`/`S` pitch the nose to fly forward or back, `A`/`D` yaw and bank, `Space` climbs and
`Ctrl` descends. You can only board or leave one on the ground.

Gamepads are picked up automatically.

## Performance

Graphics quality (shadow resolution, MSAA, post chain) is switchable at runtime from the pause menu.
The fixed-step simulation is capped at four sub-steps per frame, so a stalled tab resumes cleanly
instead of teleporting every car in the city.
