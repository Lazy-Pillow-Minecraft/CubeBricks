# UV records and batch texture remapping

[Documentation](README.en.md) · [简体中文](UV_REMAP.md) · [README](../README.md) · [User guide](USER_GUIDE.en.md)

## Automatic records

Generating a texture template creates a `.cbuv` file in the project's `uv_remaps/` directory. Batch UV moves, resizing, rotation, mirroring and texture-size changes that affect multiple face layouts also produce records. Single-face edits and no-op changes do not add files. Template generation is always recorded, including a completely new UV layout.

Records contain UV correspondence, texture dimensions and source identities, without duplicating model geometry, image pixels or layers. Changed, new and removed UVs are separate; partial remaps also retain unchanged faces needed by the output.

The corresponding history node has a fixed-size diamond. Right-click it and choose **Reveal .cbuv record in folder** to locate its file. Automatic diamonds coexist with custom node marks without replacing their names or colors.

The UV file is written with the history transaction, and retrying a request does not duplicate it. Undo, redo, branch deletion and history retention leave the reusable file intact. Both full-history and current-state `.cbmodel` exports carry UV records. Deleting the entire project also deletes its working directory and these files.

Filenames combine a history sequence and a unique ID. Reopening a snapshot-only archive can restart history numbering without overwriting any retained UV record.

## Home toolbox

1. Open **Toolbox → Batch UV Remap** below the model types in the home page's left sidebar. This is a separate draggable window with tools on the left and their content on the right; no model needs to be open.
2. Drop a `.cbuv` file into the toolbox, or choose it with the button. The tool displays change counts and creates an input group for each required original texture.
3. Select PNGs per group, or drop them onto the group or its old-UV preview. Drops append to the group. Drag filenames to reorder the list; use the cross to remove an input. With one source group, PNGs can also be dropped onto blank window space; multiple sources require a specific group.
4. Choose an output folder and start. Inputs are paired by list position. The longest list determines the number of batches; shorter lists repeat their final image.

For groups `A1, A2, A3` and `B1, B2`, the batches are `(A1,B1)`, `(A2,B2)` and `(A3,B2)`. Every source group needs at least one input. A merged-layout record combines its sources into the new layout. If a record has multiple target textures, each batch produces a PNG for each target.

Loading a record immediately shows old UV outlines on the left and new outlines on the right, without needing any PNGs. The old texture has one smooth corner-color field: red, yellow, blue and green clockwise from top-left. New outlines carry the colors of their original coordinates, including rotations and mirrors, making moved regions and orientation changes visible. New UVs without an old source use gray dashed outlines. Merged records list each original texture alongside the new target layouts. This preview only reads the record and does not modify files or images.

Background processing uses inverse nearest-neighbor sampling, preserving UV rotations, mirrors, old tiling and pixel alpha. New UV regions stay transparent. Logical UV sizes and actual PNG resolution are independent: variant scaling is relative to the original recorded image dimensions, and merged output uses the highest input scale. Each output is limited to 16384 pixels per side and 64 megapixels total.

Existing files are never overwritten; duplicate names gain a numeric suffix. Stopping preserves completed outputs. Original PNGs and open models are not modified.

## `.cbuv` format

Files are UTF-8 JSON with `format: "cubebricks-uv-remap"` and `version: 1`.

| Field | Meaning |
| --- | --- |
| `id` | Unique identity of this UV record |
| `projectUuid`, `projectName` | Originating project identity and name |
| `operationId`, `createdAt` | Operation type and timestamp |
| `history.sequence`, `history.parent` | Original history node and parent |
| `sourceTextures`, `targetTextures` | Identity, filename, logical UV `width/height`, actual `pixelWidth/pixelHeight` |
| `changes` | Face `key` and `before/after` mappings |
| `added` | Face key and `after`, without a source image region |
| `removed` | Face key and `before` |
| `unchanged` | Unchanged face mappings required by partial remaps |

Mappings include owner identity, generated Cube index, face name, texture identity, UV mode, rectangle, rotation and tiling state. `slots` contains four 2D coordinates in model-face order: origin, U endpoint, V endpoint and diagonal corner. Conversion follows these corner correspondences instead of merely copying rectangle bounds, retaining rotations and reversed UV axes. Ordinary UVs use logical texture units; old tiled mappings use the recorded physical image pixels and wrap when sampled.
