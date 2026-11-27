<#
    Regenerates the site icon set from the master artwork.

    Source : hotornot-favicon.jpg (project root, 512x512)
    Output : public/favicon.ico            - multi-resolution 16/32/48
             public/apple-touch-icon.png   - 180x180 (iOS home screen)
             public/icons/icon-16.png      - favicon fallback
             public/icons/icon-32.png
             public/icons/icon-48.png
             public/icons/icon-192.png     - PWA manifest
             public/icons/icon-512.png     - PWA manifest

    Run from the project root:  powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1

    Uses System.Drawing (ships with Windows), so it needs no npm dependencies.
    After running, rebuild so `out/` picks up the new files: npm run build
#>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$Source = 'hotornot-favicon.jpg'
if (-not (Test-Path $Source)) {
    throw "Master artwork '$Source' not found. Run this from the project root."
}

$source = [System.Drawing.Image]::FromFile((Resolve-Path $Source).Path)
New-Item -ItemType Directory -Force -Path 'public\icons' | Out-Null

function ConvertTo-SquarePng {
    param(
        [System.Drawing.Image]$Image,
        [int]$Size,
        [string]$Dest
    )
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $g.InterpolationMode  = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $g.DrawImage($Image, 0, 0, $Size, $Size)
    } finally {
        $g.Dispose()
    }
    $bmp.Save($Dest, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Output ("  {0,-32} {1,4}x{1,-4} {2,7} bytes" -f $Dest, $Size, (Get-Item $Dest).Length)
}

Write-Output "source: $Source ($($source.Width)x$($source.Height))"
Write-Output 'generating PNG icon set:'
ConvertTo-SquarePng -Image $source -Size 16  -Dest 'public\icons\icon-16.png'
ConvertTo-SquarePng -Image $source -Size 32  -Dest 'public\icons\icon-32.png'
ConvertTo-SquarePng -Image $source -Size 48  -Dest 'public\icons\icon-48.png'
ConvertTo-SquarePng -Image $source -Size 180 -Dest 'public\apple-touch-icon.png'
ConvertTo-SquarePng -Image $source -Size 192 -Dest 'public\icons\icon-192.png'
ConvertTo-SquarePng -Image $source -Size 512 -Dest 'public\icons\icon-512.png'
$source.Dispose()

Write-Output 'assembling multi-resolution favicon.ico:'
& node scripts/make-favicon-ico.mjs
if ($LASTEXITCODE -ne 0) { throw "favicon.ico assembly failed (exit $LASTEXITCODE)" }

Write-Output ''
Write-Output 'Done. Rebuild to ship them:  npm run build'
