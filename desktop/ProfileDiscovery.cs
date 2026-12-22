using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using JsonMap = System.Collections.Generic.Dictionary<string, object>;

namespace Workshop {
    internal static partial class Profile {
        static readonly List<Report> Options = new List<Report>();
        static string Site;
        static Report Draft;

        static string[] Children(string path) {
            try {
                return Directory.EnumerateDirectories(path).Take(320)
                    .Where(dir => {
                        try { return (File.GetAttributes(dir) & (FileAttributes.System | FileAttributes.ReparsePoint)) == 0; }
                        catch { return false; }
                    }).ToArray();
            } catch { return new string[0]; }
        }
        static void Remember(Report data) {
            Report old = Options.Find(o => o.pair.Equal(data.pair));
            if (old != null) { data.id = old.id; Options[Options.IndexOf(old)] = data; }
            else Options.Add(data);
            Draft = data;
        }
        static Report Reload(Report data) {
            Report current = Scan(data.pair.game, data.pair.runner);
            Remember(current);
            return current;
        }
        static void Discover(string home) {
            Options.Clear();
            var found = new HashSet<string>(Same);
            var games = new HashSet<string>(Same);
            // Bounded discovery: common install paths, one level below drive roots,
            // and explicitly saved folders. No scanning full drives or network shares.
            Action<string> check = p => {
                if (File.Exists(Join(p,Launcher)) && Local(p) != "") found.Add(p);
                if (File.Exists(Join(p,Master)) && Local(p) != "") games.Add(p);
            };
            foreach (var drive in DriveInfo.GetDrives()) {
                try {
                    if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
                    foreach (string p in Children(drive.RootDirectory.FullName)) {
                        check(p); check(Join(p,"Runner"));
                        if (Same.Equals(Path.GetFileName(p),"Games"))
                            foreach (string inner in Children(p)) { check(inner); check(Join(inner,"Runner")); }
                    }
                } catch { }
            }
            foreach (var root in new [] { Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.ProgramFiles,
                Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.DesktopDirectory }) {
                var path = Environment.GetFolderPath(root);
                foreach (string sub in new [] { "VODKA", "vodka-win64", @"Programs\VODKA", "GTA6", @"GTA6\Runner" }) check(Join(path,sub));
            }
            string downloads=Join(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),"Downloads");
            foreach(string sub in new[]{"VODKA","vodka-win64",@"GTA6\Runner"})check(Join(downloads,sub));
            foreach (string p in Children(Join(home,"drives")))
                if (Has(p,"workshop-profile.json") && p.EndsWith(".vi",StringComparison.OrdinalIgnoreCase)) check(p);
            var saved = Saved(home);
            if (saved != null) {
                if (saved.runner != "") found.Add(saved.runner);
                if (saved.game != "") games.Add(saved.game);
            }
            foreach (string p in found.Take(80)) {
                var d = Scan(null, p);
                if (!d.hasLauncher) continue;
                if (d.pair.game == "") {
                    string sibling = Join(Path.GetDirectoryName(p),"Game");
                    if (Has(sibling, Master)) d = Scan(sibling,p);
                    else if (games.Count == 1) d = Scan(games.First(),p);
                }
                Options.Add(d);
            }
            // Prefer an explicitly confirmed profile, then the most recently used working pair.
            if (Options.Count == 0) foreach (string p in games.Take(20)) Options.Add(Scan(p,""));
            Options.Sort((a,b) => {
                int test = b.ready.CompareTo(a.ready);
                if (test == 0) test = b.activity.CompareTo(a.activity);
                return test != 0 ? test : b.save.CompareTo(a.save);
            });
            if (saved != null) Remember(Scan(saved.game,saved.runner));
            else Draft = Options.Count == 0 ? Scan("","") : Options[0];
        }
        static Report Choose(bool game) {
            using (var picker = new FolderBrowserDialog()) {
                picker.Description = game ? LocalText("选择含 levels.rpf 的 GTA6 游戏目录","Choose the GTA6 folder containing levels.rpf") : LocalText("选择含 vodka-launcher.exe 的启动器目录","Choose the folder containing vodka-launcher.exe");
                picker.ShowNewFolderButton = false;
                picker.SelectedPath = game ? Draft.pair.game : Draft.pair.runner;
                if (picker.ShowDialog() != DialogResult.OK) return null;
                string path = Local(picker.SelectedPath);
                Require(path != "" && Directory.Exists(path), "请选择本机磁盘上的普通文件夹。");
                string required = game ? Master : Launcher;
                if (!Has(path,required)) path = Join(path, game ? "Game" : "Runner");
                Require(Has(path,required), "所选文件夹中没有 " + required + "。");
                var d = game ? Scan(path,Draft.pair.runner) : Scan(null,path);
                if (!game && d.pair.game == "") d = Scan(Draft.pair.game,path);
                return d;
            }
        }

