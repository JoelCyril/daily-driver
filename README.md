# Daily Driver — Solara Bay (Comic Edition)

An open-world 3D coastal driving game rewritten in **TypeScript + Three.js + Vite** with a crisp **comic-book cel-shaded art style**, bold inverted-hull ink outlines, Ben-Day halftone corners, manga speed lines, pop-art onomatopoeia (`POW!`, `SKRRT!`, `BOING!`), and an asymmetric coastal city.

**Play Live:** https://daily-driver-ebon.vercel.app

## Highlights
- **Comic-Book Three.js Rendering (`src/renderer.ts`)**:
  - 3-band stepped `MeshToonMaterial` cel-shading with toggleable **inverted-hull ink outlines** (`BackSide`).
  - Posterized sunset/night sky dome with a **striped retro comic sun**, twinkling stars, and ink-outlined puffy cumulus clouds.
  - Stylized cartoon ocean water with stepped turquoise/cobalt waves, caustic glints, and crisp shoreline foam ribbons.
  - Graphic comic window facades with diagonal glass glare streaks, lit amber/cyan rooms, and subtle halftone shading.
  - 2D action overlay: Ben-Day halftone corner vignette, radial manga speed lines (>125 km/h), rain streaks, floating pop-art sound effects, and crew name badges.
- **Asymmetric Coastal City (`src/world.ts`)**:
  - 39-node, 68-segment connected road graph featuring curved oceanfront **Solara Corniche**, **Solara Diagonal**, **Grand Roundabout**, park lagoon, golden sandy beach, Marina Pier, and Solara Lighthouse with rotating beam.
  - Clean coordinate bridge (`+X` east, `+Y` up, `+Z` north → Three.js `(x, y, -z)`) ensuring controls, ocean orientation, and minimap match 1:1.
- **Full Open-World Gameplay (`src/sim.ts`, `src/catalog.ts`, `src/ui.ts`)**:
  - **950 vehicles** across **19 dealerships** with live spinning 3D Three.js Garage preview, search, filters, favorites, paint swatches, 3-tier tuning, 30s test drive, and repair system.
  - **4 race events (+ duels)**, **8 taxi fares**, **police patrol duty**, and **12 crew contracts** across Velvet Club, Night Owls, and Iron Coast.
  - **5-star pursuit AI** using Dijkstra routing over the road graph, 64 m spatial-hash traffic AI, radar gantries, beach balls, and pedestrians.
  - **Synthesized Web Audio (`src/audio.ts`)**: Dual-oscillator engine + EV inverter whine, gear-shift dips, siren, tire/rain hiss, velocity-scaled crashes, horn, and independent volume sliders.
  - **Controls**: `W A S D` / Arrows, `Space` drift, `Shift` boost, `C` camera, `H` horn, `E` garage, `T` weather, `Tab` map, `J` jobs, `G` events, `P`/`Esc` pause, plus Gamepad API and mobile touch controls / steering slider.

## Project Structure
```text
src/
  main.ts      # Entry point & 90 Hz fixed-timestep loop
  renderer.ts  # Three.js cel-shaded comic renderer & 3D Garage preview
  sim.ts       # Driving physics, traffic AI, Dijkstra police, jobs & popups
  world.ts     # Asymmetric Solara Bay road graph, buildings & props
  catalog.ts   # 950-vehicle catalog across 19 makes & tuning stats
  config.ts    # Economy constants, paint swatches & 6 comic sky palettes
  audio.ts     # Procedural Web Audio synthesizer
  save.ts      # localStorage persistence & schema migration
  ui.ts        # Comic UI panels, Garage, Settings & minimap
  styles.css   # Thick ink-bordered comic-panel styling
public/
  poster.webp  # Cover art
legacy/
  Daily-Driver.html  # Archived single-file WebGL1 build
```

## Local Development
```bash
npm install
npm run dev
```

## Production Build & Deploy
```bash
npm run build
npx vercel deploy --prod
```
