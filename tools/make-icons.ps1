# アプリのアイコン（PNG）を作る。Windows に入っている .NET（System.Drawing）だけで描く
#   powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
# 緑の卓の上に、赤い「中」の牌を1枚。icons\ に 512 / 192 / 180（iPhone 用）/ 32（favicon）を出す
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot '..\icons'
New-Item -ItemType Directory -Force $out | Out-Null

function RoundRect([System.Drawing.Drawing2D.GraphicsPath]$p, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
}

function Draw-Icon([int]$S, [string]$file, [bool]$rounded) {
  $bmp = New-Object System.Drawing.Bitmap $S, $S
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear([System.Drawing.Color]::Transparent)

  # 卓（緑）。iPhone・Android は自分で角を丸めるので、大きいアイコンは四角いまま塗る
  $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
  if ($rounded) { RoundRect $bg 0 0 $S $S ($S * 0.2) } else { $bg.AddRectangle((New-Object System.Drawing.RectangleF 0, 0, $S, $S)) }
  $bgBrush = New-Object System.Drawing.Drawing2D.PathGradientBrush $bg
  $bgBrush.CenterColor = [System.Drawing.Color]::FromArgb(255, 0x2a, 0x8a, 0x60)
  $bgBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(255, 0x13, 0x4a, 0x34))
  $g.FillPath($bgBrush, $bg)

  # 牌：本体・下の厚み・ふち
  $tw = $S * 0.58; $th = $S * 0.72
  $tx = ($S - $tw) / 2; $ty = ($S - $th) / 2 - $S * 0.03
  $r = $tw * 0.13
  $depth = $S * 0.06
  $side = New-Object System.Drawing.Drawing2D.GraphicsPath
  RoundRect $side $tx ($ty + $depth) $tw $th $r
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0xc9, 0xa4, 0x4c))), $side)
  $face = New-Object System.Drawing.Drawing2D.GraphicsPath
  RoundRect $face $tx $ty $tw $th $r
  $faceBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.RectangleF $tx, $ty, $tw, $th), ([System.Drawing.Color]::FromArgb(255, 0xff, 0xfd, 0xf5)), ([System.Drawing.Color]::FromArgb(255, 0xea, 0xe0, 0xc6)), 90
  $g.FillPath($faceBrush, $face)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 0x9c, 0x8f, 0x70)), ([Math]::Max(1, $S * 0.008))
  $g.DrawPath($pen, $face)

  # 赤い「中」
  $fontName = 'Yu Mincho'
  $font = New-Object System.Drawing.Font $fontName, ($th * 0.66), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
  $red = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0xc6, 0x28, 0x28))
  # 字の形を線にして、ふちを同じ赤でなぞって太くする（小さいアイコンでも見えるように）
  $tp = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tp.AddString([string][char]0x4E2D, $font.FontFamily, [int][System.Drawing.FontStyle]::Bold, $font.Size, (New-Object System.Drawing.RectangleF $tx, ($ty + $th * 0.13), $tw, $th), $sf)
  $g.FillPath($red, $tp)
  $rp = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 0xc6, 0x28, 0x28)), ($S * 0.022)
  $rp.LineJoin = 'Round'
  $g.DrawPath($rp, $tp)

  $g.Dispose()
  $bmp.Save((Join-Path $out $file), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

Draw-Icon 512 'icon-512.png' $false
Draw-Icon 192 'icon-192.png' $false
Draw-Icon 180 'apple-touch-icon.png' $false
Draw-Icon 32 'favicon-32.png' $true
Get-ChildItem $out | Select-Object Name, Length
