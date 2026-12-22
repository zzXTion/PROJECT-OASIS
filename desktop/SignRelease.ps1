param(
 [Parameter(Mandatory=$true)][string]$ReleaseDir,
 [ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$SignThumbprint,
 [uri]$TimestampUrl
)
$ErrorActionPreference='Stop'
$out=(Resolve-Path -LiteralPath $ReleaseDir).Path
if ($SignThumbprint -or $TimestampUrl) {
 if (!$SignThumbprint -or !$TimestampUrl -or !$TimestampUrl.IsAbsoluteUri -or $TimestampUrl.Scheme -ne 'https' -or $TimestampUrl.UserInfo) {
   throw 'Release signing requires both a code signing certificate thumbprint and an HTTPS timestamp server.'
 }
 $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$SignThumbprint" -CodeSigningCert
 if (!$cert -or !$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date) -or $cert.NotBefore -gt (Get-Date)) {
   throw 'A current code signing certificate with a private key is required.'
 }
 $signTool = (Get-Command signtool.exe -CommandType Application | Select-Object -First 1).Source
}
$exe = Join-Path $out 'PROJECT OASIS.exe'
if ($SignThumbprint) {
  & $signTool sign /s My /sha1 $SignThumbprint /fd SHA256 /tr $TimestampUrl.AbsoluteUri /td SHA256 $exe
  if ($LASTEXITCODE) {throw 'SignTool signing failed.'}
  & $signTool verify /pa /tw $exe
  if ($LASTEXITCODE) {throw 'SignTool verification failed.'}
}
$signature=Get-AuthenticodeSignature -LiteralPath $exe
if ($SignThumbprint -and ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $SignThumbprint -or !$signature.TimeStamperCertificate)) {
  throw 'The signature, timestamp or publisher does not match the requested release identity.'
}
if (!$SignThumbprint -and $signature.Status -ne 'NotSigned') {throw 'Unexpected code signing status.'}
$info = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'StartHere.md') -Raw -Encoding UTF8

$info = $info.Replace('{VERSION}',(Get-Item -LiteralPath $exe).VersionInfo.ProductVersion).Replace('{STATUS}',[string]$signature.Status)
$info = $info.Replace('{PUBLISHER}',$(if($SignThumbprint){$signature.SignerCertificate.Subject}else{'-'}))
$info = $info.Replace('{DIGEST}',(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash)
[IO.File]::WriteAllText((Join-Path (Resolve-Path $out).Path '00-START-HERE.txt'),$info,[Text.UTF8Encoding]::new($true))
Write-Host "Authenticode $($signature.Status)"
