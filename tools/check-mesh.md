# Check mesh fidelity after a rebuild

Run `node tools/check-mesh.cjs candidate.zip [reference.zip]` on trusted standalone builds. The optional reference must have the same model ID. Both inputs use the ZIP reader from `check-lod.cjs`. The command prints JSON and does not replace either input. A difference is a finding for inspection. Invalid input returns a nonzero exit code.

Each of the four layers reports its rig signature and draw slots. The optional comparison lists changes by layer and zero-based slot. Draws correspond by order only. Reordering draws, faces or corners can produce many differences.

- Boundary edges occur once, non-manifold edges more than twice. Same-direction edges have two faces with inconsistent winding. Duplicate counts include reversed copies. These are per-draw index tests. Seams, separate shells and intentionally open surfaces can all contribute. No position welding is performed.
- The native decoder removes repeated-index padding. Remaining triangles with exactly zero area are counted separately and excluded from edge and duplicate counts.
- Ordered triangle corners are compared using decoded rest positions and stored bytes for channels 2, 3, 4, 8 and 14, including format and width. A null stream is absent. Byte equality makes no assertion about shader interpretation. The rig covers bone names, parents and local transforms.
- Reindexing can preserve all corner attributes while changing edge counts. This is useful when checking atlas compaction. For distance across differently triangulated layers use [the LOD report](check-lod.md).

Run `node --test tools/verify-mesh.cjs` for the synthetic checks.
