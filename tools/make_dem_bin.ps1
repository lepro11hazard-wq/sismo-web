# Convert assets/terrain/dem.png (metres = R*256 + G) into assets/terrain/dem.bin:
# raw little-endian Uint16 heights in metres, 520 x 450, row by row from the north (top) row.
# The pages read dem.bin with fetch(), so browser canvas anti-fingerprinting noise cannot touch the heights.
# Run from the sismo-web folder (PowerShell):
#   powershell -ExecutionPolicy Bypass -File tools\make_dem_bin.ps1
Add-Type -AssemblyName System.Drawing
$src = Join-Path (Get-Location) 'assets\terrain\dem.png'
$dst = Join-Path (Get-Location) 'assets\terrain\dem.bin'
$bmp = New-Object System.Drawing.Bitmap $src
$w = $bmp.Width; $h = $bmp.Height
if ($w -ne 520 -or $h -ne 450) { throw "dem.png is ${w}x${h}, expected 520x450" }
$rect = New-Object System.Drawing.Rectangle 0, 0, $w, $h
$data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$buf = New-Object byte[] ($data.Stride * $h)
[System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $buf, 0, $buf.Length)
$bmp.UnlockBits($data); $bmp.Dispose()
$out = New-Object byte[] ($w * $h * 2)
$max = 0
for ($y = 0; $y -lt $h; $y++) {
  for ($x = 0; $x -lt $w; $x++) {
    $i = $y * $data.Stride + $x * 3          # pixels are stored B, G, R
    $m = [int]$buf[$i + 2] * 256 + [int]$buf[$i + 1]
    if ($m -gt $max) { $max = $m }
    $k = ($y * $w + $x) * 2
    $out[$k] = [byte]($m -band 255); $out[$k + 1] = [byte]($m -shr 8)   # little-endian
  }
}
[IO.File]::WriteAllBytes($dst, $out)
"dem.bin written: ${w}x${h}, $($out.Length) bytes, max height $max m"
