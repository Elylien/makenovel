# Original artwork for MakeNovel's optional project exercise. Run with pwsh -STA.
# The editor ships the rendered PNG files. No font, image or network input.
using namespace System.Windows
using namespace System.Windows.Media
using namespace System.Windows.Media.Imaging
param([ValidateSet('所有', '背景', '角色A', '角色B')] $Name = '所有')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore,PresentationFramework
$brushes = @{}
$random = [Random]::new(834)

function New-LessonCanvas([int]$w) {
    $script:width = $w
    $script:sheet = [DrawingVisual]::new()
    $script:draw = $sheet.RenderOpen()
}
function Save-LessonCanvas([string]$file) {
    $draw.Close()
    $bitmap = [RenderTargetBitmap]::new($width,1080,96,96,[PixelFormats]::Pbgra32)
    $bitmap.Render($sheet)
    $png = [PngBitmapEncoder]::new()
    $png.Frames.Add([BitmapFrame]::Create($bitmap))
    $out = [IO.File]::Open((Join-Path $PSScriptRoot "$file.png"), [IO.FileMode]::Create)
    try { $png.Save($out) } finally { $out.Dispose() }
}
function Get-Paint($value) {
    if ($value -is [Brush]) { return $value }
    if (!$value) { return $null }
    if (!$brushes[$value]) {
        $brushes[$value] = [SolidColorBrush]::new([ColorConverter]::ConvertFromString("#$value"))
        $brushes[$value].Freeze()
    }
    return $brushes[$value]
}
function New-Wash($colors, $angle=90) {
    $brush = [LinearGradientBrush]::new([Colors]::Transparent, [Colors]::Transparent, [double]$angle)
    $brush.GradientStops.Clear()
    foreach ($entry in $colors.Split(' ')) {
        $position, $color = $entry.Split(':')
        $brush.GradientStops.Add([GradientStop]::new([ColorConverter]::ConvertFromString("#$color"), [double]$position))
    }
    return $brush
}
function New-Glow($color) {
    return [RadialGradientBrush]::new([ColorConverter]::ConvertFromString("#$color"), [ColorConverter]::ConvertFromString("#00$($color.Substring($color.Length - 6))"))
}
function Get-Nib($ink, $size) {
    if (!$ink) { return $null }
    $nib = [Pen]::new((Get-Paint $ink),$size)
    $nib.StartLineCap = $nib.EndLineCap = [PenLineCap]::Round
    $nib.LineJoin = [PenLineJoin]::Round
    return $nib
}
function Add-Shape($fill, [string]$d, $ink=$null, $size=2) {
    $draw.DrawGeometry((Get-Paint $fill), (Get-Nib $ink $size), [Geometry]::Parse($d))
}
function Add-Oval($fill, [double]$x, [double]$y, [double]$rx, [double]$ry, $ink=$null, $size=2) {
    $draw.DrawEllipse((Get-Paint $fill), (Get-Nib $ink $size), [Point]::new($x,$y), $rx, $ry)
}
function Add-Box($fill, $x, $y, $w, $h, $r=0) {
    $draw.DrawRoundedRectangle((Get-Paint $fill), $null, [Rect]::new($x,$y,$w,$h), $r, $r)
}
function Add-Spark($color,$x,$y,$scale) {
    $draw.PushTransform([TranslateTransform]::new($x,$y))
    $draw.PushTransform([ScaleTransform]::new($scale,$scale))
    Add-Shape $color 'M0,-12 Q1,-1 8,0 Q1,1 0,12 Q-1,1 -8,0 Q-1,-1 0,-12 Z'
    $draw.Pop()
    $draw.Pop()
}
function Add-BackgroundArt {
    Add-Box (New-Wash '0:294469 0.19:53729A 0.46:B58CA4 0.69:F9A18B 0.9:FFCD91 1:FFDCAA') 0 0 1920 690
    Add-Oval (New-Glow '7DFFB988') 986 493 804 461
    Add-Oval (New-Glow 'BAFFD98A') 1006 504 442 293
    Add-Oval 'FFEDBB' 1006 511 110 110
    for ($n=0;$n -lt 89;$n++) {
        $x=$random.Next(0,1920)
        $y=$random.Next(0,258)
        $r=$random.NextDouble()*1.7+.3
        Add-Oval '9BFFE9C3' $x $y $r $r
    }
    Add-Spark 'FFF2C6' 1457 127 1.7
    Add-Spark 'FFE0AB' 803 133 .9
    Add-Spark 'FFD8AA' 571 203 .65
    Add-Shape 'FFF3CE' 'M1241,89 A37,37 0 1 0 1288,132 A43,43 0 0 1 1241,89 Z'
    # Thin wind-sheared cloud layers.
    Add-Shape '557985A7' 'M0,68 Q110,50 224,108 Q303,108 350,128 C503,120 650,195 824,187 Q520,195 326,171 L83,181 L0,154 Z'
    Add-Shape '89F8BAAD' 'M0,132 C161,128 208,172 431,164 Q516,193 753,193 Q464,216 320,195 Q150,185 0,182 Z'
    Add-Shape '72FFBEA7' 'M1920,123 L1848,137 Q1703,206 1550,207 Q1397,231 1203,230 Q1464,246 1599,227 Q1751,230 1920,196 Z'
    Add-Shape 'AAF5A39D' 'M1920,250 Q1776,259 1674,316 Q1511,304 1394,342 L1151,355 Q1497,370 1653,349 L1920,336 Z'
    Add-Shape '98FFD6A2' 'M1920,306 C1775,289 1646,374 1340,348 Q1554,393 1920,351 Z M0,274 Q142,269 230,309 Q327,304 468,348 L810,356 Q502,374 283,344 L0,327 Z'
    Add-Shape 'D4FFE6A7' 'M821,464 Q972,470 1103,463 Q1260,464 1373,472 Q1200,473 1071,478 Q902,474 821,464 Z M601,422 Q838,424 942,439 L767,434 Z'
    Add-Shape $null 'M615,224 Q663,231 734,230 M1418,272 L1553,260 M968,389 L1136,397 M423,315 L568,330 M0,103 Q124,90 217,129' '85FFCEAC' 2
    foreach ($bird in @(@(803,306,1.2),@(906,277,.74),@(861,341,.65),@(1333,413,.62),@(736,358,.4))) {
        $draw.PushTransform([TranslateTransform]::new($bird[0],$bird[1]))
        $draw.PushTransform([ScaleTransform]::new($bird[2],$bird[2]))
        Add-Shape '5D546C' 'M-37,-9 Q-9,-11 0,2 Q14,-18 36,-19 Q13,-11 0,10 Q-14,-4 -37,-9 Z'
        $draw.Pop()
        $draw.Pop()
    }
}
function Add-Coast {
    Add-Shape 'C0979E' 'M0,454 L224,368 L373,432 L538,394 L635,457 L732,451 L841,511 L942,539 L1044,549 L1292,425 L1353,444 L1446,378 L1538,401 L1774,341 L1920,410 L1920,728 H0 Z'
    Add-Shape 'AB8498' 'M0,443 L371,507 L527,465 L601,490 L661,485 L783,526 L892,521 L1069,574 L1126,541 L1281,482 L1399,495 L1643,408 L1920,345 V711 H0 Z'
    Add-Shape '886F8B' 'M0,476 L247,384 L535,490 L661,544 L744,547 L851,593 L1201,603 L1340,552 L1544,458 L1734,453 L1920,422 L1920,706 L0,706 Z'
    Add-Shape '665C7A' 'M0,386 L216,447 L301,425 L475,487 L511,479 L754,573 L829,606 L1307,601 L1530,526 L1638,522 L1805,438 L1920,462 V688 H0 Z'
    Add-Shape '52607B' 'M0,536 L311,490 L515,547 L673,567 L774,617 L1017,630 L1322,576 L1509,522 L1920,469 V675 H0 Z'
    for ($n=0;$n -lt 84;$n++) {
        $x = $random.Next(0,1920)
        if ($x -gt 744 -and $x -lt 1278) { continue }
        $w=$random.Next(22,64)
        $y=$random.Next(533,594)+[Math]::Floor(80-[Math]::Abs($x-960)*.082)
        $ink = @('505370','464F6D','5D5A78','394663')[$random.Next(4)]
        Add-Box $ink $x $y $w (683-$y)
        Add-Shape $ink "M$x,$y l$([int]($w/2)),-13 l$([int]($w/2)),13 Z"
        for ($window=0;$window -lt 4;$window++) {
            Add-Box @('FFDB9A','FAC68E','D98477','FFCC96')[$random.Next(4)] ($x+5+$random.Next($w-10)) ($y+6+$random.Next(23)) 5 6 1
        }
    }
    # Harbor light, lantern room and headland.
    Add-Shape '394B69' 'M1033,663 Q1167,625 1204,619 L1266,586 L1321,584 L1401,556 L1520,577 L1694,510 L1920,514 V681 H1033 Z'
    Add-Shape 'F7C09C' 'M1241,593 L1253,478 H1276 L1288,593 Z'
    Add-Shape '986C79' 'M1269,482 H1277 L1289,593 L1274,593 Z M1248,535 L1282,535 L1285,559 L1246,559 Z'
    Add-Shape '414666' 'M1247,481 L1244,473 H1286 L1283,481 Z M1243,449 L1265,433 L1287,449 Z'
    Add-Box '414666' 1263 420 3 19
    Add-Box 'FFDE92' 1251 449 28 25
    Add-Box '545878' 1259 502 5 13 2
    Add-Shape $null 'M1251,449 V473 M1279,449 V473 M1265,449 V473' '494562' 3
    Add-Oval (New-Glow 'D7FFD281') 1264 460 78 78
    Add-Oval 'FFEFBD' 1264 460 8 8
    Add-Shape '3F5069' 'M0,510 Q122,464 214,492 L412,537 L538,570 L660,593 L859,662 H0 Z'
    foreach ($base in @(20,76,104,178,208,312,352,404,503,528,613,1660,1683,1740,1782,1811,1867)) {
        $h=$random.Next(77,190)
        $draw.PushTransform([TranslateTransform]::new($base,595))
        $draw.PushTransform([ScaleTransform]::new(($h/150),($h/150)))
        Add-Shape '374761' 'M0,-148 L-21,-91 L-12,-93 L-35,-51 L-20,-57 L-49,-8 L-9,-14 L-5,8 H5 L7,-14 L43,-7 L21,-56 L35,-51 L10,-95 L23,-88 Z'
        $draw.Pop()
        $draw.Pop()
    }
    for ($n=0;$n -lt 76;$n++) {
        $x=$random.Next(0,1920)
        if ($x -gt 817 -and $x -lt 1157) {continue}
        $y=$random.Next(619,651)
        Add-Oval (New-Glow '98FFB169') $x $y 16 10
        Add-Oval 'FFDA95' $x $y 4 2
    }
}
function Add-Water {
    Add-Box (New-Wash '0:AB8493 0.05:946F89 0.27:586483 0.58:344E6F 1:172E4C') 0 655 1920 425
    Add-Oval (New-Glow 'B1F7A071') 979 704 558 180
    Add-Box 'D6A381' 0 655 1920 3
    for ($i=0;$i -lt 490;$i++) {
        $x=$random.Next(-90,1920)
        $y=$random.Next(661,1080)
        $w=$random.Next(19,164)
        $color=@('484A657B','4BAEADB1','409A8CA8','47516580','3B1C324F','3ABBB2B6')[$random.Next(6)]
        if ([Math]::Abs($x-915) -lt $random.Next(20,238)) { $color=@('DFFFCA93','A4FFE1A6','C4E78468','92FFBB86')[$random.Next(4)] }
        Add-Shape $color "M$x,$y q$([int]($w*.35)),-5 $w,1 q-$([int]($w*.3)),5 -$w,-1 Z"
    }
    foreach ($x in @(376,619,729,1250,1294,1564)) {
        for ($i=0;$i -lt 12;$i++) {
            Add-Box '8BFDB66B' ($x+$random.Next(-23,15)) ($i*7+659) ($random.Next(10,35)) 3 2
        }
    }
    # Last ferry, side-on, with the landing ramp on the near side.
    Add-Oval '8E383650' 984 739 217 13
    Add-Shape '243852' 'M796,681 L1174,681 L1144,722 Q1133,735 1092,739 H851 Q828,723 796,681 Z'
    Add-Shape 'BD6258' 'M805,692 H1165 L1157,706 H817 Z'
    Add-Shape 'E8B388' 'M836,678 V639 H870 L886,589 H1063 L1077,631 H1135 V677 Z'
    Add-Shape '805974' 'M1044,590 L1063,590 L1079,630 H1121 V677 H1044 Z'
    Add-Shape '353E59' 'M878,591 L886,580 H1061 L1069,591 Z M828,640 H1140 L1136,631 H835 Z'
    Add-Box '333D55' 930 543 4 37
    Add-Shape 'B84D4D' 'M934,544 Q946,548 972,542 L964,550 L977,555 L934,560 Z'
    Add-Box '46415D' 1014 551 19 31
    Add-Box 'DC775A' 1014 557 19 10
    Add-Shape $null 'M878,579 L932,547 L1051,579 M842,629 V615 H874 M1072,614 H1115 V628' '354362' 2
    for ($x=886; $x -le 1040; $x+=31) { Add-Box '425571' $x 599 24 24 2 }
    for ($x=850;$x -lt 1125;$x+=34) {
        Add-Box '45425A' $x 648 25 23 2
        Add-Box 'FFDF97' ($x+2) 649 20 18 1
        Add-Oval (New-Glow '7AFCB56D') ($x+13) 658 34 24
    }
    Add-Box 'F3CC9A' 789 677 393 5 2
    foreach ($x in @(846,1005,1113)) { Add-Oval $null $x 699 11 11 '232E4A' 8 }
    Add-Oval (New-Glow 'D5FFCB79') 1130 636 52 52
    Add-Spark 'FFF6BB' 1130 635 1.34
    Add-Shape 'DBEACC' 'M773,732 Q808,734 862,740 L763,741 L701,738 Z M1065,740 L1234,735 L1175,742 Z'
}
function Add-Pier {
    Add-Shape (New-Wash '0:AD7873 0.6:564361 1:282B46') 'M832,817 L1090,817 L1583,1080 H340 Z'
    Add-Shape $null 'M394,1080 L847,817 M637,1080 L889,817 M930,1080 L952,817 M1220,1080 L1020,817 M1500,1080 L1072,817' '6C1F2036' 4
    foreach ($y in @(827,840,857,881,913,957,1019)) {
        $span = 126+($y-817)*1.87
        Add-Box 'AD292139' (960-$span) $y ($span*2) 5
        Add-Box '96966768' (960-$span) ($y+5) ($span*2) 2
    }
    foreach ($side in @(0,1)) {
        if ($side) { $draw.PushTransform([ScaleTransform]::new(-1,1,960,540)) }
        Add-Shape '252C47' 'M0,789 L821,761 L821,778 L0,848 Z M0,915 L805,799 L810,813 L0,971 Z'
        Add-Shape 'C1816B' 'M0,780 L817,755 L817,763 L0,794 Z M0,909 L810,792 L810,800 L0,922 Z'
        foreach ($post in @(@(795,734,26,104),@(678,728,40,170),@(477,709,64,277),@(135,650,108,455))) {
            $x,$y,$w,$h=$post
            Add-Box '212A43' $x $y $w $h 2
            Add-Box '66455C' ($x+$w*.72) $y ($w*.28) $h 2
            Add-Box 'D28B69' $x $y $w 6 2
            Add-Box '101F3B' ($x-4) ($y+16) ($w+8) 11
        }
        if ($side) { $draw.Pop() }
    }
    # Two warm hanging lamps and a sweep of wire frame the horizon.
    Add-Shape $null 'M-20,70 Q284,264 606,12 M1240,-20 Q1610,279 1950,62' '212C43' 7
    foreach ($lamp in @(@(229,151,1.3),@(1716,150,1.16))) {
        $draw.PushTransform([TranslateTransform]::new($lamp[0],$lamp[1]))
        $draw.PushTransform([ScaleTransform]::new($lamp[2],$lamp[2]))
        Add-Shape $null 'M0,0 V54' '222C48' 5
        Add-Oval (New-Glow '79FFB455') 0 96 153 153
        Add-Shape '232F48' 'M-42,69 L-8,44 H8 L42,69 L30,76 H-30 Z M-25,125 H25 L17,136 H-17 Z'
        Add-Shape 'FFE296' 'M-29,76 L29,76 L20,125 H-20 Z'
        Add-Shape $null 'M-29,76 L-20,125 M29,76 L20,125 M0,77 V124' '574052' 4
        Add-Oval (New-Glow 'ACFFBF6D') 0 100 83 78
        $draw.Pop()
        $draw.Pop()
    }
}

