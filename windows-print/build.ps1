# Monta o ZapCakes Print para Windows com o compilador C# que já vem no Windows (.NET Framework 4.8).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $root 'bin'
New-Item -ItemType Directory -Force $out | Out-Null

# Ícone: impressora branca sobre verde (gerado na primeira vez)
$ico = Join-Path $root 'app.ico'
if (-not (Test-Path $ico)) {
  Add-Type -AssemblyName System.Drawing
  $bmp = New-Object System.Drawing.Bitmap 64, 64
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $green = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(22, 163, 74))
  $g.FillEllipse($green, 0, 0, 63, 63)
  $w = [System.Drawing.Brushes]::White
  $g.FillRectangle($w, 22, 12, 20, 10)
  $g.FillRectangle($w, 13, 24, 38, 18)
  $g.FillRectangle($w, 22, 38, 20, 14)
  $g.FillRectangle($green, 42, 28, 4, 4)
  $icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
  $fs = [System.IO.File]::Create($ico)
  $icon.Save($fs)
  $fs.Close()
}

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$src = (Get-ChildItem (Join-Path $root 'src') -Filter *.cs).FullName
& $csc /nologo /target:winexe /optimize+ /codepage:65001 /out:"$out\ZapCakesPrint.exe" /win32icon:"$ico" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:Microsoft.CSharp.dll /r:System.Core.dll $src
if ($LASTEXITCODE -ne 0) { throw "falha ao compilar" }
Get-Item "$out\ZapCakesPrint.exe" | ForEach-Object { "{0} ({1:N0} KB)" -f $_.FullName, ($_.Length / 1KB) }
