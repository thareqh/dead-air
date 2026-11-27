# Renders the in-world paper textures (notes, the brass plaque, tape box labels, fuse labels,
# the opening cinematic's clipping, envelope, cassette label and gate sign, and the level dressing:
# door signs, the evacuation plan and the writing on the walls)
# from src/data/story.json into public/assets/textures/paper/.
# Run (from the project root): powershell -ExecutionPolicy Bypass -File tools/textures/make_paper.ps1
#
# Uses System.Drawing with fonts installed on Windows (Ink Free, Segoe Print, Courier New,
# Georgia, Arial Narrow). The output images ship with the game; the fonts do not.
param([string]$Root = (Resolve-Path "$PSScriptRoot\..\..").Path)
Add-Type -AssemblyName System.Drawing
$story = Get-Content -Raw -Encoding UTF8 "$Root\src\data\story.json" | ConvertFrom-Json
$out = "$Root\public\assets\textures\paper"
New-Item -ItemType Directory -Force $out | Out-Null
$rng = New-Object System.Random 1987

function Col([string]$hex, [int]$a = 255) {
  $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
  return [System.Drawing.Color]::FromArgb($a, $c.R, $c.G, $c.B)
}

function Save-Jpeg($bmp, [string]$path, [int]$q = 88) {
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$q)
  $bmp.Save($path, $codec, $ep)
}

# Aged paper: base tone, fibre speckle, soft stains, a coffee ring, darkened edges, a fold.
function New-Paper([int]$w, [int]$h, [string]$tone = '#d6caa9', [bool]$fold = $true) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear((Col $tone))
  for ($i = 0; $i -lt ($w * $h / 90); $i++) {
    $a = $rng.Next(6, 26)
    $shade = if ($rng.NextDouble() -lt 0.5) { Col '#5a4a30' $a } else { Col '#ffffff' $a }
    $b = New-Object System.Drawing.SolidBrush $shade
    $s = $rng.Next(1, 4)
    $g.FillEllipse($b, $rng.Next(0, $w), $rng.Next(0, $h), $s, $s)
    $b.Dispose()
  }
  for ($i = 0; $i -lt 5; $i++) {
    $sw = $rng.Next([int]($w * 0.15), [int]($w * 0.5)); $sh = [int]($sw * (0.6 + $rng.NextDouble() * 0.6))
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddEllipse($rng.Next(-60, $w - 40), $rng.Next(-60, $h - 40), $sw, $sh)
    $pb = New-Object System.Drawing.Drawing2D.PathGradientBrush $path
    $pb.CenterColor = Col '#8a6a3a' $rng.Next(18, 46)
    $pb.SurroundColors = @((Col '#8a6a3a' 0))
    $g.FillPath($pb, $path); $pb.Dispose(); $path.Dispose()
  }
  if ($rng.NextDouble() -lt 0.7) {
    $r = $rng.Next([int]($w * 0.12), [int]($w * 0.2)); $cx = $rng.Next($r, $w - $r); $cy = $rng.Next($r, $h - $r)
    $pen = New-Object System.Drawing.Pen (Col '#6b4a22' 70), 4
    $g.DrawArc($pen, $cx - $r, $cy - $r, 2 * $r, 2 * $r, $rng.Next(0, 90), 250); $pen.Dispose()
  }
  $edge = [int]([Math]::Min($w, $h) * 0.12)
  foreach ($side in 0..3) {
    $rect = switch ($side) { 0 { New-Object System.Drawing.Rectangle 0, 0, $w, $edge } 1 { New-Object System.Drawing.Rectangle 0, ($h - $edge), $w, $edge } 2 { New-Object System.Drawing.Rectangle 0, 0, $edge, $h } 3 { New-Object System.Drawing.Rectangle ($w - $edge), 0, $edge, $h } }
    $mode = switch ($side) { 0 { 'Vertical' } 1 { 'Vertical' } 2 { 'Horizontal' } 3 { 'Horizontal' } }
    $c1 = Col '#5a4320' 70; $c2 = Col '#5a4320' 0
    if ($side -eq 1 -or $side -eq 3) { $t = $c1; $c1 = $c2; $c2 = $t }
    $lb = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, $c1, $c2, ([System.Drawing.Drawing2D.LinearGradientMode]::$mode)
    $g.FillRectangle($lb, $rect); $lb.Dispose()
  }
  if ($fold) {
    $y = [int]($h * (0.48 + $rng.NextDouble() * 0.04))
    $g.DrawLine((New-Object System.Drawing.Pen (Col '#000000' 28), 2), 0, $y, $w, $y + $rng.Next(-6, 6))
    $g.DrawLine((New-Object System.Drawing.Pen (Col '#ffffff' 40), 1), 0, $y + 2, $w, $y + 2)
  }
  return @($bmp, $g)
}

# Handwriting: each line wobbles a little in angle and position, ink varies slightly.
function Write-Hand($g, [string]$text, [string]$font, [float]$size, [string]$ink, [int]$x, [int]$y, [int]$maxW, [float]$lineH) {
  $f = New-Object System.Drawing.Font $font, $size, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $lines = New-Object System.Collections.ArrayList
  foreach ($para in ($text -split "`n")) {
    if ($para.Trim() -eq '') { [void]$lines.Add(''); continue }
    $cur = ''
    foreach ($word in ($para -split ' ')) {
      $try = if ($cur) { "$cur $word" } else { $word }
      if ($g.MeasureString($try, $f).Width -gt $maxW -and $cur) { [void]$lines.Add($cur); $cur = $word } else { $cur = $try }
    }
    [void]$lines.Add($cur)
  }
  $yy = $y
  foreach ($line in $lines) {
    if ($line -ne '') {
      $state = $g.Save()
      $g.TranslateTransform($x + $rng.Next(-4, 5), $yy + $rng.Next(-2, 3))
      $g.RotateTransform([float](($rng.NextDouble() - 0.5) * 1.6))
      $b = New-Object System.Drawing.SolidBrush (Col $ink $rng.Next(200, 246))
      $g.DrawString($line, $f, $b, 0, 0); $b.Dispose()
      $g.Restore($state)
    }
    $yy += $lineH
  }
  $f.Dispose()
}

