#Requires -Version 7.4
# Packs what `npx tauri build` left in target/release for Microsoft Store, which signs it.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path $PSScriptRoot
$tauri = Join-Path $root 'src-tauri'
$release = Join-Path $tauri 'target/release'
$layout = Join-Path $release 'msix'
$assets = Join-Path $layout 'Assets'
$version = (Get-Content "$tauri/tauri.conf.json" -Raw | ConvertFrom-Json).version
$sdk = Get-ChildItem "${env:ProgramFiles(x86)}/Windows Kits/10/bin/10.*/x64/makeappx.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1 -ExpandProperty DirectoryName

if (Test-Path $layout) { Remove-Item $layout -Recurse -Force }
New-Item $assets, "$layout/models" -ItemType Directory | Out-Null
Copy-Item "$release/stickypicky.exe", "$tauri/THIRD_PARTY_LICENSES.txt" $layout
Copy-Item "$tauri/models/u2netp.onnx" "$layout/models"
# The Store keeps the fourth number for itself.
(Get-Content "$tauri/msix/AppxManifest.xml" -Raw).Replace('Version="0.0.0.0"', "Version=`"$version.0`"") |
    Set-Content "$layout/AppxManifest.xml"

$images = @{
    'StoreLogo.scale-100' = 50; 'StoreLogo.scale-200' = 100; 'StoreLogo.scale-400' = 200
    'Square150x150Logo.scale-100' = 150; 'Square150x150Logo.scale-200' = 300
    'Square44x44Logo.scale-100' = 44; 'Square44x44Logo.scale-200' = 88
}
# Without these, Windows draws a plate behind the icon.
foreach ($size in 16, 24, 32, 48, 256) { $images["Square44x44Logo.targetsize-${size}_altform-unplated"] = $size }
$icons = Join-Path $release 'msix-icons'
$sizes = ($images.Values | Sort-Object -Unique) -join ','
Push-Location $root
try { npx tauri icon "$tauri/icons/icon.svg" --output $icons --png $sizes | Out-Null } finally { Pop-Location }
foreach ($name in $images.Keys) { Copy-Item "$icons/$($images[$name])x$($images[$name]).png" "$assets/$name.png" }

$config = Join-Path $release 'priconfig.xml'
& "$sdk/makepri.exe" createconfig /cf $config /dq en /o | Out-Null
# Everything in the one package: this part would leave the larger images for packages apart.
$xml = [xml](Get-Content $config -Raw)
$xml.resources.RemoveChild($xml.resources.packaging) | Out-Null
$xml.Save($config)
& "$sdk/makepri.exe" new /pr $layout /cf $config /mn "$layout/AppxManifest.xml" /of "$layout/resources.pri" /o | Out-Null
$package = Join-Path $release "bundle/msix/StickyPicky_${version}_x64.msix"
New-Item (Split-Path $package) -ItemType Directory -Force | Out-Null
& "$sdk/makeappx.exe" pack /d $layout /p $package /o | Out-Null
$package
