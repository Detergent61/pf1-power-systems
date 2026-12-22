$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
foreach ($profile in @('pf1-v11', 'pf1-v12')) {
    $source = if ($profile -eq 'pf1-v11') { $projectRoot } else { Join-Path $projectRoot 'compatibility/pf1-v12' }
    $manifest = Get-Content -LiteralPath (Join-Path $source 'module.json') -Raw | ConvertFrom-Json
    $archivePath = Join-Path $projectRoot "dist/$profile/pf1-power-systems-$($manifest.version)-$profile.zip"
    $archive = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        $fileCount = 0
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName.EndsWith('/')) { continue }
            $relative = $entry.FullName.Replace('\', '/')
            $expected = [System.IO.File]::ReadAllBytes((Join-Path $source $relative))
            $stream = $entry.Open()
            $memory = [System.IO.MemoryStream]::new()
            try { $stream.CopyTo($memory); $actual = $memory.ToArray() } finally { $stream.Dispose(); $memory.Dispose() }
            if ([Convert]::ToBase64String($actual) -ne [Convert]::ToBase64String($expected)) { throw "Archive content mismatch: $profile/$relative" }
            $fileCount++
        }
        if (-not $archive.GetEntry('module.json')) { throw 'Manifest must be at the archive root.' }
        Write-Output "$profile verified: $fileCount files match source."
    } finally { $archive.Dispose() }
}
