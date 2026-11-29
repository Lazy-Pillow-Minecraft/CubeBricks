# Pinned official release. Change version, commit and archive checksum together.
$Version = 'v1.26.60.5'
$Commit = '15701fa9c13923f12662984c32c124327e40e3d3'
$ArchiveSha256 = 'BDC08469A284052B513784E49191A0590CC4C1AEA019C40EA4159A4F51C021E5'
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$cache = Join-Path $repo 'tmp/particle-reference'
$target = Join-Path $repo 'src/assets/bedrock-particles'
New-Item -ItemType Directory -Path $cache,$target -Force | Out-Null
$source = "https://raw.githubusercontent.com/Mojang/bedrock-samples/$Commit"
$archive = Join-Path $cache 'min.zip'
if (!(Test-Path -LiteralPath $archive)) {
    Invoke-WebRequest -Uri "https://github.com/Mojang/bedrock-samples/releases/download/$Version/bedrock-samples-$Version-min.zip" -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $ArchiveSha256) { throw 'Official sample archive checksum mismatch.' }
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($entry in $zip.Entries) {
        $relative = $entry.FullName -replace '^.*?(?=resource_pack/)', ''
        if ($relative -notmatch '^resource_pack/(particles|entity)/[^/]+\.json$') { continue }
        $file = Join-Path $cache $relative
        New-Item -ItemType Directory -Path (Split-Path -Parent $file) -Force | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $file, $true)
    }
} finally { $zip.Dispose() }
$effects = @{}
$textures = @{}
Get-ChildItem -LiteralPath (Join-Path $cache 'resource_pack/particles') -Filter '*.json' | ForEach-Object {
    $data = Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json -AsHashtable
    $effects[$data.particle_effect.description.identifier] = $data
    $texture = $data.particle_effect.description.basic_render_parameters.texture
    if ($texture -and $texture -notlike 'atlas.*') { $textures[$texture] = "${texture}.png" }
}
$aliases = @{}
Get-ChildItem -LiteralPath (Join-Path $cache 'resource_pack/entity') -Filter '*.json' | ForEach-Object {
    $data = Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json -AsHashtable
    $description = $data['minecraft:client_entity'].description
    if ($description.particle_effects) { $aliases[$description.identifier] = $description.particle_effects }
}
$textures['atlas.items'] = 'textures/particle/pixel.png'
$textures['atlas.terrain'] = 'textures/particle/pixel.png'
$textures.Values | Sort-Object -Unique | ForEach-Object -Parallel {
    $texture = $_
    $file = Join-Path $using:target $texture
    New-Item -ItemType Directory -Path (Split-Path -Parent $file) -Force | Out-Null
    if (!(Test-Path -LiteralPath $file)) {
        for ($attempt = 0; $attempt -lt 3; $attempt++) {
            try { Invoke-WebRequest -Uri "$using:source/resource_pack/$texture" -OutFile $file -TimeoutSec 30; break }
            catch { if ($attempt -eq 2) { throw } }
        }
    }
} -ThrottleLimit 8
@{ version = $Version; commit = $Commit; effects = $effects; aliases = $aliases; textures = $textures } |
    ConvertTo-Json -Depth 100 -Compress | Set-Content -LiteralPath (Join-Path $target 'library.json') -Encoding utf8NoBOM
Invoke-WebRequest -Uri "$source/LICENSE.md" -OutFile (Join-Path $target 'LICENSE.md')
Write-Output "Imported $($effects.Count) official particle effects, $($textures.Count) textures, $($aliases.Count) entity alias tables."