# Typewriter: character by character, with uneven ink and slight misalignment.
function Write-Typed($g, [string]$text, [float]$size, [int]$x, [int]$y, [float]$lineH, [int]$maxChars) {
  $f = New-Object System.Drawing.Font 'Courier New', $size, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $adv = $g.MeasureString('MM', $f).Width - $g.MeasureString('M', $f).Width
  $yy = $y
  foreach ($para in ($text -split "`n")) {
    $words = $para -split ' '; $line = ''
    $flush = {
      param($l)
      $xx = $x
      foreach ($ch in $l.ToCharArray()) {
        $b = New-Object System.Drawing.SolidBrush (Col '#1a1a1a' $rng.Next(120, 236))
        $g.DrawString([string]$ch, $f, $b, $xx, $yy + $rng.Next(-1, 2)); $b.Dispose(); $xx += $adv
      }
    }
    foreach ($word in $words) {
      if (($line.Length + $word.Length + 1) -gt $maxChars -and $line) { & $flush $line; $yy += $lineH; $line = $word } else { $line = if ($line) { "$line $word" } else { $word } }
    }
    & $flush $line; $yy += $lineH
  }
  $f.Dispose()
}

$count = 0
foreach ($prop in $story.notes.PSObject.Properties) {
  $id = $prop.Name; $note = $prop.Value; $page = $note.page
  if (-not $page) { continue }
  $w = [int]$page.size[0]; $h = [int]$page.size[1]
  switch ($page.style) {
    'ledger' {
      $p = New-Paper $w $h '#d9ceb0' $false; $bmp = $p[0]; $g = $p[1]
      $rowH = 64; $top = 70
      $cols = @(0, 170, 420, 790, $w)
      $hdr = New-Object System.Drawing.Font 'Arial Narrow', 22, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
      $g.DrawString(('HALDEN RIDGE MONITORING STATION  ' + [char]0x2014 + '  VISITOR REGISTER'), $hdr, (New-Object System.Drawing.SolidBrush (Col '#3b3a5a' 220)), 24, 22)
      $blue = New-Object System.Drawing.Pen (Col '#5671a8' 120), 2; $red = New-Object System.Drawing.Pen (Col '#a84a4a' 140), 2
      for ($r = 0; $r -le $page.rows.Count; $r++) { $g.DrawLine($blue, 0, $top + $r * $rowH, $w, $top + $r * $rowH) }
      foreach ($c in $cols[1..3]) { $g.DrawLine($red, $c, $top, $c, $h) }
      for ($r = 0; $r -lt $page.rows.Count; $r++) {
        $row = $page.rows[$r]
        for ($c = 0; $c -lt 4; $c++) {
          $txt = [string]$row[$c]; if (-not $txt) { continue }
          if ($r -eq 0) { $g.DrawString($txt, $hdr, (New-Object System.Drawing.SolidBrush (Col '#3b3a5a' 230)), $cols[$c] + 10, $top + 20) }
          elseif ($txt -eq 'who is this') { Write-Hand $g $txt 'Segoe Script' 40 '#55524c' ($cols[$c] + 30) ($top + $r * $rowH + 8) 600 50 }
          else {
            $font = if ($c -eq 3) { 'Segoe Script' } else { 'Ink Free' }
            Write-Hand $g $txt $font 30 '#1d2650' ($cols[$c] + 10) ($top + $r * $rowH + 14) ($cols[$c + 1] - $cols[$c] - 16) 40
          }
        }
      }
    }
    'notebook' {
      $p = New-Paper $w $h '#dcd3b8' $true; $bmp = $p[0]; $g = $p[1]
      $blue = New-Object System.Drawing.Pen (Col '#6f8fc0' 110), 2
      for ($yy = 110; $yy -lt $h; $yy += 46) { $g.DrawLine($blue, 0, $yy, $w, $yy) }
      $g.DrawLine((New-Object System.Drawing.Pen (Col '#c05050' 130), 2), 70, 0, 70, $h)
      # torn top edge
      $tear = New-Object System.Drawing.SolidBrush (Col '#000000' 0)
      for ($xx = 0; $xx -lt $w; $xx += 6) { $g.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#8a7650' 60)), $xx, 0, 6, $rng.Next(2, 12)) }
      Write-Hand $g $note.body $page.font 33 $page.ink 86 74 ($w - 120) 46
      # a strip of yellowed tape across the top
      $g.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#e8d890' 120)), [int]($w * 0.3), -6, [int]($w * 0.4), 54)
    }
    'diagram' {
      # a printed drainage drawing: four valve wheels below, four outlets above, pipes between that cross
      $p = New-Paper $w $h '#d9d7cc' $false; $bmp = $p[0]; $g = $p[1]
      $ink = Col '#24305a' 230
      $inkB = New-Object System.Drawing.SolidBrush $ink
      $hdr = New-Object System.Drawing.Font 'Arial Narrow', 26, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
      $g.DrawString(('SUBLEVEL DRAINAGE  ' + [char]0x2014 + '  PUMP VALVES  (DWG 61/14)'), $hdr, $inkB, 30, 18)
      $g.DrawRectangle((New-Object System.Drawing.Pen $ink, 3), 14, 10, $w - 28, $h - 20)
      $xs = @(190, 400, 610, 820)
      $lf = New-Object System.Drawing.Font 'Arial Narrow', 30, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
      for ($i = 0; $i -lt 4; $i++) {
        $lab = [string]$page.labels[$i]
        $tw = $g.MeasureString($lab, $lf).Width
        $g.DrawRectangle((New-Object System.Drawing.Pen $ink, 3), $xs[$i] - 80, 70, 160, 50)
        $g.DrawString($lab, $lf, $inkB, $xs[$i] - $tw / 2, 78)
      }
      $levels = @(540, 460, 380, 300)
      $pipe = New-Object System.Drawing.Pen $ink, 8
      for ($i = 0; $i -lt 4; $i++) {
        $wx = $xs[$i] - 20; $tx = $xs[[int]$page.route[$i]] + 20; $yl = $levels[$i]
        $g.DrawLine($pipe, $wx, 600, $wx, $yl); $g.DrawLine($pipe, $wx - 4, $yl, $tx + 4, $yl); $g.DrawLine($pipe, $tx, $yl, $tx, 120)
        $cx = $xs[$i]
        $g.DrawEllipse((New-Object System.Drawing.Pen $ink, 6), $cx - 40, 596, 80, 80)
        $g.DrawLine((New-Object System.Drawing.Pen $ink, 3), $cx - 40, 636, $cx + 40, 636); $g.DrawLine((New-Object System.Drawing.Pen $ink, 3), $cx, 596, $cx, 676)
        $g.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#efe9d6')), $cx + 46, 620, 44, 40)
        $g.DrawRectangle((New-Object System.Drawing.Pen $ink, 2), $cx + 46, 620, 44, 40)
        $g.DrawString([string]$page.plates[$i], $lf, $inkB, $cx + 55, 622)
      }
      # grease pencil over the print
      Write-Hand $g 'OUTFLOW 1st, then SUMP, then PRIME, then shut INTAKE' 'Ink Free' 34 '#a3261a' 40 712 ($w - 80) 44
      Write-Hand $g 'trace each pipe to its wheel with your finger. the number plates are WRONG.  I.M.' 'Ink Free' 30 '#a3261a' 40 790 ($w - 80) 40
      $red = New-Object System.Drawing.Pen (Col '#a3261a' 190), 5
      $g.DrawEllipse($red, $xs[0] - 92, 62, 184, 66)
    }
    'slip' {
      $p = New-Paper $w $h $page.paper $false; $bmp = $p[0]; $g = $p[1]
      Write-Hand $g $note.body $page.font 31 $page.ink 34 30 ($w - 60) 42
    }
    'plaque' {
      $bmp = New-Object System.Drawing.Bitmap $w, $h; $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
      $rect = New-Object System.Drawing.Rectangle 0, 0, $w, $h
      $lb = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, (Col '#c9a45c'), (Col '#7d6232'), 60
      $g.FillRectangle($lb, $rect)
      for ($i = 0; $i -lt 1800; $i++) { $g.DrawLine((New-Object System.Drawing.Pen (Col '#ffffff' $rng.Next(4, 18)), 1), 0, $rng.Next(0, $h), $w, $rng.Next(0, $h)) }
      for ($i = 0; $i -lt 14; $i++) {
        $path = New-Object System.Drawing.Drawing2D.GraphicsPath; $s = $rng.Next(60, 220)
        $path.AddEllipse($rng.Next(-40, $w), $rng.Next(-40, $h), $s, [int]($s * 0.7))
        $pb = New-Object System.Drawing.Drawing2D.PathGradientBrush $path; $pb.CenterColor = Col '#2c3a22' $rng.Next(30, 80); $pb.SurroundColors = @((Col '#2c3a22' 0))
        $g.FillPath($pb, $path)
      }
      $g.DrawRectangle((New-Object System.Drawing.Pen (Col '#3a2a10' 200), 8), 22, 22, $w - 44, $h - 44)
      $lines = $note.body -split "`n"
      $yy = 70
      foreach ($l in $lines) {
        if ($l -eq '') { $yy += 34; continue }
        $sz = if ($yy -lt 140) { 46 } else { 40 }
        $f = New-Object System.Drawing.Font 'Georgia', $sz, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
        $tw = $g.MeasureString($l.ToUpper(), $f).Width
        $g.DrawString($l.ToUpper(), $f, (New-Object System.Drawing.SolidBrush (Col '#fff2c8' 70)), ($w - $tw) / 2 + 2, $yy + 2)
        $g.DrawString($l.ToUpper(), $f, (New-Object System.Drawing.SolidBrush (Col '#2a1c08' 235)), ($w - $tw) / 2, $yy)
        $yy += $sz + 22
      }
    }
  }
  Save-Jpeg $bmp "$out\$id.jpg"
  $g.Dispose(); $bmp.Dispose(); $count++
}

foreach ($prop in $story.labels.PSObject.Properties) {
  $id = $prop.Name; $lab = $prop.Value
  if ($id.StartsWith('tape_')) {
    # top of a quarter-inch tape box: printed form, filled in by hand
    $p = New-Paper 512 512 '#b89d74' $false; $bmp = $p[0]; $g = $p[1]
    $g.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#e2dac4' 235)), 60, 150, 392, 230)
    $pen = New-Object System.Drawing.Pen (Col '#2d3550' 200), 2
    $g.DrawRectangle($pen, 60, 150, 392, 230)
    $pf = New-Object System.Drawing.Font 'Arial Narrow', 18, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $pb = New-Object System.Drawing.SolidBrush (Col '#2d3550' 230)
    $g.DrawString('N.B.S.A.  HALDEN RIDGE', $pf, $pb, 74, 160)
    $g.DrawString('REEL No.', $pf, $pb, 74, 210); $g.DrawLine($pen, 170, 232, 300, 232)
    $g.DrawString('DATE', $pf, $pb, 310, 210); $g.DrawLine($pen, 360, 232, 440, 232)
    $g.DrawString('SUBJECT', $pf, $pb, 74, 262); $g.DrawLine($pen, 160, 284, 440, 284); $g.DrawLine($pen, 74, 330, 440, 330)
    if ($lab.reel) { Write-Hand $g $lab.reel 'Ink Free' 30 '#1d2650' 176 198 120 30 }
    if ($lab.date) { Write-Hand $g $lab.date 'Ink Free' 26 '#1d2650' 362 200 90 30 }
    if ($lab.subject) { Write-Hand $g $lab.subject 'Ink Free' 28 '#1d2650' 164 252 280 46 }
    if ($lab.mark -eq '?') { Write-Hand $g '?' 'Segoe Print' 120 '#9a1c14' 210 170 200 120 }
    elseif ($lab.mark) { $g.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#a8261c' 220)), 60, 400, 392, 40); $g.DrawString($lab.mark, $pf, (New-Object System.Drawing.SolidBrush (Col '#f2e6d0')), 196, 408) }
    Save-Jpeg $bmp "$out\$id.jpg"
  } elseif ($id.StartsWith('key_')) {
    # a manila key tag, written on in biro
    $p = New-Paper 256 144 '#d6c79a' $false; $bmp = $p[0]; $g = $p[1]
    $g.DrawEllipse((New-Object System.Drawing.Pen (Col '#6a5a3a' 220), 5), 14, 54, 32, 32)
    Write-Hand $g ([string]$lab.text) 'Ink Free' 56 '#1d2650' 66 12 186 58
    Write-Hand $g ([string]$lab.sub) 'Ink Free' 30 '#1d2650' 70 84 180 32
    Save-Jpeg $bmp "$out\$id.jpg"
  } else {
    # printed band around a cartridge fuse
    $bmp = New-Object System.Drawing.Bitmap 512, 128; $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.Clear((Col '#e8e4da'))
    for ($i = 0; $i -lt 600; $i++) { $g.FillEllipse((New-Object System.Drawing.SolidBrush (Col '#7a7060' $rng.Next(8, 30))), $rng.Next(0, 512), $rng.Next(0, 128), 2, 2) }
    $f = New-Object System.Drawing.Font 'Arial Narrow', 44, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $ink = if ($lab.red) { Col '#a8261c' } else { Col '#1a1a1a' }
    $g.DrawString("$($lab.rating)  250 V", $f, (New-Object System.Drawing.SolidBrush $ink), 40, 34)
    $small = New-Object System.Drawing.Font 'Arial Narrow', 22, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
    $g.DrawString('BS 88  HRC', $small, (New-Object System.Drawing.SolidBrush (Col '#303030')), 340, 50)
    Save-Jpeg $bmp "$out\$id.jpg" 90
  }
  $g.Dispose(); $bmp.Dispose(); $count++
}
# ---------------------------------------------------------------- the opening cinematic's papers
$cine = $story.cinematic
if ($cine) {
  function Fnt([string]$name, [float]$size, [string]$style = 'Regular') {
    return New-Object System.Drawing.Font $name, $size, ([System.Drawing.FontStyle]::$style), ([System.Drawing.GraphicsUnit]::Pixel)
  }
  function Brush([string]$hex, [int]$a = 255) { return New-Object System.Drawing.SolidBrush (Col $hex $a) }
  # Draw text wrapped to a width; returns the y after the last line.
  function Write-Wrapped($g, [string]$text, $font, $brush, [int]$x, [int]$y, [int]$maxW, [float]$lineH) {
    $line = ''
    foreach ($word in ($text -split ' ')) {
      $try = if ($line) { "$line $word" } else { $word }
      if ($g.MeasureString($try, $font).Width -gt $maxW -and $line) {
        $g.DrawString($line, $font, $brush, $x, $y); $y += $lineH; $line = $word
      } else { $line = $try }
    }
    if ($line) { $g.DrawString($line, $font, $brush, $x, $y); $y += $lineH }
    return $y
  }

  # -- newspaper clipping: masthead rule, headline, a halftone photograph, two columns
  $c = $cine.clipping
  $p = New-Paper 768 1100 $c.paper $false; $bmp = $p[0]; $g = $p[1]
  $ink = Brush '#1c1b19' 235
  $g.DrawString($c.date.ToUpper(), (Fnt 'Arial Narrow' 20), $ink, 40, 30)
  $g.DrawLine((New-Object System.Drawing.Pen (Col '#1c1b19' 200), 3), 40, 60, 728, 60)
  $yy = Write-Wrapped $g $c.headline (Fnt 'Arial Narrow' 70 'Bold') $ink 36 70 700 72
  $yy = Write-Wrapped $g $c.sub (Fnt 'Georgia' 28 'Italic') $ink 40 ($yy + 6) 690 34
  # the photograph: drawn as a scene, then re-printed as halftone dots
  $pw = 688; $ph = 330; $px = 40; $py = $yy + 14
  $photo = New-Object System.Drawing.Bitmap $pw, $ph
  $pg = [System.Drawing.Graphics]::FromImage($photo); $pg.SmoothingMode = 'AntiAlias'
  $sky = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Rectangle 0, 0, $pw, $ph), (Col '#9a9a9a'), (Col '#e8e8e8'), 90
  $pg.FillRectangle($sky, 0, 0, $pw, $ph)
  $ridge = @((New-Object System.Drawing.Point 0, 250), (New-Object System.Drawing.Point 120, 170), (New-Object System.Drawing.Point 260, 120),
             (New-Object System.Drawing.Point 420, 150), (New-Object System.Drawing.Point 560, 110), (New-Object System.Drawing.Point $pw, 190),
             (New-Object System.Drawing.Point $pw, $ph), (New-Object System.Drawing.Point 0, $ph))
  $pg.FillPolygon((New-Object System.Drawing.SolidBrush (Col '#5a5a5a')), $ridge)
  $pg.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#2a2a2a')), 300, 150, 190, 70)   # the station block
  $pg.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#3a3a3a')), 470, 128, 60, 92)
  for ($i = 0; $i -lt 6; $i++) { $pg.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#8a8a8a')), 316 + $i * 28, 172, 12, 14) }
  $mast = New-Object System.Drawing.Pen (Col '#202020'), 3
  $pg.DrawLine($mast, 395, 150, 410, 20); $pg.DrawLine($mast, 425, 150, 410, 20)
  for ($k = 0; $k -lt 6; $k++) { $yk = 150 - $k * 22; $pg.DrawLine((New-Object System.Drawing.Pen (Col '#202020'), 1), 396 + $k * 2.3, $yk, 424 - $k * 2.3, $yk - 22) }
  $pg.FillRectangle((New-Object System.Drawing.SolidBrush (Col '#efefef')), 0, 262, $pw, 80)  # snow in front
  $g.FillRectangle((Brush $c.paper), $px, $py, $pw, $ph)
  $dot = Brush '#141414' 230
  for ($y2 = 0; $y2 -lt $ph; $y2 += 6) {
    for ($x2 = ($y2 / 6 % 2) * 3; $x2 -lt $pw; $x2 += 6) {
      $v = $photo.GetPixel([Math]::Min($pw - 1, $x2), $y2).R / 255.0
      $r = (1 - $v) * 3.6
      if ($r -gt 0.3) { $g.FillEllipse($dot, $px + $x2 - $r, $py + $y2 - $r, 2 * $r, 2 * $r) }
    }
  }
  $pg.Dispose(); $photo.Dispose()
  $g.DrawString($c.caption, (Fnt 'Arial Narrow' 18 'Italic'), $ink, $px, $py + $ph + 6)
  # two columns of body text
  $body = Fnt 'Georgia' 19
  $words = $c.body -split ' '
  $half = [int]($words.Count / 2)
  $colY = $py + $ph + 40
  Write-Wrapped $g (($words[0..($half - 1)]) -join ' ') $body $ink 40 $colY 330 25 | Out-Null
  Write-Wrapped $g (($words[$half..($words.Count - 1)]) -join ' ') $body $ink 398 $colY 330 25 | Out-Null
  $g.DrawLine((New-Object System.Drawing.Pen (Col '#1c1b19' 120), 1), 384, $colY, 384, 1080)
  Save-Jpeg $bmp "$out\cine_clipping.jpg"; $g.Dispose(); $bmp.Dispose(); $count++

  # -- padded envelope: brown paper, a hand-written label, stamps, a red postmark
  $e = $cine.envelope
  $p = New-Paper 1024 720 '#bf9a62' $false; $bmp = $p[0]; $g = $p[1]
  for ($i = 0; $i -lt 220; $i++) { $g.DrawLine((New-Object System.Drawing.Pen (Col '#8a6a3a' $rng.Next(10, 40)), 1), 0, $rng.Next(0, 720), 1024, $rng.Next(0, 720)) }
  $g.FillRectangle((Brush '#efe9da' 245), 300, 300, 560, 250)
  Write-Hand $g $e.to 'Ink Free' 46 '#1a2350' 330 320 520 62
  Write-Hand $g ('From: ' + $e.from) 'Ink Free' 30 '#1a2350' 60 600 400 40
  foreach ($k in 0..1) {
    $sx = 760 + $k * 112; $g.FillRectangle((Brush '#f2efe6'), $sx, 50, 96, 118)
    $g.FillRectangle((Brush @('#7a2a2a', '#2a4a6a')[$k]), $sx + 8, 58, 80, 102)
    $g.DrawString(@('24', '19')[$k], (Fnt 'Georgia' 34 'Bold'), (Brush '#f2efe6'), $sx + 16, 64)
  }
  $state = $g.Save(); $g.TranslateTransform(720, 150); $g.RotateTransform(-14)
  $red = New-Object System.Drawing.Pen (Col '#a3241e' 200), 5
  $g.DrawEllipse($red, -110, -110, 220, 220); $g.DrawEllipse((New-Object System.Drawing.Pen (Col '#a3241e' 160), 2), -82, -82, 164, 164)
  $pm = Fnt 'Arial Narrow' 30 'Bold'
  $g.DrawString($e.postmark[0], $pm, (Brush '#a3241e' 210), -($g.MeasureString($e.postmark[0], $pm).Width / 2), -48)
  $g.DrawString($e.postmark[1], $pm, (Brush '#a3241e' 210), -($g.MeasureString($e.postmark[1], $pm).Width / 2), 6)
  for ($w2 = 0; $w2 -lt 5; $w2++) { $g.DrawBezier($red, 120, -60 + $w2 * 28, 180, -80 + $w2 * 28, 230, -40 + $w2 * 28, 300, -60 + $w2 * 28) }
  $g.Restore($state)
  Save-Jpeg $bmp "$out\cine_envelope.jpg"; $g.Dispose(); $bmp.Dispose(); $count++

  # -- the cassette's label, in Toby's hand
  $k = $cine.cassette
  $p = New-Paper 640 400 '#ece8dc' $false; $bmp = $p[0]; $g = $p[1]
  $blue = New-Object System.Drawing.Pen (Col '#6f8fc0' 120), 2
  for ($yy = 150; $yy -lt 330; $yy += 52) { $g.DrawLine($blue, 30, $yy, 610, $yy) }
  $g.FillRectangle((Brush '#b0302a' 200), 0, 0, 640, 40)
  $g.DrawString('C90   A', (Fnt 'Arial Narrow' 28 'Bold'), (Brush '#f4eee0'), 24, 4)
  Write-Hand $g $k.title 'Segoe Print' 92 '#14183a' 60 70 540 100
  Write-Hand $g $k.note 'Ink Free' 44 '#14183a' 330 200 300 50
  Write-Hand $g $k.date 'Ink Free' 36 '#14183a' 70 262 300 50
  Save-Jpeg $bmp "$out\cine_cassette.jpg"; $g.Dispose(); $bmp.Dispose(); $count++

  # -- the gate sign: white enamel on steel, red border, rust, snow along the top
  $s = $cine.sign
  $bmp = New-Object System.Drawing.Bitmap 1024, 768; $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear((Col '#e6e2d8'))
  $g.DrawRectangle((New-Object System.Drawing.Pen (Col '#a8261c'), 28), 30, 30, 964, 708)
  $yy = 76
  foreach ($l in $s.lines) {
    if (-not $l) { $yy += 30; continue }
    $danger = $l.StartsWith('DANGER')
    $f = Fnt 'Arial Narrow' $(if ($danger) { 76 } elseif ($l.StartsWith('SITE')) { 40 } else { 64 }) 'Bold'
    $tw = $g.MeasureString($l, $f).Width
    $g.DrawString($l, $f, (Brush $(if ($danger) { '#a8261c' } else { '#161616' })), (1024 - $tw) / 2, $yy)
    $yy += $f.Size + 10
  }
  for ($i = 0; $i -lt 26; $i++) {   # rust blooms from the bolt holes and the edges
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath; $sz = $rng.Next(30, 160)
    $cx = @(60, 964, 60, 964)[$i % 4] + $rng.Next(-60, 60); $cy = @(60, 60, 708, 708)[$i % 4] + $rng.Next(-60, 60)
    if ($i -ge 12) { $cx = $rng.Next(0, 1024); $cy = $rng.Next(600, 768) }
    $path.AddEllipse($cx - $sz / 2, $cy - $sz / 2, $sz, $sz * 0.8)
    $pb = New-Object System.Drawing.Drawing2D.PathGradientBrush $path; $pb.CenterColor = Col '#6a3a14' $rng.Next(60, 150); $pb.SurroundColors = @((Col '#6a3a14' 0))
    $g.FillPath($pb, $path)
  }
  for ($i = 0; $i -lt 14; $i++) { $xs = $rng.Next(0, 1024); $g.DrawLine((New-Object System.Drawing.Pen (Col '#6a3a14' 90), $rng.Next(2, 5)), $xs, $rng.Next(560, 700), $xs + $rng.Next(-6, 6), 768) }
  foreach ($b in @(@(60, 60), @(964, 60), @(60, 708), @(964, 708))) { $g.FillEllipse((Brush '#3a2a1a'), $b[0] - 12, $b[1] - 12, 24, 24) }
  for ($xx = 0; $xx -lt 1024; $xx += 4) { $g.FillRectangle((Brush '#f8f8f8' 245), $xx, 0, 5, 14 + [int](10 * [Math]::Sin($xx / 37.0) + 8 * [Math]::Sin($xx / 11.0)) + $rng.Next(0, 6)) }
  Save-Jpeg $bmp "$out\cine_sign.jpg" 90; $g.Dispose(); $bmp.Dispose(); $count++
}

# ---------------------------------------------------------------- dressing: door signs, the evacuation plan, writing on the walls
$dr = $story.dressing
if ($dr) {
  function DFont([string]$name, [float]$size, [string]$style = 'Regular') {
    return New-Object System.Drawing.Font $name, $size, ([System.Drawing.FontStyle]::$style), ([System.Drawing.GraphicsUnit]::Pixel)
  }
  function DBrush([string]$hex, [int]$a = 255) { return New-Object System.Drawing.SolidBrush (Col $hex $a) }
  function Grime($g, [int]$w, [int]$h, [int]$n, [int]$maxA) {
    for ($i = 0; $i -lt $n; $i++) {
      $path = New-Object System.Drawing.Drawing2D.GraphicsPath; $s = $rng.Next([int]($h * 0.3), [int]($h * 1.4))
      $path.AddEllipse($rng.Next(-40, $w), $rng.Next(-40, $h), $s, [int]($s * 0.7))
      $pb = New-Object System.Drawing.Drawing2D.PathGradientBrush $path; $pb.CenterColor = Col '#3a3226' $rng.Next(10, $maxA); $pb.SurroundColors = @((Col '#3a3226' 0))
      $g.FillPath($pb, $path)
    }
  }

  # -- engraved door plates: cream laminate, black lettering, a screw at each end
  foreach ($prop in $dr.signs.PSObject.Properties) {
    $id = $prop.Name; $lines = @($prop.Value)
    $w = 1024; $h = 256
    $bmp = New-Object System.Drawing.Bitmap $w, $h; $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.Clear((Col '#d6cfb8'))
    for ($i = 0; $i -lt 1500; $i++) { $g.FillRectangle((DBrush '#6a6252' $rng.Next(6, 24)), $rng.Next(0, $w), $rng.Next(0, $h), 2, 2) }
    $g.DrawRectangle((New-Object System.Drawing.Pen (Col '#2a2a2a' 200), 6), 14, 14, $w - 28, $h - 28)
    foreach ($sx in @(56, ($w - 56))) {
      $g.FillEllipse((DBrush '#8a8270'), $sx - 18, $h / 2 - 18, 36, 36)
      $g.DrawLine((New-Object System.Drawing.Pen (Col '#3a352a'), 4), $sx - 12, $h / 2 - 6, $sx + 12, $h / 2 + 6)
    }
    if ($lines.Count -eq 1) { $sizes = @(118) } else { $sizes = @(100, 52) }
    $total = 0; for ($k = 0; $k -lt $lines.Count; $k++) { $total += $sizes[$k] * 1.08 }
    $yy = ($h - $total) / 2
    for ($k = 0; $k -lt $lines.Count; $k++) {
      $f = DFont 'Arial Narrow' $sizes[$k] 'Bold'
      $tw = $g.MeasureString($lines[$k], $f).Width
      $x = ($w - $tw) / 2
      $g.DrawString($lines[$k], $f, (DBrush '#fffbe8' 120), $x + 2, $yy + 2)   # the engraving's lit lower edge
      $g.DrawString($lines[$k], $f, (DBrush '#141414' 240), $x, $yy)
      $yy += $sizes[$k] * 1.08
    }
    Grime $g $w $h 10 70
    Save-Jpeg $bmp "$out\$id.jpg" 90; $g.Dispose(); $bmp.Dispose(); $count++
  }

  # -- the evacuation plan, drawn from the level's rooms, under glass in a frame
  $fp = $dr.floorplan
  $lvl = Get-Content -Raw -Encoding UTF8 "$Root\src\data\levels\ch1.json" | ConvertFrom-Json
  $w = 1120; $h = 800
  $p = New-Paper $w $h '#e7e2d3' $false; $bmp = $p[0]; $g = $p[1]
  $s = [Math]::Min(($w - 120) / 24.6, ($h - 230) / 11.8)
  $ox = 50; $oy = 120
  $PX = { param([double]$x) $ox + ($x + 11.4) * $s }
  $PY = { param([double]$z) $oy + (5.4 - $z) * $s }
  $ink = New-Object System.Drawing.Pen (Col '#1a1a1a' 230), 4
  foreach ($zn in $lvl.zones) {
    $x0 = & $PX $zn.min[0]; $x1 = & $PX $zn.max[0]; $y0 = & $PY $zn.max[1]; $y1 = & $PY $zn.min[1]
    $fill = if ($zn.id -eq 'corridor') { '#d2cbb6' } else { '#f1ecdf' }
    $g.FillRectangle((DBrush $fill), [float]$x0, [float]$y0, [float]($x1 - $x0), [float]($y1 - $y0))
    $g.DrawRectangle($ink, [float]$x0, [float]$y0, [float]($x1 - $x0), [float]($y1 - $y0))
    $label = $fp.rooms.($zn.id)
    if ($label) {
      $f = DFont 'Arial Narrow' $(if ($zn.id -eq 'corridor') { 22 } else { 24 }) 'Bold'
      $tw = $g.MeasureString($label, $f).Width
      $g.DrawString($label, $f, (DBrush '#1a1a1a' 220), ($x0 + $x1) / 2 - $tw / 2, ($y0 + $y1) / 2 - 14)
    }
  }
  # the stairs, past the east end of the corridor
  $sx0 = & $PX 11.2; $sx1 = & $PX 13.0; $sy0 = & $PY 1.0; $sy1 = & $PY -1.0
  $g.FillRectangle((DBrush '#f1ecdf'), [float]$sx0, [float]$sy0, [float]($sx1 - $sx0), [float]($sy1 - $sy0))
  $g.DrawRectangle($ink, [float]$sx0, [float]$sy0, [float]($sx1 - $sx0), [float]($sy1 - $sy0))
  for ($k = 1; $k -lt 6; $k++) { $xx = $sx0 + ($sx1 - $sx0) * $k / 6; $g.DrawLine((New-Object System.Drawing.Pen (Col '#1a1a1a' 160), 2), [float]$xx, [float]$sy0, [float]$xx, [float]$sy1) }
  $f = DFont 'Arial Narrow' 20 'Bold'
  $g.DrawString($fp.stairs, $f, (DBrush '#1a1a1a' 230), [float]($sx0 - 40), [float]($sy1 + 8))
  # the way out: green arrows west along the corridor to the door
  $green = DBrush '#1f7a3a' 230
  foreach ($ax in @(8, 3, -2, -7)) {
    $cx = & $PX $ax; $cy = & $PY 0
    $pts = @((New-Object System.Drawing.PointF ($cx - 22), $cy), (New-Object System.Drawing.PointF ($cx + 6), ($cy - 16)), (New-Object System.Drawing.PointF ($cx + 6), ($cy + 16)))
    $g.FillPolygon($green, $pts); $g.FillRectangle($green, [float]($cx + 6), [float]($cy - 6), 26, 12)
  }
  $exX = & $PX -11.4; $g.FillRectangle($green, [float]($exX - 30), [float]((& $PY 0) - 20), 30, 40)
  $g.DrawString('EXIT', (DFont 'Arial Narrow' 22 'Bold'), $green, [float]($exX - 34), [float]((& $PY 0) + 22))
  # you are here
  $hx = & $PX $fp.youAreHere[0]; $hy = & $PY $fp.youAreHere[1]
  $g.FillEllipse((DBrush '#c0201a'), [float]($hx - 14), [float]($hy - 14), 28, 28)
  $g.DrawEllipse((New-Object System.Drawing.Pen (Col '#ffffff'), 3), [float]($hx - 14), [float]($hy - 14), 28, 28)
  $g.DrawString($fp.here, (DFont 'Arial Narrow' 24 'Bold'), (DBrush '#c0201a'), [float]($hx - 60), [float]($hy + 18))
  # title, footer, and the frame
  $g.FillRectangle((DBrush '#b0231c'), 0, 0, $w, 86)
  $tf = DFont 'Arial Narrow' 46 'Bold'
  $g.DrawString($fp.title, $tf, (DBrush '#fbf6ea'), ($w - $g.MeasureString($fp.title, $tf).Width) / 2, 16)
  $ff = DFont 'Arial Narrow' 22
  $g.DrawString($fp.footer, $ff, (DBrush '#2a2a2a' 210), ($w - $g.MeasureString($fp.footer, $ff).Width) / 2, $h - 46)
  $g.DrawRectangle((New-Object System.Drawing.Pen (Col '#262626'), 22), 0, 0, $w, $h)
  for ($i = 0; $i -lt 6; $i++) { $g.DrawLine((New-Object System.Drawing.Pen (Col '#ffffff' 18), 30), $rng.Next(0, $w), 0, $rng.Next(0, $w), $h) }   # glare on the glass
  Save-Jpeg $bmp "$out\floorplan.jpg" 90; $g.Dispose(); $bmp.Dispose(); $count++

  # -- writing on the walls: marker on paint, saved with transparency
  function Write-Marker($g, [string]$text, [string]$font, [float]$size, [int]$x, [int]$y, [float]$lineH, [string]$hex) {
    $f = DFont $font $size 'Bold'
    $yy = $y
    foreach ($line in ($text -split "`n")) {
      $state = $g.Save()
      $g.TranslateTransform($x + $rng.Next(-6, 6), $yy); $g.RotateTransform(($rng.NextDouble() - 0.5) * 4)
      for ($pass = 0; $pass -lt 4; $pass++) {   # a felt tip leaves uneven, overlapping strokes
        $g.DrawString($line, $f, (DBrush $hex $rng.Next(50, 90)), $rng.Next(-3, 4), $rng.Next(-3, 4))
      }
      $g.DrawString($line, $f, (DBrush $hex 205), 0, 0)
      $tw = $g.MeasureString($line, $f).Width
      for ($d = 0; $d -lt [int]($line.Length / 3); $d++) {   # a few drips where the ink ran
        $dx = $rng.Next(10, [int][Math]::Max(20, $tw - 10)); $len = $rng.Next(10, [int]($size * 0.7))
        $g.FillRectangle((DBrush $hex $rng.Next(90, 160)), $dx, [int]($size * 0.92), 3, $len)
      }
      $g.Restore($state)
      $yy += $lineH
    }
  }
  function New-Decal([int]$w, [int]$h) {
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.Clear([System.Drawing.Color]::FromArgb(0, 0, 0, 0))
    return @($bmp, $g)
  }
  $dc = $dr.decals
  # IT HEARS YOU, near the stairwell
  $p = New-Decal 1024 465; $bmp = $p[0]; $g = $p[1]
  Write-Marker $g $dc.wall_ithears.text $dc.wall_ithears.font $dc.wall_ithears.size 30 40 150 '#111111'
  Write-Marker $g $dc.wall_ithears.sub 'Ink Free' 58 300 300 70 '#111111'
  $bmp.Save("$out\wall_ithears.png", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $count++
  # IF YOU HEAR ME CALLING YOU, DON'T ANSWER, in the locker alcove
  $p = New-Decal 900 635; $bmp = $p[0]; $g = $p[1]
  Write-Marker $g $dc.wall_dontanswer.text $dc.wall_dontanswer.font $dc.wall_dontanswer.size 30 20 140 '#121212'
  $bmp.Save("$out\wall_dontanswer.png", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $count++
  # tally marks: days of silence
  $p = New-Decal 700 484; $bmp = $p[0]; $g = $p[1]
  $pen = New-Object System.Drawing.Pen (Col '#141414' 200), 8
  $n = [int]$dc.wall_tally.tally; $x = 40; $y = 60
  for ($i = 0; $i -lt $n; $i++) {
    $inGroup = $i % 5
    if ($inGroup -eq 4) { $g.DrawLine($pen, $x - 4 * 26 - 6, $y + 120, $x + 4, $y + 10) }
    else { $tilt = $rng.Next(-6, 7); $g.DrawLine($pen, $x + $tilt, $y + $rng.Next(0, 8), $x - $tilt, $y + 120 + $rng.Next(-6, 6)); $x += 26 }
    if ($inGroup -eq 4) { $x += 34; if ($x -gt 600) { $x = 40; $y += 170 } }
  }
  Write-Marker $g $dc.wall_tally.sub $dc.wall_tally.font $dc.wall_tally.size 60 380 60 '#141414'
  $bmp.Save("$out\wall_tally.png", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $count++
  # SAY NOTHING, across the reception wall
  $p = New-Decal 1000 400; $bmp = $p[0]; $g = $p[1]
  Write-Marker $g $dc.wall_saynothing.text $dc.wall_saynothing.font $dc.wall_saynothing.size 20 70 140 '#1a0d0d'
  $bmp.Save("$out\wall_saynothing.png", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $count++
  # the rest of the writing on the walls (Chapters 2-4): marker, or stencilled paint on the pipes
  foreach ($prop in $dc.PSObject.Properties) {
    $d = $prop.Value
    if (-not $d.w) { continue }
    $dw = [int]$d.w; $dh = [int]$d.h
    $p = New-Decal $dw $dh; $bmp = $p[0]; $g = $p[1]
    if ($d.stencil) {
      $f = DFont 'Arial Narrow' ([int]($dh * 0.62)) 'Bold'
      $tw = $g.MeasureString([string]$d.text, $f).Width
      $x0 = ($dw - $tw) / 2
      for ($i = 0; $i -lt 900; $i++) { $g.FillEllipse((DBrush '#c9a43a' $rng.Next(10, 60)), $x0 + $rng.Next(-20, [int]$tw + 20), $rng.Next(10, $dh - 10), 3, 3) }   # overspray
      $g.DrawString([string]$d.text, $f, (DBrush '#c9a43a' 225), $x0, [int]($dh * 0.1))
      Grime $g $dw $dh 6 60
    } else {
      $hex = if ($d.color) { [string]$d.color } else { '#141414' }
      Write-Marker $g ([string]$d.text) ([string]$d.font) ([float]$d.size) 30 24 ([float]$d.size * 1.12) $hex
    }
    $bmp.Save("$out\$($prop.Name).png", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $count++
  }
}

Write-Output "rendered $count paper textures to $out"
