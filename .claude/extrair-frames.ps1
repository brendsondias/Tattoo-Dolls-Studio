# Extrai quadros de um vídeo usando o decodificador do próprio Windows (sem ffmpeg).
# Uso: powershell -File .claude\extrair-frames.ps1 -Video caminho.mp4 -OutDir pasta -Fps 20 -Width 576 -Height 1024 -Quality 62
param(
  [string]$Video,
  [string]$OutDir,
  [double]$Fps = 20,
  [int]$Width = 576,
  [int]$Height = 1024,
  [long]$Quality = 62,
  [int]$Max = 0,
  # recorte vertical opcional (frações da altura): ex. -CropTop 0.34 -CropH 0.32 pega a faixa do meio
  [double]$CropTop = 0,
  [double]$CropH = 0,
  # recorte horizontal opcional (frações da largura): ex. -CropLeft 0.3 -CropW 0.4 pega a faixa central
  [double]$CropLeft = 0,
  [double]$CropW = 0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Media.Editing.MediaClip, Windows.Media.Editing, ContentType = WindowsRuntime]
[void][Windows.Media.Editing.MediaComposition, Windows.Media.Editing, ContentType = WindowsRuntime]

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(-1); $t.Result
}

$Video = (Resolve-Path $Video).Path
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Video)) ([Windows.Storage.StorageFile])
$clip = Await ([Windows.Media.Editing.MediaClip]::CreateFromFileAsync($file)) ([Windows.Media.Editing.MediaClip])
$comp = New-Object Windows.Media.Editing.MediaComposition
[void][System.Collections.Generic.ICollection[Windows.Media.Editing.MediaClip]].GetMethod('Add').Invoke($comp.Clips, @($clip))
$dur = $clip.OriginalDuration.TotalSeconds
$total = [int][Math]::Floor($dur * $Fps)
if ($Max -gt 0) { $total = [Math]::Min($total, $Max) }

New-Item -ItemType Directory -Force $OutDir | Out-Null
$OutDir = (Resolve-Path $OutDir).Path
$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), $Quality

for ($i = 0; $i -lt $total; $i++) {
  $ts = [TimeSpan]::FromSeconds(($i + 0.5) / $Fps)
  $stream = Await ($comp.GetThumbnailAsync($ts, $Width, $Height, [Windows.Media.Editing.VideoFramePrecision]::NearestFrame)) ([Windows.Graphics.Imaging.ImageStream])
  $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
  $img = [System.Drawing.Image]::FromStream($net)
  if ($CropH -gt 0 -or $CropW -gt 0) {
    $y = 0; $h = $img.Height; $x = 0; $w = $img.Width
    if ($CropH -gt 0) { $y = [int]($img.Height * $CropTop); $h = [int]($img.Height * $CropH) }
    if ($CropW -gt 0) { $x = [int]($img.Width * $CropLeft); $w = [int]($img.Width * $CropW) }
    $rect = New-Object System.Drawing.Rectangle $x, $y, $w, $h
    $corte = ([System.Drawing.Bitmap]$img).Clone($rect, $img.PixelFormat)
    $img.Dispose(); $img = $corte
  }
  $img.Save((Join-Path $OutDir ('frame_{0:D4}.jpg' -f ($i + 1))), $enc, $ep)
  $img.Dispose(); $net.Dispose(); $stream.Dispose()
}
"duracao=$dur frames=$total"
