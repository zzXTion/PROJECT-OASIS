param(
 [ValidatePattern('^(PROJECT-OASIS|Windows)(-[0-9]+\.[0-9]+\.[0-9]+)?$')][string]$ReleaseFolder='PROJECT-OASIS-0.16.14',
 [ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$SignThumbprint,
 [uri]$TimestampUrl
)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$signing=@{}
if ($SignThumbprint -or $TimestampUrl) {
 if (!$SignThumbprint -or !$TimestampUrl) {throw 'Both signing parameters are required for a release.'}
 $signing=@{SignThumbprint=$SignThumbprint;TimestampUrl=$TimestampUrl}
}
$finishDigest = (Get-FileHash -LiteralPath 'desktop\RomaFinish.lua' -Algorithm SHA256).Hash
if (!(Select-String -LiteralPath 'desktop\ProfileRomaFinish.cs' -SimpleMatch -Quiet -Pattern ('FinishDigest="' + $finishDigest + '"'))) {
  throw 'RomaFinish.lua does not match the approved script.'
}
$version = "1.0.3537.50"
$sha = '5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA'
$vendor = Join-Path $PSScriptRoot 'vendor'
$badgePlugin = Join-Path $vendor 'workshop-badges.asi'
if (!(Test-Path -LiteralPath $badgePlugin)) {
  python -I -B -X utf8 desktop/badges/build.py
  if ($LASTEXITCODE) {throw 'Cannot build badge lookup provider.'}
}
if ((Get-FileHash -LiteralPath $badgePlugin).Hash -ne 'FA9093D721291FA73FC0A3A545FBAC57920AAEF91B0DE99B286295B5E1015F7D') {throw 'Badge provider does not match reviewed build.'}
if (!(Test-Path -LiteralPath (Join-Path $vendor 'workshop-combined.asi'))) {
  python -I -B -X utf8 desktop/badges/build.py --combined
  if ($LASTEXITCODE) {throw 'Cannot build combined texture provider.'}
}
$pins=@{
 'ViceHook.dll'='C9AE4E5CED8BFEDEE8FC0D67368F4AFB9C897617D7A53EB7AA0C94E45FBCF7EA'
 'ViceMenu.asi'='B3EF234E4B024E6AE2AEAADB1112C099C4C126DA7BF40C2C82DDD3CEBE91237D'
 'workshop-combined.asi'='185C9CF1BC717BDD03FBEADF9F8C87CF07EF32C420208F458F3EBB4BA2F7B15D'
}
foreach($name in $pins.Keys){
 $bin=Join-Path $vendor $name
 if((Get-FileHash -LiteralPath $bin -Algorithm SHA256).Hash -ne $pins[$name]){throw "Unexpected component $name"}
}
$zip = Join-Path $vendor 'webview2.zip'
$sdk = Join-Path $vendor 'sdk'
New-Item -ItemType Directory -Force -Path $vendor | Out-Null
if (!(Test-Path -LiteralPath $zip)) {
  Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $zip -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $zip).Hash -ne $sha) { throw 'WebView2 package digest mismatch.' }
Expand-Archive -LiteralPath $zip -DestinationPath $sdk -Force
$out = "dist/$ReleaseFolder"
New-Item -Path $out -ItemType Directory -Force | Out-Null
node .\build.cjs
if ($LASTEXITCODE) { throw 'Frontend failed.' }
$files = @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll')
foreach ($file in $files) { Copy-Item -LiteralPath "$sdk\lib\net462\$file" -Destination "$out\$file" -Force }
Copy-Item -LiteralPath "$sdk\runtimes\win-x64\native\WebView2Loader.dll" -Destination $out -Force
foreach ($file in @('LICENSE.txt','NOTICE.txt')) { Copy-Item -LiteralPath "$sdk\$file" -Destination "$out\WebView2-$file" -Force }
$refs = @('System.dll','System.Core.dll','System.Xml.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','Microsoft.CSharp.dll')
$refs += @($files | ForEach-Object { "$out\$_" })
$opts = @('/nologo','/platform:x64','/target:winexe','/optimize+','/codepage:65001','/win32manifest:desktop\app.manifest','/resource:dist\PROJECT-OASIS.html,VI.html','/main:Workshop.Program',"/out:$out\PROJECT OASIS.exe")
$opts += '/resource:desktop\RomaFinish.lua,VI.RomaFinish.lua'
$opts += '/resource:desktop\Sound.lua,VI.Sound.lua'
$opts += '/resource:desktop\Observe.lua,VI.Observe.lua'
$opts += '/resource:desktop\vendor\workshop-badges.asi,VI.Badges.asi'
$opts += @('/resource:desktop\vendor\ViceHook.dll,VI.Hook.dll','/resource:desktop\vendor\ViceMenu.asi,VI.Menu.asi','/resource:desktop\vendor\workshop-combined.asi,VI.Combined.asi')
$opts += @($refs | ForEach-Object { "/reference:$_" })
& "$PSScriptRoot\Icon.ps1" -Target "$vendor\VI.ico"
$opts += "/win32icon:$vendor\VI.ico"
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @opts 'desktop\*.cs'
if ($LASTEXITCODE) { throw 'Windows build failed.' }
& "$PSScriptRoot\SignRelease.ps1" -ReleaseDir $out @signing
Copy-Item -LiteralPath 'desktop\README-en.md' -Destination "$out\README-en.md" -Force
Copy-Item -LiteralPath 'desktop\README.md' -Destination "$out\README.md" -Force
Copy-Item -LiteralPath 'desktop\badges\sdk\LICENSE' -Destination "$out\VISE-SDK-LICENSE.txt" -Force
Copy-Item -LiteralPath 'desktop\menu\LICENSE' -Destination "$out\ViceHook-LICENSE.txt" -Force
Copy-Item -LiteralPath 'desktop\menu\NOTICE.md' -Destination "$out\ViceHook-NOTICE.md" -Force
$release=@('ViceHook-LICENSE.txt','ViceHook-NOTICE.md','PROJECT OASIS.exe','WebView2Loader.dll','WebView2-LICENSE.txt','WebView2-NOTICE.txt','VISE-SDK-LICENSE.txt','README.md','README-en.md') + $files
$release+='00-START-HERE.txt'
$allow=@($release | ForEach-Object {Join-Path $out $_})
$archive="dist\$ReleaseFolder-Windows-x64.zip"
Compress-Archive -LiteralPath $allow -DestinationPath $archive -Force
$digest=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
Set-Content -LiteralPath "$archive.sha256" -Value "$digest  $ReleaseFolder-Windows-x64.zip" -Encoding Ascii
Write-Host "ZIP SHA256 $digest"
Write-Host "Built $out\PROJECT OASIS.exe"
