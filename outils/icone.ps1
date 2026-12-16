# Dessine l'icône Issuru (drone vu de dessus, charte Ašru : noir, orange, blanc) → outils\icone.ico + icone-256.png
# Usage : powershell -NoProfile -File D:\Issuru\outils\icone.ps1
Add-Type -AssemblyName System.Drawing
$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
$orange = [System.Drawing.Color]::FromArgb(255, 255, 106, 0)
$noir = [System.Drawing.Color]::FromArgb(255, 14, 14, 16)
$blanc = [System.Drawing.Color]::FromArgb(255, 245, 245, 245)

function Dessiner([int]$t) {
  $b = New-Object System.Drawing.Bitmap $t, $t
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  # fond : carré arrondi noir
  $r = [single]($t * 0.22); $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0, 0, $r, $r, 180, 90); $p.AddArc($t - $r - 1, 0, $r, $r, 270, 90)
  $p.AddArc($t - $r - 1, $t - $r - 1, $r, $r, 0, 90); $p.AddArc(0, $t - $r - 1, $r, $r, 90, 90); $p.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush $noir), $p)
  # bras en X
  $c = $t / 2; $d = $t * 0.27
  $bras = New-Object System.Drawing.Pen $blanc, ([single][Math]::Max(1.5, $t * 0.07))
  $bras.StartCap = 'Round'; $bras.EndCap = 'Round'
  $g.DrawLine($bras, [single]($c - $d), [single]($c - $d), [single]($c + $d), [single]($c + $d))
  $g.DrawLine($bras, [single]($c - $d), [single]($c + $d), [single]($c + $d), [single]($c - $d))
  # 4 hélices orange (anneaux)
  $h = $t * 0.17; $anneau = New-Object System.Drawing.Pen $orange, ([single][Math]::Max(1.5, $t * 0.055))
  foreach ($sx in -1, 1) { foreach ($sy in -1, 1) {
    $g.DrawEllipse($anneau, [single]($c + $sx * $d - $h), [single]($c + $sy * $d - $h), [single](2 * $h), [single](2 * $h))
  } }
  # corps : losange orange (l'avant vers le haut)
  $k = $t * 0.11
  $pts = @((New-Object System.Drawing.PointF ([single]$c), ([single]($c - $k * 1.3))),
           (New-Object System.Drawing.PointF ([single]($c + $k)), ([single]$c)),
           (New-Object System.Drawing.PointF ([single]$c), ([single]($c + $k))),
           (New-Object System.Drawing.PointF ([single]($c - $k)), ([single]$c)))
  $g.FillPolygon((New-Object System.Drawing.SolidBrush $orange), $pts)
  $g.Dispose(); return $b
}

# ICO avec images PNG dedans (Windows Vista et plus)
$tailles = 256, 64, 48, 32, 16
$pngs = foreach ($t in $tailles) { $bm = Dessiner $t; $ms = New-Object System.IO.MemoryStream; $bm.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); if ($t -eq 256) { $bm.Save((Join-Path $ici 'icone-256.png')) }; $bm.Dispose(); , $ms.ToArray() }
$out = New-Object System.IO.MemoryStream; $w = New-Object System.IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$tailles.Count)
$decalage = 6 + 16 * $tailles.Count
for ($i = 0; $i -lt $tailles.Count; $i++) {
  $t = $tailles[$i]; $o = if ($t -ge 256) { 0 } else { $t }
  $w.Write([byte]$o); $w.Write([byte]$o); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$decalage)
  $decalage += $pngs[$i].Length
}
foreach ($d in $pngs) { $w.Write($d) }
[System.IO.File]::WriteAllBytes((Join-Path $ici 'icone.ico'), $out.ToArray())
"icone.ico : $($out.Length) octets"