if ($Name -in '所有','背景') {
    New-LessonCanvas 1920
    Add-BackgroundArt
    Add-Coast
    Add-Water
    Add-Pier
    Save-LessonCanvas '背景'
}

function Add-PortraitFace($sailor) {
    $skin = if ($sailor) { New-Wash '0:BD6960 0.42:F0A478 0.83:FFCB90 1:FFE09C' 14 } else { New-Wash '0:D87E70 0.46:FFBA92 0.83:FFD5A7 1:FFE6A9' 14 }
    $contour = if ($sailor) { 'M238,242 Q249,135 368,130 C481,119 518,176 506,265 Q498,298 505,322 C505,347 483,403 473,415 L421,458 Q411,466 391,458 Q317,430 264,377 Z' }
        else { 'M239,252 Q242,147 368,135 Q491,131 500,235 Q495,279 504,307 C507,368 464,412 417,448 Q407,458 391,454 Q314,428 270,368 Z' }
    Add-Shape $skin $contour '412E42' 4
    $draw.PushClip([Geometry]::Parse($contour))
    Add-Shape '6CC06061' 'M223,127 L534,114 V260 Q498,242 467,191 Q419,240 344,246 Q366,235 380,210 Q321,248 277,272 Q256,361 306,402 L203,345 Z'
    Add-Shape '46A84C53' 'M213,227 L275,235 Q286,343 344,397 Q395,443 446,429 L411,481 L234,409 Z'
    Add-Oval (New-Glow '58ED786B') 327 329 65 38
    Add-Oval (New-Glow '4EEE7C62') 488 322 40 35
    Add-Shape $null 'M494,229 Q493,281 501,311 Q499,369 462,400' 'FFF1AC' 5
    $draw.Pop()
    Add-Shape $skin 'M260,292 C225,251 198,290 224,329 Q244,359 269,346 L277,321' '493348' 4
    Add-Shape 'CA7065' 'M251,306 Q236,279 226,301 Q241,291 245,318 Q230,309 236,323 Q243,334 254,329 Z'
    Add-Shape 'D47D67' 'M410,298 Q405,333 426,341 L408,350 L414,342 L401,338 Z'
    Add-Shape $null 'M412,313 Q414,331 425,339 L417,345' '98514F' 2.8
    Add-Shape $null 'M421,332 L427,338' 'FFF0BD' 3
    Add-Shape '924E4A' 'M400,344 Q405,345 407,349 L400,348 Z'
    if ($sailor) {
        Add-Shape $null 'M368,383 Q395,386 423,380 L432,381' '6F3E41' 3.9
        Add-Shape $null 'M386,397 L409,396' 'C2765B' 3.5
        Add-Shape '533748' 'M284,251 Q315,227 351,244 L382,251 L376,258 Q337,248 318,246 Q297,246 284,251 Z M434,242 Q470,219 494,238 Q466,234 437,251 Z'
    } else {
        Add-Shape 'DB7C71' 'M361,376 Q389,383 399,379 Q408,381 429,375 Q395,415 361,376 Z'
        Add-Shape $null 'M361,376 Q392,391 429,375' '743E49' 3.9
        Add-Shape $null 'M385,390 L400,390' 'FFE0BC' 3.2
        Add-Shape '653D4A' 'M288,254 Q316,225 370,240 Q345,242 328,242 Q302,243 288,254 Z M432,239 Q460,225 486,238 Q472,237 462,237 Q446,239 432,245 Z'
        Add-Shape $null 'M311,329 l-4,8 M323,328 l-5,9 M336,327 l-5,9 M475,326 l-4,7 M487,323 l-4,7' 'B4E67E6D' 2
        Add-Oval '8A4B4D' 343 332 2 2
        Add-Oval '984F50' 465 338 1.9 1.9
    }
    # Eyes are drawn in the same perspective, with slightly different openings.
    foreach ($far in @($false,$true)) {
        $cx,$cy = if ($far) { 461,282 } else { 339,288 }
        $draw.PushTransform([TranslateTransform]::new($cx,$cy))
        $draw.PushTransform([ScaleTransform]::new($(if ($far) {.72} else {1}), $(if ($sailor) {.78} else {1})))
        $draw.PushTransform([RotateTransform]::new(-3))
        $eye = 'M-42,-7 Q-14,-35 18,-19 Q33,-12 41,4 Q23,25 -3,22 Q-31,21 -42,-7 Z'
        Add-Shape 'FFF1D8' $eye
        $draw.PushClip([Geometry]::Parse($eye))
        Add-Oval '352C3F' 8 -1 20.5 25
        $iris = if ($sailor) { New-Wash '0:373645 0.45:315666 1:5DCBB0' } else { New-Wash '0:472D46 0.5:944349 1:FFAD49' }
        Add-Oval $iris 8 0 17 21
        Add-Oval '2D273D' 8 -2 9 14
        Add-Shape '5F48334D' 'M-48,-26 H42 V4 Q2,-11 -48,1 Z'
        Add-Oval 'FFF8E3' 15 -10 5 5
        Add-Oval 'FFF0BA' 1 10 2.5 2.5
        Add-Shape $null 'M7,16 Q16,16 21,8' 'C0FFDC99' 2.5
        $draw.Pop()
        Add-Shape '30243A' 'M-48,-16 Q-42,-10 -34,-15 C-12,-32 30,-29 42,6 C26,-14 4,-28 -29,-10 L-41,-1 Z'
        Add-Shape $null 'M-30,12 Q-20,23 0,22 M32,13 L39,8' '894D4A' 2.3
        Add-Shape $null 'M-29,-25 Q-9,-36 10,-29' 'B16153' 2.7
        if (!$sailor) { Add-Shape '34243C' 'M-50,-20 L-39,-13 L-36,-9 Z M-36,-24 L-29,-18 L-30,-14 Z' }
        $draw.Pop()
        $draw.Pop()
        $draw.Pop()
    }
}

