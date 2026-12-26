#Requires -Version 7.2
param([Parameter(Mandatory)][string]$Archive)

$ErrorActionPreference = 'Stop'
$legacyHash = '0182186D8A4BB32F61E99C2F864D1FB70A4653BDC68B4DDEA25B2464C4F64A51'
$releaseHashes = @('43EC2C536A80036D5475521498641EF806B31BDE9B703772254144E06EBE0A93', '80DD6F3E931D6A8B34A837678A3F87378CA70C1358F33B60F350E73AE603C5B4')
$plugins = @{
    'VI.Hook.dll'     = @('ViceHook.dll',          'C9AE4E5CED8BFEDEE8FC0D67368F4AFB9C897617D7A53EB7AA0C94E45FBCF7EA')
    'VI.Badges.asi'   = @('workshop-badges.asi',   'FA9093D721291FA73FC0A3A545FBAC57920AAEF91B0DE99B286295B5E1015F7D')
}

# Verify the full release and read the EXE from the same open file.
$file = [IO.File]::OpenRead((Resolve-Path -LiteralPath $Archive).ProviderPath)
$zip = $pe = $null
$exe = [IO.MemoryStream]::new()
$payloads = @{}
try {
    $digest = (Get-FileHash -InputStream $file -Algorithm SHA256).Hash
    if ($digest -in $releaseHashes) {
        $plugins['VI.Menu.asi'] = @('ViceMenu.asi', 'E73C19CC96D9116A2673D99301C86DEE5EB795F7B268CA1FCBF5A2DC3306350F')
    } elseif ($digest -ne $legacyHash) {
        throw 'Expected the original 1.1.1, 1.1.0 or legacy 0.16.8 Windows ZIP. SHA-256 mismatch.'
    }
    $file.Position = 0
    $zip = [IO.Compression.ZipArchive]::new($file, [IO.Compression.ZipArchiveMode]::Read)
    $entry = $zip.GetEntry('PROJECT OASIS.exe').Open()
    try { $entry.CopyTo($exe) } finally { $entry.Dispose() }

    # Read length-prefixed CLI resources without loading or running the assembly.
    $exe.Position = 0
    $pe = [System.Reflection.PortableExecutable.PEReader]::new($exe)
    $metadata = [System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe)
    $directory = $pe.PEHeaders.CorHeader.ResourcesDirectory
    $data = $pe.GetSectionData($directory.RelativeVirtualAddress)
    foreach ($handle in $metadata.ManifestResources) {
        $resource = $metadata.GetManifestResource($handle)
        $name = $metadata.GetString($resource.Name)
        if (!$plugins.ContainsKey($name)) { continue }
        if (!$resource.Implementation.IsNil) { throw "Expected embedded resource $name" }
        $reader = $data.GetReader($resource.Offset, $directory.Size - $resource.Offset)
        $bytes = $reader.ReadBytes($reader.ReadInt32())
        if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)) -ne $plugins[$name][1]) {
            throw "SHA-256 mismatch for $name"
        }
        $payloads.Add($name, $bytes)
    }
    if ($payloads.Count -ne $plugins.Count) { throw 'Missing required plugin resources.' }
} finally {
    if ($pe) { $pe.Dispose() }
    $exe.Dispose()
    if ($zip) { $zip.Dispose() }
    $file.Dispose()
}

# Reject redirected paths and conflicting files before writing anything.
$vendor = [IO.DirectoryInfo]::new((Join-Path $PSScriptRoot 'vendor'))
for ($dir = $vendor; $dir; $dir = $dir.Parent) {
    if ($dir.Exists -and ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing linked directory $dir"
    }
}
$pending = @{}
foreach ($name in $plugins.Keys) {
    $filename, $hash = $plugins[$name]
    $path = Join-Path $vendor.FullName $filename
    if (Test-Path -LiteralPath $path) {
        $item = Get-Item -LiteralPath $path -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $hash) {
            throw "Refusing to replace $path"
        }
    } else {
        $pending[$path] = $payloads[$name]
    }
}
$vendor.Create()
foreach ($path in $pending.Keys) {
    $output = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $output.Write($pending[$path], 0, $pending[$path].Length) } finally { $output.Dispose() }
}
Write-Output "Verified $($plugins.Count) plugins in desktop/vendor. Restored $($pending.Count)."
