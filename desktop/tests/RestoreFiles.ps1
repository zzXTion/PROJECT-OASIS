#requires -Version 7.2
# Run with -Archive pointing at a trusted Windows release ZIP. Never launch the application.
param([Parameter(Mandatory)][string]$Archive)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$IsWindows) { throw 'This test requires Windows and the .NET Framework x64 compiler.' }
$zip = (Get-Item -LiteralPath $Archive).FullName
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
# Framework LoadFile can misclassify a sandbox TEMP path containing '#' as a remote URL.
# Use a disposable directory beside the test in that case, keeping assembly trust checks enabled.
if ($parent.Contains('#')) { $parent = $PSScriptRoot }
$name = 'OasisRestore-' + [guid]::NewGuid().ToString('N')
$root = (New-Item -ItemType Directory -Path (Join-Path $parent $name)).FullName
$oldTemp, $oldTmp = $env:TEMP, $env:TMP
try {
    $env:TEMP = $env:TMP = $root
    $source = Join-Path $root 'Probe.cs'
    $probe = Join-Path $root 'Probe.exe'
    # A separate Framework process loads the isolated EXE without locking it in PowerShell.
    @'
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;

static class Probe {
    const string Exe = "PROJECT OASIS.exe";
    static readonly string App = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
    static readonly string Token = Guid.NewGuid().ToString("N");
    static readonly Dictionary<string, string> Expected = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    static string FileAt(string name) { return Path.Combine(App, name); }
    static string Digest(Stream input) {
        using (input) using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(input));
    }
    static void Require(bool ok, string message) {
        if (!ok) throw new Exception(message);
    }
    static void CheckFiles(string missing = null, string directory = null) {
        int count = Expected.Count - (missing == null ? 0 : 1);
        Require(Directory.GetFileSystemEntries(App).Length == count, "Unexpected files in application directory");
        foreach (var item in Expected) {
            if (item.Key == missing || item.Key == directory) continue;
            Require(Digest(File.OpenRead(FileAt(item.Key))) == item.Value, "Changed contents of " + item.Key);
        }
    }
    static void Run(string archive) {
        Directory.CreateDirectory(App);
        using (var zip = ZipFile.OpenRead(archive)) {
            foreach (var entry in zip.Entries) {
                string name = entry.FullName;
                Require(name == Path.GetFileName(name) && name.Length > 0 && entry.Length > 0, "Expected a flat Windows release");
                Expected.Add(name, Digest(entry.Open()));
            }
            Require(Expected.Count == 12 && Expected.ContainsKey(Exe), "Unexpected Windows package layout");
            zip.GetEntry(Exe).ExtractToFile(FileAt(Exe));
        }
        const string sentinel = "my-project.oasis";
        File.WriteAllText(FileAt(sentinel), Token);
        Expected.Add(sentinel, Digest(File.OpenRead(FileAt(sentinel))));
        var type = Assembly.LoadFile(FileAt(Exe)).GetType("Workshop.OasisRepair", true);
        var method = type.GetMethod("Restore", BindingFlags.Static | BindingFlags.NonPublic, null, Type.EmptyTypes, null);
        Require(method != null && method.ReturnType == typeof(int), "Missing Restore() method");
        Func<int> restore = () => (int)method.Invoke(null, null);
        Require(restore() == 11, "Expected all eleven missing files");
        CheckFiles();
        Require(restore() == 0, "A second restore must be a no-op");
        CheckFiles();
        Console.WriteLine("PASS EXE alone restored all eleven companions with matching SHA-256, second restore returned zero");

        const string edited = "README.md";
        File.WriteAllText(FileAt(edited), "local edit " + Token);
        Expected[edited] = Digest(File.OpenRead(FileAt(edited)));
        Require(restore() == 0, "Unexpected repair of a modified file");
        CheckFiles();
        File.Delete(FileAt("Microsoft.Web.WebView2.Core.dll"));
        Require(restore() == 1, "Expected only the missing DLL");
        CheckFiles();
        Console.WriteLine("PASS selective DLL repair preserved the edited README and unrelated project");

        // The last companion conflicts while another file is missing. Preflight must reject both writes.
        const string missing = "00-START-HERE.txt", conflict = "WebView2Loader.dll";
        File.Delete(FileAt(missing));
        File.Delete(FileAt(conflict));
        Directory.CreateDirectory(FileAt(conflict));
        string marker = Path.Combine(FileAt(conflict), "keep.txt");
        File.WriteAllText(marker, Token);
        try {
            restore();
            throw new Exception("Directory conflict was accepted");
        } catch (TargetInvocationException ex) {
            if (!(ex.InnerException is InvalidDataException)) throw;
        }
        Require(!File.Exists(FileAt(missing)) && File.ReadAllText(marker) == Token, "Conflict caused partial repair or data loss");
        Require(Directory.GetFileSystemEntries(FileAt(conflict)).Length == 1, "Unexpected writes in conflicting directory");
        CheckFiles(missing, conflict);
        Console.WriteLine("PASS conflicting directory rejected before writes, sentinel and all other files intact");
    }
    static int Main(string[] args) {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        try { Run(args[0]); return 0; }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }
}
'@ | Set-Content -LiteralPath $source -Encoding utf8
    Push-Location -LiteralPath $root
    try {
        & $compiler /nologo /platform:x64 /target:exe /codepage:65001 /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/out:$probe" $source
        if ($LASTEXITCODE) { throw 'Restore probe compilation failed.' }
        & $probe $zip
        if ($LASTEXITCODE) { throw 'Missing-file restore regression failed.' }
    } finally {
        Pop-Location
    }
} finally {
    $env:TEMP, $env:TMP = $oldTemp, $oldTmp
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ($resolved -ne (Join-Path $parent $name)) { throw 'Refusing to clean an unexpected directory.' }
    Remove-Item -LiteralPath $resolved -Force -Recurse
}
