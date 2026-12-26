# Native LOD report

After building a standalone OASIS ZIP, run the report from the source checkout.

```sh
node tools/check-lod.cjs my-build.zip
node tools/check-lod.cjs my-build.zip --samples 512 > lod.json
node --test tests/check-lod.test.cjs
```

The command reads the three uncompressed native RSC8 models inside one build ZIP and prints JSON to stdout. The report includes each native model's SHA-256 and measurements for Base, the two Mid layers in native order, and Hi.

For each pair of layers, the report groups faces by their decoded bone. It compares both directions because a missing strip can be close to the rest of the high-detail layer in one direction while leaving a larger gap in the other. Each direction samples the corners and centroid of a deterministic selection of source triangles. The distance is the closest point on an eligible target **triangle**, including its interior. The search considers the full target surface for that bone. The report includes the sampled maximum, 95th percentile and RMS in millimetres, alongside a maximum-error witness with the source point and the two native draw and triangle indices. Indices are zero-based. Face indices are in the native reader's decoded order after dropping repeated-index padding.

Check the layer summary and comparison states before interpreting a number.

- `indexPadding` counts repeated-index native padding removed by the reader. `zeroArea` counts distinct-index faces found collinear when positions can be decoded.
- `unknown` counts excluded faces with unsupported joint encoding, mixed corner joints or a joint outside the decoded rig. An unmatched bone reports `unknown-on-other-layer` when unresolved faces in that layer could hide its geometry. A matched pair in any such layer reports `known-subsets`.
- `missing-on-other-layer` means a decoded bone has nondegenerate geometry in just one layer and there are no unresolved joint assignments in the other layer. The report does not decide whether the omission was intended.
- `rig-mismatch` means decoded bone order, parent links or local rest poses differ between the layer inputs. The report withholds their distances.
- `target-face-limit` means the target exceeds the per-bone search limit. `budget-exhausted` means the pair's remaining search work could not finish a direction. A partial search emits sample counts only.

The default is 128 point samples per bone per direction. The allowed range is 4 to 2048, with four points per sampled triangle. The percentiles weight points equally, so tessellation density and duplicated vertices can influence the statistics. Increasing the count can reveal smaller omitted patches. The sampled maximum can be below the actual maximum. Coincident pieces sharing one bone can mask gaps. Colors, materials, occlusion, rig motion and in-game switching distances require other measurements.

A successful exit means the report was produced. The command has no pass/fail threshold for vehicle quality. Input errors use a nonzero exit status and print a message on stderr.