function Add-CharacterACoat {
    $yellow = New-Wash '0:BD573F 0.22:E18247 0.68:FFC05F 1:FFD972' 16
    $ochre = New-Wash '0:984253 0.6:B85A42 1:E68946' 25
    $ink = '432D45'
    # Hood, inner shadow and neck.
    Add-Shape $yellow 'M106,601 Q75,516 135,471 Q197,405 318,428 Q407,418 477,453 Q532,486 514,597 Z' $ink 5
    Add-Shape $ochre 'M130,544 Q177,431 313,464 L418,447 Q514,469 504,585 L360,680 Z'
    Add-Shape 'DD8E73' 'M301,357 L428,409 L419,506 L311,557 L252,484 Q301,449 301,357 Z' $ink 5
    Add-Shape 'B6635E' 'M297,364 Q379,434 423,423 L420,469 L319,456 L285,442 Z'
    # Raincoat and cape.
    Add-Shape $yellow 'M70,1097 L104,837 L122,638 Q136,582 215,542 L318,511 L441,503 L562,576 Q596,595 611,668 L653,1097 Z' $ink 6
    Add-Shape $ochre 'M73,1090 L104,837 L120,655 Q156,663 207,736 Q211,797 187,814 Q217,823 223,841 Q210,890 210,1090 Z'
    Add-Shape 'AD594A' 'M128,696 Q243,692 351,666 L443,694 Q306,712 232,745 Z M422,687 L481,756 L458,1100 H411 Z'
    Add-Shape $yellow 'M121,544 Q181,575 221,558 Q177,528 201,484 Q237,529 335,570 L418,626 L464,541 Q527,528 577,580 Q598,603 629,673 Q532,699 477,674 L448,708 Q331,661 303,673 Q172,707 87,677 Q118,586 121,544 Z' $ink 5
    Add-Shape 'FFD376' 'M97,673 Q221,693 315,660 L438,689 L449,700 L317,672 Q211,708 97,673 Z'
    Add-Shape $null 'M108,662 Q200,684 314,651 L443,684 M471,662 Q532,685 619,663' 'BA6B45' 3
    Add-Shape $null 'M117,705 Q173,757 171,825 Q158,842 119,845 M205,746 Q234,791 207,807 M242,855 Q226,955 247,1080 M559,693 Q530,775 571,816 L585,944 M579,820 L601,813 M457,693 L465,1084' '853D47' 4
    Add-Shape 'FFE398' 'M540,574 Q600,606 622,667 L604,660 Q575,603 540,574 Z M596,685 L612,680 L650,1080 L635,1080 Z'
    Add-Shape $null 'M473,718 L482,1068' 'FFF0A8' 3
    foreach ($y in @(794,891,988)) {
        Add-Oval '694150' 445 $y 11 11
        Add-Oval 'F9CC75' 445 ($y-2) 6.8 6.8
    }
    # A leather satchel crosses the torso.
    Add-Shape '793E48' 'M197,574 Q358,778 584,953 L578,1016 Q327,827 163,603 Z' $ink 4
    Add-Shape $null 'M191,590 Q319,768 578,966 M174,606 Q341,805 574,999' 'CD8261' 3
    Add-Shape 'EBAB65' 'M331,735 L377,778 L339,817 L291,774 Z M331,746 L365,778 L338,805 L305,775 Z' $ink 3
    Add-Shape '67334C' 'M445,1040 L609,918 Q639,907 657,932 L711,1088 H455 Z' $ink 5
    Add-Shape 'AC5949' 'M450,1040 L605,925 Q642,914 650,940 L679,985 Q584,1001 544,1089 H473 Z' $ink 4
    # Scarf with woven stripes and enamel fastening.
    Add-Shape '973950' 'M237,505 C185,610 125,560 66,589 Q15,632 11,692 Q106,648 185,656 Q258,646 305,567 Z' $ink 5
    Add-Shape 'E55C4B' 'M23,673 Q86,593 177,627 Q94,623 23,673 Z M158,605 Q210,593 232,538 Q228,594 158,605 Z'
    Add-Shape $null 'M61,605 Q53,626 85,662 M70,599 Q66,631 96,658' 'F89F6B' 4
    Add-Shape (New-Wash '0:9F3958 0.47:E4504A 1:FF8960' 19) 'M210,468 Q253,415 279,447 Q395,505 437,467 Q466,450 484,483 Q506,510 482,530 Q493,572 436,600 Q308,607 230,554 Q190,521 210,468 Z' $ink 5
    Add-Shape 'AC3E50' 'M234,488 Q349,547 449,508 Q380,561 277,530 L328,570 Q258,553 234,488 Z M476,524 Q426,580 358,581 Q464,603 476,524 Z'
    Add-Shape $null 'M279,462 Q365,510 429,483 M355,549 Q427,561 470,515' 'FFA06D' 4
    Add-Oval 'F8C376' 439 575 26 26 $ink 4
    Add-Oval '286074' 439 575 19 19
    Add-Spark 'FFF1BC' 439 575 1.3
}
function Add-CharacterA {
    New-LessonCanvas 720
    $ink = '25243D'
    $hair = New-Wash '0:252947 0.45:333052 0.8:4D3D65 1:85546A' 12
    Add-Shape $hair 'M487,427 Q588,467 615,421 Q602,475 519,476 Q557,492 555,548 C535,490 476,521 452,464 Q359,497 240,462 C198,532 113,532 45,500 Q76,504 102,473 Q42,482 8,453 C113,474 137,393 150,331 C165,273 130,202 226,125 C276,66 367,44 449,89 Q529,128 536,222 C553,312 511,357 548,411 Q569,446 612,402 Q605,454 487,427 Z' $ink 6
    Add-Shape '5B456C' 'M51,478 C196,452 179,359 182,235 Q257,420 149,461 Q101,482 51,478 Z M502,276 Q539,348 508,377 Q485,412 529,455 Q456,405 502,276 Z'
    Add-Shape $null 'M172,234 C120,337 183,368 73,427 Q42,442 25,424 M210,159 Q130,204 127,267 M537,239 C561,317 525,365 590,385' '403353' 4
    Add-CharacterACoat
    Add-PortraitFace $false
    Add-Shape $hair 'M399,91 C455,69 533,149 514,256 Q498,222 459,193 Q415,234 349,240 Q391,219 405,188 Q321,255 258,253 C239,318 289,390 241,459 Q258,407 234,375 C215,448 165,500 92,504 Q179,456 174,380 C142,283 162,182 230,118 Q308,54 399,91 Z' $ink 4
    Add-Shape '343052' 'M225,246 C186,363 221,404 151,472 Q203,410 183,320 Q174,253 225,246 Z M214,244 C235,284 283,310 286,376 C298,431 248,467 268,519 Q232,492 254,430 Q280,368 214,305 Z'
    Add-Shape '68608C' 'M199,216 Q250,131 325,136 Q274,148 242,189 L273,180 Q259,197 247,209 L275,201 Q232,236 218,233 L227,211 Z M284,177 Q365,119 423,150 L392,153 L413,161 Q356,155 326,177 L337,166 L292,190 L307,174 Z'
    Add-Shape 'B48294' 'M204,198 Q236,166 263,159 L231,181 L254,175 L210,211 Z M318,157 Q370,136 394,151 Q334,151 323,167 Z'
    Add-Shape $null 'M313,94 Q223,125 202,194 M211,262 Q204,310 224,345 M267,280 Q315,242 341,210 M429,151 Q461,163 477,199 M239,403 Q234,447 193,478' '706087' 3
    Add-Shape $null 'M201,260 Q199,308 219,355 M275,237 Q377,205 400,155 M351,227 Q382,205 400,185 M453,140 Q488,149 505,211' '2B263F' 3
    Add-Shape 'E69278' 'M410,82 Q502,89 530,211 Q500,157 485,148 L495,165 Q474,116 410,82 Z'
    Add-Shape $null 'M511,180 Q538,219 524,313 Q514,377 552,398 M450,94 Q513,111 541,198' 'FFE09C' 3
    # A coral blossom and a brass hairpin.
    Add-Shape $null 'M212,207 L277,267 M215,225 L261,268' 'FFD48B' 5
    foreach ($angle in @(0,72,144,216,288)) {
        $draw.PushTransform([RotateTransform]::new($angle,228,239))
        Add-Shape 'FB7560' 'M225,241 Q204,221 216,212 Q226,204 234,214 Q245,203 247,223 Q245,233 225,241 Z' '612C49' 2.5
        $draw.Pop()
    }
    Add-Oval 'FFD984' 228 239 10 10
    Add-Spark 'FFF6D3' 227 237 .7
    Add-Oval 'FFCC79' 244 348 8 8 '452B46' 3
    Add-Shape $null 'M244,353 L244,378' 'FFC478' 3
    Add-Shape '7BD3C3' 'M244,372 Q263,392 244,398 Q225,392 244,372 Z' $ink 3
    Save-LessonCanvas '角色A'
}

