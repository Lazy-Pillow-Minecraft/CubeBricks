# Mojang Bedrock particle reference assets

Source: [Mojang/bedrock-samples, v1.26.60.5](https://github.com/Mojang/bedrock-samples/tree/v1.26.60.5).
Commit: `15701fa9c13923f12662984c32c124327e40e3d3`.

`library.json` contains 192 official particle definitions and 10 entity alias
tables. The texture table has 38 entries referring to 36 PNG files. Dynamic
`atlas.items` and `atlas.terrain` references use the official neutral pixel
texture because CB has no in-game texture atlas. Definitions are preserved;
these two substitutions are made in the resource table only.

The library and referenced textures total approximately 311 KiB. Source archives,
unrelated resource-pack assets and documentation HTML are not bundled.

These assets are Mojang's work, subject to the accompanying [LICENSE.md](LICENSE.md).
They are not covered by CB's code license. The particle runtime in `src/particles`
is CB's own implementation of the [official component specification](https://mojang.github.io/bedrock-samples/Particles.html).
It contains no Snowstorm or Blockbench particle-runtime code and is not a
decompilation of Minecraft's native engine.

Reproduce with PowerShell 7:

```powershell
./scripts/sync-bedrock-particles.ps1
```

The script pins the release/commit and verifies the official min archive's
SHA-256 before extraction:
`BDC08469A284052B513784E49191A0590CC4C1AEA019C40EA4159A4F51C021E5`.
