using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using JsonMap = System.Collections.Generic.Dictionary<string, object>;

namespace Workshop {
    internal static partial class Profile {
        // Explicit allowlist, not a recursive clone. No source mods, custom plugins,
        // scripts, render cache, profiles from other builds or original links.
        static readonly string[] RunnerFiles = { GarageLauncher.Runtime, Launcher };
        static readonly string[] Required = RunnerFiles.Concat(new[] {
            @"D3D12\D3D12Core.dll", "vise_core.dll", "xinput1_4.dll", "vise-bundle.json",
            @"plugins\vise-vfs.asi", @"profiles\1.0.2.1.json", @"profiles\natives.1.0.2.1.json"
        }).ToArray();
        static readonly string[] RunnerLicenses = {
            "LICENSE", @"licenses\D3D12MA-LICENSE.txt", @"licenses\D3D12MA-NOTICES.txt", @"licenses\VI-Ultrawide-CREDITS.txt"
        };
        static readonly string[] Runtime = {
            "README.md", "CHANGELOG.md", @"licenses\VISE.txt", @"D3D12\LICENSE.txt", @"D3D12\LICENSE-CODE.txt",
            @"plugins\vise-textures.asi", @"plugins\vise-menu.asi"
        };
        static readonly string[] GraphicsRuntime = {
            "SDL3.dll", "sdl3-license.txt",
            @"dlss\nvngx_dlss.dll", @"dlss\nvngx_dlssd.dll", @"dlss\nvngx_latewarp.dll", @"dlss\LICENSE.txt",
            @"streamline\nvngx_dlssg.dll", @"streamline\sl.common.dll", @"streamline\sl.dlss_g.dll", @"streamline\sl.reflex.dll",
            @"streamline\sl.interposer.dll", @"streamline\sl.pcl.dll", @"streamline\3rd-party-licenses.md",
            @"streamline\license.txt", @"streamline\nvngx_dlss.license.txt", @"streamline\reflex.license.txt",
            @"fsr\amd_fidelityfx_framegeneration_dx12.dll", @"fsr\amd_fidelityfx_loader_dx12.dll",
            @"fsr\amd_fidelityfx_upscaler_dx12.dll", @"fsr\LICENSE.md", @"xess\libxell.dll", @"xess\libxess.dll",
            @"xess\libxess_fg.dll", @"xess\LICENSE.txt"
        };

        static void Folder(string root, string relative) {
            string path = Join(root,relative);
            Require(Local(path) != "", "不能向链接目录写入试车文件。");
            Directory.CreateDirectory(path);
            Require(Local(path) != "", "试车目录已变更。");
        }
        static void CopyChecked(string input, string output) {
            Require(IsFile(input) && Local(output) != "", "无法安全复制 " + Path.GetFileName(input));
            Directory.CreateDirectory(Path.GetDirectoryName(output));
            Require(Local(output) != "", "试车目录存在链接。");
            using (var src = File.OpenRead(input))
            using (var file = new FileStream(output,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None))
            using (var sum = SHA256.Create()) {
                src.CopyTo(file);
                file.Flush(true);
                src.Position = file.Position = 0;
                Require(src.Length == file.Length && sum.ComputeHash(src).SequenceEqual(sum.ComputeHash(file)),
                    "副本核验失败，请检查磁盘空间。");
            }
            File.SetLastWriteTimeUtc(output, File.GetLastWriteTimeUtc(input));
        }