if ($Name -in '所有','角色A') { Add-CharacterA }

function Add-CharacterBJacket {
    $ink='20263D'
    $blue=New-Wash '0:253952 0.25:2A556C 0.72:347C83 1:6CA89B' 10
    $light=New-Wash '0:3F657B 0.72:4E9091 1:9BC2A4' 19
    Add-Shape $blue 'M25,1150 L51,735 Q59,601 132,570 L243,509 L435,490 L575,562 Q645,577 663,744 L698,1150 Z' $ink 6
    Add-Shape '2D415F' 'M51,748 Q71,619 128,592 Q195,642 168,814 Q181,864 187,905 L168,1146 H28 Z'
    Add-Shape '43748A' 'M65,722 Q79,597 167,578 L138,606 Q160,633 165,682 L137,648 Q132,744 65,722 Z'
    Add-Shape $null 'M127,608 Q191,671 159,865 Q179,897 171,939 M76,885 Q102,851 131,866 M530,708 Q592,734 569,866 M616,638 L615,793 M664,778 Q610,824 605,905' '243352' 5
    Add-Shape '244059' 'M198,589 L454,1065 L539,733 L517,1131 H254 L234,828 L143,687 Z'
    Add-Shape 'A6CEAC' 'M574,567 Q637,576 649,694 L683,1046 L643,724 Q627,611 574,567 Z'
    Add-Shape '253751' 'M175,549 L237,415 Q255,397 385,416 L467,451 L530,579 L385,672 Z' $ink 5
    Add-Shape 'D4816A' 'M285,363 Q306,462 257,498 Q278,580 410,622 Q439,566 427,437 Z' $ink 6
    Add-Shape 'AC615D' 'M291,392 L421,438 L430,527 Q356,512 285,453 Z'
    Add-Shape 'EBB184' 'M291,485 Q396,552 428,535 L421,602 Q344,590 291,485 Z'
    # Sailor's knit, ribbed neck and stripes.
    Add-Shape (New-Wash '0:A38980 0.4:E5C198 0.9:FFE2AB' 22) 'M232,470 Q280,510 369,555 Q456,543 454,496 L517,630 L421,1066 L240,658 Z' $ink 5
    $draw.PushClip([Geometry]::Parse('M240,517 L487,547 L511,616 L420,1083 L240,684 Z'))
    foreach ($y in @(642,726,810,894,978)) {
        Add-Shape $null "M281,$y q108,48 222,14" '324862' 24
        Add-Shape $null "M281,$($y+24) q108,48 222,14" 'B07662' 4
    }
    $draw.Pop()
    Add-Shape 'F0C99C' 'M244,460 Q381,579 442,499 Q465,506 460,540 Q440,630 270,540 Z' '794454' 4
    Add-Shape $null 'M289,508 l-8,24 M307,518 l-7,24 M327,528 l-8,26 M348,537 l-7,24 M367,542 l-4,25 M389,545 v25 M410,542 l4,24 M428,533 l9,21 M443,520 l11,15' 'B7826D' 3
    # Stiff, turned-up oilskin collar, storm flap and toggles.
    Add-Shape $light 'M183,547 L213,405 Q267,395 322,552 L413,902 L248,669 L272,639 L207,603 Z' $ink 6
    Add-Shape '265166' 'M210,427 Q246,426 288,520 L346,720 L279,629 L224,588 Z'
    Add-Shape '5A9195' 'M277,560 Q293,593 299,651 L275,610 L245,595 Z'
    Add-Shape $light 'M442,581 L455,449 Q492,448 510,472 L554,567 L508,617 L531,649 L417,911 Z' $ink 5
    Add-Shape '245169' 'M466,471 Q507,490 531,560 L493,592 L457,716 Z'
    Add-Shape 'A2C0A8' 'M479,454 Q497,455 512,476 L552,566 L533,577 L524,550 Z'
    Add-Shape $null 'M192,539 L216,481 M229,599 L287,631 L261,667 L389,855 M445,796 L517,650 L497,615 L539,567' '78B1A5' 3
    Add-Shape '2C546B' 'M412,890 L433,874 L435,1156 H387 L389,897 Z' $ink 4
    Add-Shape $null 'M404,925 V1120 M441,887 V1137' '7CA393' 3.5
    foreach ($y in @(927,1038)) {
        Add-Box '23344F' 367 $y 100 28 8
        Add-Box 'CB855E' 382 ($y+3) 66 18 9
        Add-Box 'FFE2A0' 386 ($y+4) 55 5 3
    }
    Add-Shape '243B58' 'M212,795 L320,810 L302,863 L222,851 Z' $ink 4
    Add-Shape $null 'M219,803 L306,815 M227,856 L239,984 Q283,1015 311,980 L308,858' '719790' 3
    Add-Oval 'E4AB74' 268 833 9 9 $ink 3
    # Embroidered navigational star on the sleeve.
    Add-Oval '202E4A' 103 760 42 49 '659193' 4
    Add-Oval $null 103 760 34 40 'E5AD76' 3
    Add-Shape 'FDCF8F' 'M103,726 L110,753 L133,760 L110,766 L103,794 L96,766 L74,760 L96,753 Z'
    Add-Shape 'B56E58' 'M103,726 V760 L110,753 Z M103,794 V760 L96,766 Z M74,760 H103 L96,753 Z M133,760 H103 L110,766 Z'
    Add-Oval 'E79664' 103 760 4 4
}
function Add-CharacterB {
    New-LessonCanvas 720
    $draw.PushTransform([ScaleTransform]::new(-1,1,360,540))
    $draw.PushTransform([TranslateTransform]::new(-8,-31))
    $ink = '292238'
    $hair = New-Wash '0:39253E 0.43:472D42 0.76:764049 1:BD6756' 11
    Add-Shape $hair 'M267,111 Q319,75 392,93 Q502,66 532,174 Q547,227 495,342 L424,382 Q406,328 308,397 L272,433 L271,398 L247,423 L232,394 L203,410 L213,375 Q178,343 168,280 Q137,299 120,291 L164,251 Q139,239 129,215 Q145,226 168,214 Q131,205 129,158 Q142,188 175,182 Q191,129 267,111 Z' $ink 5
    Add-Shape '312137' 'M195,320 L171,239 L254,198 L277,395 L250,419 L245,381 L209,401 L222,370 Z'
    Add-CharacterBJacket
    Add-PortraitFace $true
    Add-Shape $hair 'M206,277 Q163,255 162,195 L144,210 Q151,151 204,127 Q174,117 181,84 Q203,115 246,106 Q274,72 340,86 Q317,70 317,44 Q345,76 387,75 C443,52 497,78 546,136 L511,129 Q545,152 563,216 L527,194 L529,249 Q496,234 479,210 L488,235 Q447,211 431,165 Q400,223 340,229 L377,191 Q314,244 274,237 Q280,274 271,317 Q244,270 206,277 Z' $ink 5
    Add-Shape '43283C' 'M179,226 L222,242 Q273,232 298,191 L298,218 Q376,160 393,118 Q350,208 267,252 L266,289 Q244,263 224,271 Z M424,125 Q458,172 466,195 Q432,176 424,125 Z'
    Add-Shape '874A53' 'M192,177 Q240,119 316,116 L277,138 Q310,136 361,110 Q325,158 257,171 L279,155 L220,182 L235,160 Z M376,104 Q441,72 498,124 L461,111 L484,129 Q413,100 376,104 Z'
    Add-Shape 'B56B61' 'M234,145 L272,130 L247,149 L264,145 L222,161 Z M299,146 Q340,123 369,111 Q343,143 299,146 Z M435,86 Q481,85 518,130 L485,107 Q465,90 435,86 Z'
    Add-Shape $null 'M356,90 Q288,89 251,121 M213,204 L256,185 M276,196 Q333,167 366,133 M392,159 Q387,185 354,214 M474,159 L488,197 M454,123 Q510,135 520,183 M206,213 Q190,189 204,153' '8E5357' 3
    Add-Shape $null 'M193,189 Q131,235 134,280 M234,114 Q275,68 346,85 M341,96 Q314,80 309,57 M446,64 Q504,74 545,116' '4D3043' 3.5
    Add-Shape 'F09D6B' 'M462,77 Q511,86 544,133 L528,126 L555,177 L537,159 Q506,101 462,77 Z M479,172 L526,219 L525,235 Z'
    Add-Shape $null 'M508,119 Q546,156 565,203 M482,176 Q501,203 511,208' 'FFDB8B' 3
    Add-Shape $null 'M235,354 Q244,366 250,358' '2E253E' 5
    Add-Oval 'FFD27D' 239 347 6.5 6.5 $ink 2
    $draw.Pop()
    $draw.Pop()
    Save-LessonCanvas '角色B'
}
if ($Name -in '所有','角色B') { Add-CharacterB }