        static void Confirm(string home, Report d) {
            Require(d.hasGame && d.compatible, "请先选定 1.0.2.1 的完整游戏目录。");
            if (d.pair.runner != "") Require(d.hasLauncher && d.matched,"启动器尚未正确指向该游戏，请在 VODKA 中保存路径后重新检测。");
            Atomic(Settings(home), Json.Serialize(new {game = d.pair.game, runner = d.pair.runner, d.data, d.cache}));
            Remember(d);
        }
        static object Describe(string home, Report d) {
            bool previous = d.pair.Equal(Saved(home));
            bool saved = previous && CurrentPaths(home,d) && (d.pair.runner == "" || d.matched);
            string warning = previous && !CurrentPaths(home,d)
                ? "存档或缓存位置已改变。请先确认配置再保存。 " + d.warning : d.warning;
            return new {
                saved, game = d.pair.game, runner = d.pair.runner, launcher = Join(d.pair.runner,Launcher),
                d.data, d.cache, d.version, gameVersion = d.version, d.launcherVersion, d.viseVersion,
                d.hasGame, d.hasLauncher, d.hasVise, hasSave = d.save != DateTime.MinValue, d.compatible,
                d.matched, d.ready, d.hasLevels, d.hasPacks, d.hasHandling, warning, d.locked, d.isolated,
                hasMenu = DynamicMenu(d.pair.runner),
                setup=Setup.Describe(home,d,saved,TrialBusy()),
                vice = saved && d.isolated ? ViceState(home,d) : null,
                preferences = saved && d.isolated ? Preferences(home,d) : null,
                canIsolate = (d.ready && d.portable && !d.isolated && d.data != "") || Setup.CanPrepare(d),
                saveTime = Stamp(d.save), running = TrialGameRunning(), launcherOpen = Active("vodka-launcher",null), associated = Associated(),
                shortcut = Shortcut(false,""), canOriginal = saved && OriginalRunner(home,d) != "",
                id = d.id, label = d.Label,
                choices = Options.Where(o => o.pair.runner != "" || o.pair.game != "")
                    .Select(o => new { o.id, label = o.Label, o.pair.game, o.pair.runner, saveTime = Stamp(o.save), o.isolated, o.locked }).ToArray()
            };
        }
        public static object Handle(string action, string home, JsonMap args) {
            lock (Sync) {
                if (!Same.Equals(Site, home)) { Draft = null; Site = home; Options.Clear(); Session = null; }
                switch (action) {
                    case "setupLink": return Setup.Open(Get(args,"key"));
                    case "setupDownload": return Setup.Download(home,Get(args,"key"));
                    case "launch": return Start(home,Get(args,"observe")!="off");
                    case "setupInstall":
                    case "originals": case "changeOriginals": case "mergePreferences": case "restoreVice":
                        Require(Draft!=null && Draft.id==Get(args,"id") && Draft.pair.Equal(Saved(home)) && CurrentPaths(home,Draft),
                            "试车配置已切换，请刷新车库后重新确认。");
                        if(action=="setupInstall"){
                            Require(Get(args,"key")=="" || Get(args,"key")=="menu" || Get(args,"key")=="hook","不支持的本地配置操作。");
                            return Setup.Install(home);
                        }
                        if(action=="originals")return Originals.Describe(home,Confirmed(home));
                        if(action=="changeOriginals")return Originals.Change(home,Confirmed(home),Get(args,"key"),Get(args,"mode"));
                        if(action=="mergePreferences")return MergePreferences(home);
                        return RestoreVice(home);
                    case "status": return Status(home);
                    case "associate": return Associate();
                    case "shortcuts": return CreateLinks(home);
                }
                string id = Get(args,"id");
                if (Draft == null || (action == "detect" && id == "")) Discover(home);
                switch (action) {
                    case "current":
                        var d = Confirmed(home);
                        if (d != null) Remember(d);
                        else if(Draft!=null)Reload(Draft);
                        break;
                    case "detect":
                        if (id != "") {
                            var entry = Options.Find(o => o.id == id);
                            Require(entry != null, "检测结果已更新，请重新选择启动器。");
                            Reload(entry);
                        }
                        break;
                    case "chooseGame":
                    case "chooseRunner":{
                        string forTrial=Get(args,"forTrial");
                        if(forTrial!="")Require(action=="chooseRunner" && forTrial==Draft.id && Draft.isolated &&
                            Draft.pair.Equal(Saved(home)) && CurrentPaths(home,Draft),"试车配置已切换，请刷新车库后重新确认。");
                        var chosen=Choose(action=="chooseGame");
                        if(forTrial!="")return chosen==null?null:TrialOptions(home,Draft,chosen);
                        if(chosen!=null)Remember(chosen);
                        break;
                    }
                    case "save":
                        Require(id == "" || id == Draft.id, "请确认当前选择的目录。");
                        Confirm(home, Scan(Draft.pair.game,Draft.pair.runner));
                        break;
                    case "trial": return TrialOptions(home,Draft);
                    case "isolate": ApplyTrial(home,args); break;
                    default: throw new InvalidOperationException("不支持的本地配置操作。");
                }
                return Describe(home,Draft);
            }
        }
    }
}
