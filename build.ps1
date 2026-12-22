param([ValidateSet('all', 'pf1-v11', 'pf1-v12')][string]$Target = 'all')

$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $profiles = @{
        'pf1-v11' = $PSScriptRoot
        'pf1-v12' = Join-Path $PSScriptRoot 'compatibility/pf1-v12'
    }
    $targets = if ($Target -eq 'all') { @('pf1-v11', 'pf1-v12') } else { @($Target) }
    foreach ($profile in $targets) {
        $source = $profiles[$profile]
        $manifest = Get-Content -LiteralPath (Join-Path $source 'module.json') -Raw | ConvertFrom-Json
        $output = Join-Path $PSScriptRoot "dist/$profile"
        New-Item -ItemType Directory -Path $output -Force | Out-Null
        $archive = Join-Path $output "pf1-power-systems-$($manifest.version)-$profile.zip"
        Push-Location $source
        try {
            Compress-Archive -Path @('module.json', 'scripts', 'templates', 'styles', 'lang', 'README.md') -DestinationPath $archive -Force
            Copy-Item -LiteralPath 'module.json' -Destination (Join-Path $output 'module.json') -Force
        } finally { Pop-Location }
        Write-Output "Created $archive"
    }
} finally {
    Pop-Location
}
