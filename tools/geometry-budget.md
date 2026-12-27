# Inspect native3 geometry budgets

Add `"reportTierBudgets": true` to the settings passed to `native3/independent.cjs --config`, or pass the boolean in the second argument to `native3/assemble.cjs`'s `build`. Inspect `report.json → layers → base / mid / hi → geometryBudget` in the output ZIP.

Each count covers one layer. The two Mid layers use the same geometry. The initial lamp reservation is an estimate deducted once from the reducer limits. Retries may tighten those limits. The final emitted cost includes lamp geometry already.

- `input` counts the prepared meshes before the reduction and cabin passes.
- `selected` counts the final sections before batching. Rows under `parts` aggregate by section ID and link. Generated or renamed sections can have zero input. Missing IDs share a null bucket per link. A disappearing ID alone does not prove lost geometry.
- `emitted` counts draw vertices and triangles without native index padding. `remaining` uses these counts against the full tier limit. `highestUtilization` compares fractions of each limit consumed. It cannot establish why a specific part was simplified.

This diagnostic only describes successful builds. It does not change limits, choose a reducer, or judge visual quality. Run `node --test tools/check-geometry-budget.cjs` for synthetic accounting checks.
