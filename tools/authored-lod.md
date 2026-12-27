# Authored exterior panels

Use `--lod-panels` with the standalone compiler to keep a manually modelled exterior panel in one or more detail levels. Run from the source checkout with Node.js 24.

```sh
node native3/independent.cjs --input car.glb --id my_car --config settings.json --lod-panels panels.json --out car.zip
```

Start with an ordinary build of the source vehicle. Find the exact source part ID in `report.json` under `assignments`. Export the replacement from your modelling tool in the same rest pose as the source panel. OASIS expects native vehicle coordinates in metres. The engine's `vehicle({ bytes }, spec)` exposes the original part's transformed `positions`, `normals` and `indices` for reference.

The manifest contains a `version` of `1`, the lowercase `sourceSha256` of the original GLB and a `panels` array. Each panel entry contains the following fields.

| Field | Contents |
| --- | --- |
| `level` | `base`, `mid` or `hi`. Mid uses the same mesh in its two native drawing layers. |
| `id` | The exact source primitive ID, such as `n7p0`. Use each ID at most once per level. |
| `positions` | Flat XYZ values in native vehicle coordinates. |
| `normals` | Flat XYZ vectors in the same basis, one per vertex. |
| `indices` | Zero-based triangle indices in authored winding order. |
| `uv` | Flat UV pairs, one per vertex, for a textured source-atlas panel. Use the original source UV domain, including the source texture transform. The compiler maps these coordinates to the existing tile. Omit this field for untextured panels and constant atlas tiles. |

The option accepts opaque rigid exterior panels bound to the chassis. It rejects generated shell or door-edge parts, glass, lamps, wheels, interior finishes and other special surfaces. The original source GLB, placement, material assignment, rig and collision supply the build. Save the manifest with your source if you want to reproduce the authored geometry later.

OASIS first completes normal tier reduction and surface preparation. It then replaces the requested drawing geometry and checks the assembled face and vertex totals against the existing tier budgets. If a replacement exceeds the remaining budget, the build stops. Check `report.json` for `authoredLodSource` and for the accepted part IDs and counts under `layers.<level>.authoredPanels`. Use the [Native LOD report](check-lod.md) and a visual comparison to check for seams and gaps between the new panel and the surrounding body.

Programmatic callers can pass the same manifest as `build({ bytes, lodPanels }, spec)` from `native3/assemble.cjs`. The desktop and web project editors use their normal build workflow.

Run the self-contained compiler check with `node --test tools/check-authored-lod.cjs`. It generates an original test car in memory and verifies the CLI output without game files.
