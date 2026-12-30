# Daily Driver — Solara Bay

A self-contained 3D open-world coastal driving game running in a single HTML file with a custom zero-dependency WebGL1 GLSL shader engine, stylized Art Deco sunset visuals, asymmetric coastal city map, 950 vehicles, police pursuit AI, story contracts, taxi/patrol jobs, and synthesized audio & voices.

**Play Live:** https://daily-driver-ebon.vercel.app

## Highlights
- **Asymmetric Coastal City (`Solara Bay`)**: 39-node, 68-segment connected road graph with curved oceanfront **Solara Corniche**, **Solara Diagonal**, **Grand Roundabout**, park lagoon, golden sandy beach, Marina Pier, and Solara Lighthouse.
- **Custom WebGL1 GLSL Shaders**: Procedural noise, normal mapping, roughness map, ground-contact ambient occlusion, 3×3 PCF soft directional shadows, subsurface scattering (palm fronds/sand/clouds), live planar reflection FBO (ocean, lagoon, wet road puddles), dual-layer water caustics, Schlick Fresnel rim lighting, volumetric height fog with Mie scattering, emissive blue accents, Gaussian bloom, and ACES filmic tone mapping.
- **Iconic Stylized Art Direction**: Violet→magenta→coral→gold sunset sky with striped retro sun, Art Deco indigo/plum/teal/coral architecture, warm amber windows, velvet-indigo asphalt, and vibrant cars.
- **Full Open-World Gameplay**:
  - **950 vehicles** across **19 dealerships** with favorites, sorting, paint swatches, 3-tier tuning, 30s test drive, and repair system.
  - **4 races (+ duels)**, **8 taxi fares**, **police patrol duty**, and **12 story contracts** with cel-shaded cutscenes and synthesized voice syllables.
  - **5-star pursuit AI** routing via Dijkstra over the road graph.
  - **Controls**: `W A S D` / Arrows, `Space` handbrake, `Shift` sport, `C` camera, `E` garage, `T` weather, `Tab` map, `J` jobs, `G` events, plus Gamepad API and touch button/slider support.
  - **Settings**: Shader presets (`Ultra`/`High`/`Balanced`/`Classic`), `Chaos mode` toggle, independent volume sliders (`Master`/`Engine`/`SFX`/`Voices`), and auto-weather/seasons.

## Local Development
No build step or server required — just double-click `Daily-Driver.html` in any modern browser, or serve locally:
```bash
npx serve .
```

## Deploy to Vercel
```bash
npx vercel deploy --prod
```
`vercel.json` automatically rewrites `/` to `/Daily-Driver.html`.
