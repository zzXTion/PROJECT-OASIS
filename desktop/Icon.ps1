# One vector mark, rendered into PNG-backed ICO entries at build time.
param([Parameter(Mandatory=$true)][string]$Target)
Add-Type -AssemblyName System.Drawing
$sizes = @(16,20,24,32,40,48,64,96,128,256)
$images = [System.Collections.Generic.List[byte[]]]::new()
$brand=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot '..\src\ui\11-oasis-brand.js')
$petals=[regex]::Matches($brand,"'M[0-9 ]+ L[0-9 ]+(?: C[0-9 ]+)+ Z'")
if ($petals.Count -ne 4) { throw 'PROJECT OASIS icon paths are missing.' }
$glyph=[Drawing.Drawing2D.GraphicsPath]::new()
foreach ($petal in $petals) {
    # Mark commands are a move, one line and cubic Bezier segments.
    $points=[single[]]([regex]::Matches($petal.Value,'[0-9]+') | ForEach-Object { $_.Value })
    if (($points.Length - 4) % 6 -ne 0) { throw 'Invalid icon curve.' }
    $glyph.StartFigure()
    $glyph.AddLine($points[0],$points[1],$points[2],$points[3])
    for ($j=4; $j -lt $points.Length; $j+=6) {
        $glyph.AddBezier($points[$j-2],$points[$j-1],$points[$j],$points[$j+1],
                         $points[$j+2],$points[$j+3],$points[$j+4],$points[$j+5])
    }
    $glyph.CloseFigure()
}
$layout=[Drawing.Drawing2D.Matrix]::new(.53,0,0,.544,38,38)
$glyph.Transform($layout)
$layout.Dispose()
$shape=[Drawing.Drawing2D.GraphicsPath]::new()
foreach ($arc in @(@(2,2,180),@(114,2,270),@(114,114,0),@(2,114,90))){
    $shape.AddArc($arc[0],$arc[1],84,84,$arc[2],90)
}
$shape.CloseFigure()
$base=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(12,11,11))
$accent=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(255,88,9))
$edge=[Drawing.Pen]::new([Drawing.Color]::FromArgb(162,159,157),2)
foreach ($side in $sizes) {
    # Supersample, especially for small taskbar and file explorer icons.
    $large=[Drawing.Bitmap]::new(($side*4),($side*4))
    $canvas=[Drawing.Graphics]::FromImage($large)
    $canvas.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $canvas.ScaleTransform(($side/50.0),($side/50.0))
    $canvas.FillPath($base,$shape)
    $canvas.DrawPath($edge,$shape)
    $canvas.FillPath($accent,$glyph)
    $bitmap=[Drawing.Bitmap]::new($side,$side)
    $output=[Drawing.Graphics]::FromImage($bitmap)
    $output.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $output.PixelOffsetMode=[Drawing.Drawing2D.PixelOffsetMode]::Half
    $output.DrawImage($large,0,0,$side,$side)
    $buffer=[IO.MemoryStream]::new()
    $bitmap.Save($buffer,[Drawing.Imaging.ImageFormat]::Png)
    $images.Add($buffer.ToArray())
    foreach ($resource in @($buffer,$output,$bitmap,$canvas,$large)){$resource.Dispose()}
}
foreach ($resource in @($edge,$base,$accent,$shape,$glyph)){$resource.Dispose()}
$writer=[IO.BinaryWriter]::new([IO.File]::Create($Target))
try{
    $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$sizes.Length)
    $pos=6+16*$sizes.Length
    for($i=0;$i -lt $images.Count;$i++){
        $writer.Write([byte]($sizes[$i]%256));$writer.Write([byte]($sizes[$i]%256))
        $writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]32)
        $writer.Write([int]$images[$i].Length);$writer.Write([int]$pos)
        $pos+=$images[$i].Length
    }
    foreach($entry in $images){$writer.Write($entry)}
}finally{$writer.Dispose()}
