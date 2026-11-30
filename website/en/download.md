---
title: Download CubeBricks
description: Download the CubeBricks 0.2.4 Beta installer for Windows x64, check its SHA256 and find release notes.
---

# Download CubeBricks

The current installer targets **Windows x64**. Installed builds do not require Node.js or development dependencies.

<DownloadPanel />

## First launch

1. Download the installer and run the setup wizard.
2. Choose the model format that matches your target.
3. Start a project or import an existing `.bbmodel`.
4. Keep a `.cbmodel` copy as the editable project, then export the model and textures for delivery.

[Getting started](/en/guide/)

## Included in this rebuild

- Reused nested modifier evaluations during transform drags in Java formats.
- Geometry-only bounds checks, without allocating complete model objects and UV data.
- Painting symmetry anchors no longer rebuild the model; the fixed Java limit guide no longer validates the whole project on each redraw.
- Restored text and arrows in auto-width pickers while retaining fixed widths and scrolling overflow.

[Release history](/en/changelog)

## Previous releases and source

[GitHub Releases](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases) contains release notes and download assets. Existing `beta` URLs remain available; the version release contains this installer and its checksums.

GitHub's automatically generated Source code archives contain source, not a Windows installer. No ready-to-install macOS or Linux build is currently published.