        static void AddSaves(string data, Dictionary<string,string> plan) {
            string saves = Join(data, @"7952987A\saves");
            if (!Directory.Exists(saves)) return;
            Require(Local(saves) != "", "存档目录为链接，无法安全复制。");
            var stack = new Stack<string>();
            stack.Push(saves);
            int files = 0;
            while (stack.Count != 0) {
                string dir = stack.Pop();
                foreach (string entry in Directory.EnumerateFileSystemEntries(dir)) {
                    string name = Path.GetFileName(entry);
                    Require(++files < 4096 && Local(entry) != "" && Regex.IsMatch(name,@"^[a-zA-Z0-9_~-]{1,80}$"),
                        "存档中有链接或未知格式，请先检查游戏存档。");
                    if (Directory.Exists(entry)) { stack.Push(entry); continue; }
                    string rel = entry.Substring(data.Length+1);
                    Require(Regex.IsMatch(name,@"^(manifest|blobs|[0-9]+)$"),"未知的存档文件，未创建副本。");
                    plan.Add(@"data\" + rel, entry);
                }
            }
        }

        static string SaveInventory(string data) {
            var files=new Dictionary<string,string>(Same);
            AddSaves(data,files);
            return String.Join("\n",files.OrderBy(p=>p.Key,Same).Select(p=>{
                var f=new FileInfo(p.Value);
                return p.Key+"|"+f.Length+"|"+f.LastWriteTimeUtc.Ticks;
            }));
        }
        // Both isolation paths use the selected local runner. The supplemental
        // packages can supply only Direct3D and VISE, never the launcher.
        static Dictionary<string,string> Plan(Report d, bool inheritSave=true, bool runnerOnly=false) {
            string source = d.pair.runner;
            var files = new Dictionary<string,string>(Same);
            foreach (string name in runnerOnly ? RunnerFiles : Required) {
                Require(Has(source,name), "无法创建独立试车环境，缺少 " + name);
                files.Add(name,Join(source,name));
            }
            foreach (string name in RunnerLicenses.Concat(GraphicsRuntime)) if (Has(source,name)) files.Add(name, Join(source,name));
            if (!runnerOnly) foreach (string name in Runtime) if (Has(source,name)) files.Add(name, Join(source,name));
            foreach (string sub in new [] {"shader-replace", @"shader-replace\nvidia-od"}) {
                string folder = Join(source,sub);
                if (!Directory.Exists(folder)) continue;
                Require(Local(folder) != "", "着色器目录是链接。");
                foreach (string file in Directory.EnumerateFiles(folder)) {
                    string name = Path.GetFileName(file);
                    if (Regex.IsMatch(name,@"^[a-fA-F0-9]{16}\.(compute|vertex|pixel)\.(cbvs|dxil|interface|srvs|tsrvs|tuavs|views)$")) {
                        Require(files.Count < 4096 && IsFile(file), "着色器目录异常。");
                        files.Add(Path.Combine(sub,name),file);
                    }
                }
            }
            if (inheritSave) AddSaves(d.data, files);
            return files;
        }

        static void PrepareConfig(Report d, string stage, string target, Report progress, bool inheritWarm, bool import=false, bool setupMenu=false) {
            JsonMap source = ReadMap(ConfigPath(d.pair.runner));
            if(d.canBootstrap){
                Require(import && (progress==null || progress.isolated) && !inheritWarm && (d.initialConfig=="absent" ? source==null :
                    source!=null && GarageFile.Hash(Utf8.GetBytes(Json.Serialize(source)))==d.initialConfig),
                    "启动器或游戏设置刚刚发生变化，请关闭游戏和启动器后重新检测。");
                if(source==null)source=new JsonMap{{"launch",new JsonMap()}};
            }
            var original = Child(source,"launch");
            Require(original != null, "缺少便携版启动配置。");
            // Preserve ordinary launcher preferences, never external module paths or other profiles.
            var launch = Prefs.Launch(original);
            if(import || setupMenu)launch["disableNativeMods"]=false;
            launch["mfgUnlocker"] = "";
            if (!inheritWarm) launch["prepareMode"] = "full";
            string from=d.canBootstrap?"":Prefs.Controls(d,source);
            string controls = from!="" ? Join(target,"bindings.ini") : "";
            if (controls != "") CopyChecked(from,Join(stage,"bindings.ini"));
            var settings = new JsonMap {
                {"activeProfile","Profile 1"},{"profiles",new JsonMap()},{"launch",launch},
                {"paths",new { gameDir = d.pair.game, dataDir = Join(target,"data"), cacheDir = Join(target,"cache"),
                    larpExe = Join(target,"vodka.exe"), modsDir = Join(target,"mods"),
                    shaderReplace = Join(target,"shader-replace"), bindings = controls }}
            };
            Prefs.Appearance(source,settings);
            if(!settings.ContainsKey("rememberWindowState"))settings["rememberWindowState"]=true;
            var picture=d.canBootstrap?null:Prefs.ForSlot(Join(stage,"data"),d.data,null);
            if(picture!=null)picture.Publish();
            Atomic(Join(stage,Config), Json.Serialize(settings));
            Atomic(Join(stage,"vodka-portable.txt"),"");
            Atomic(Join(stage,"vise.ini"), "[vise]\r\ntick_hz=60\r\ngame_tick=frame\r\nlog_level=info\r\nenable_luau_watch=false\r\n" +
                "enable_plugin_watch=false\r\nenable_save_blob=false\r\nplugins_dir=plugins\r\n");
            Atomic(Join(stage,"vise-vfs.ini"), "[vfs]\r\nenabled=true\r\nmods_dir=mods/rpf\r\nallow_rpf_overrides=false\r\n" +
                "enable_stream_overrides=true\r\nstream_dir=mods/stream\r\nlog_redirects=true\r\n");
            var meta=new JsonMap {
                {"version",1},{"source",import?"":d.pair.runner},{"originalData",d.data},{"originalCache",d.cache},
                {"snapshot",progress!=null ? Stamp(progress.save) : ""},{"warm",inheritWarm ? "inherit" : "fresh"},
                {"bindingsMode",inheritWarm && RomaBindings(d,WarmIdentity(d)) ? "roma75" : "default"},{"created",Stamp(DateTime.Now)}
            };
            if(d.canBootstrap){
                meta["initialRunner"]=d.pair.runner;
                meta["originalData"]=meta["originalCache"]="";
            }else if(import)RecordImport(meta,d);
            Atomic(Join(stage,"workshop-profile.json"),Json.Serialize(meta));
        }

        static bool InitialTrial(Report trial,Report source){
            return trial!=null && trial.isolated && SameBuild(trial,source) && Same.Equals(trial.pair.game,source.pair.game) &&
                Same.Equals(Get(ReadMap(Join(trial.pair.runner,"workshop-profile.json")),"initialRunner"),source.pair.runner);
        }
        static Report FindTrial(string home, Report d) {
            string runners = Join(home,"drives");
            foreach (var sibling in Children(runners)) {
                if (!sibling.EndsWith(".vi", StringComparison.OrdinalIgnoreCase)) continue;
                var meta = ReadMap(Join(sibling,"workshop-profile.json"));
                bool initial=Same.Equals(Get(meta,"initialRunner"),d.pair.runner);
                if (!initial && !Same.Equals(Get(meta,"source"),d.pair.runner) && !Same.Equals(Get(meta,"importRunner"),d.pair.runner)) continue;
                if(initial && !Same.Equals(Get(Child(ReadMap(Join(sibling,Config)),"paths"),"gameDir"),d.pair.game))continue;
                var existing = Scan(d.pair.game,sibling);
                Require(existing.ready && existing.isolated && !existing.locked, "原有的独立试车环境不完整，请先检查配置。");
                // An in-place launcher upgrade reuses the path, but needs its own runtime.
                if(existing.launcherVersion!=d.launcherVersion)continue;
                return existing;
            }
            return null;
        }

        static Report Isolate(string home, Report d, bool inheritSave, bool inheritWarm, bool setupMenu=false, Trial garageTransfer=null) {
            Require(d != null && d.ready && d.portable && !d.isolated && d.data != "",
                "请先选择已配置的便携环境和 VISE 0.9.0。");
            Require(!TrialBusy(), "请先退出游戏并关闭启动器，再创建独立试车环境。");
            string runners = Join(home,"drives");
            Folder(home,"drives");
            Require(FindTrial(home,d)==null,"试车环境已经创建，请重新检测。");
            var progress=garageTransfer!=null?garageTransfer.garage:inheritSave?d:null;
            var plan = Plan(d,inheritSave);
            if(garageTransfer!=null)AddSaves(progress.data,plan);
            string saves = garageTransfer!=null?garageTransfer.garageFiles:inheritSave?SaveInventory(d.data):"";
            var expectedSave = progress!=null ? progress.save : DateTime.MinValue;
            long bytes = plan.Values.Sum(p => new FileInfo(p).Length);
            Require(bytes > 0 && bytes < (2L << 30) && new DriveInfo(home.Substring(0,3)).AvailableFreeSpace > bytes + (512L<<20),
                "运行时文件异常或磁盘空间不足，请预留至少 1 GB 空间。");
            string id = Guid.NewGuid().ToString("N").Substring(0,10);
            string stage = Join(runners,id+".tmp"), final = Join(runners,id+".vi");
            Require(!Directory.Exists(stage) && !Directory.Exists(final),"试车环境目录已存在，请重新操作。");
            Folder(runners,id+".tmp");
            try {
                foreach (string name in new [] { "cache", "data", "logs", "shader-replace", @"mods\stream", @"mods\rpf" }) Folder(stage,name);
                foreach (var item in plan) CopyChecked(item.Value,Join(stage,item.Key));
                if(inheritWarm) CopyWarm(d,Join(stage,"cache"));
                PrepareConfig(d,stage,final,progress,inheritWarm,setupMenu:setupMenu);
                Require(!TrialBusy() && ProgressMatches(progress,saves,Join(stage,"data")) &&
                    LatestSave(Join(stage,"data")) == expectedSave,"检测到游戏活动或存档变动，请退出游戏后重试。");
                Require(Unchanged(d,Scan(d.pair.game,d.pair.runner)) && Local(stage) != "" && Local(final) != "", "试车目录已变更。");
                Directory.Move(stage,final);
                var result = Scan(d.pair.game,final);
                Require(result.ready && result.isolated && SameBuild(result,d) && result.save == expectedSave && Same.Equals(result.data,Join(final,"data")),
                    "独立试车环境未通过回读核验，保留之前的启动配置。");
                return result;
            } catch {
                // Leave other files, even in a failed stage, untouched. Never traverse links or delete the original profile.
                if (Local(stage) != "" && Directory.Exists(stage)) {
                    foreach (string relative in plan.Keys.Concat(new [] {Config,"vodka-portable.txt","vise.ini","vise-vfs.ini","workshop-profile.json","bindings.ini",Join("data",Prefs.Ini)})) {
                        string path = Join(stage,relative);
                        try { if (IsFile(path)) File.Delete(path); } catch { }
                    }
                }
                throw;
            }
        }
    }
}
