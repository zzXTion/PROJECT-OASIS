using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Xml;
using JsonMap = System.Collections.Generic.Dictionary<string, object>;

namespace Workshop {
    // Never use a path supplied by a web message. Selection IDs are opaque,
    // local to this process and invalidated on a new discovery scan.
    internal static partial class Profile {
        const string Config = "launcher-config.json", Launcher = "vodka-launcher.exe";
        const string Master = "game_scarlett_master.exe", Supported = "1.0.2.1";
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
        static readonly object Sync = new object();
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1048576, RecursionLimit = 24 };
        static readonly StringComparer Same = StringComparer.OrdinalIgnoreCase;
        static string Join(string root, string leaf) { return String.IsNullOrEmpty(root) ? "" : Path.Combine(root, leaf); }
        static string Get(JsonMap data, string key) {
            object obj;
            return data != null && data.TryGetValue(key, out obj) ? obj as string ?? "" : "";
        }
        static JsonMap Child(JsonMap data, string key) {
            object obj;
            return data != null && data.TryGetValue(key, out obj) ? obj as JsonMap : null;
        }
        static void Require(bool valid, string message) { if (!valid) throw new InvalidOperationException(message); }

        static string Local(string path) {
            try {
                if (String.IsNullOrEmpty(path) || path.Length < 3 || path[1] != ':' ||
                        (path[2] != '\\' && path[2] != '/') || path.IndexOf(':', 2) >= 0) return "";
                string full = Path.GetFullPath(path);
                if (full.Length <= 3 || new DriveInfo(full.Substring(0, 3)).DriveType != DriveType.Fixed) return "";
                full = full.TrimEnd('\\');
                for (string p = full; p != null && p.Length > 3; p = Path.GetDirectoryName(p)) {
                    if ((File.Exists(p) || Directory.Exists(p)) && (File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0) return "";
                }
                return full;
            } catch { return ""; }
        }
        static bool IsFile(string path) { return File.Exists(path) && Local(path) != ""; }
        static bool Has(string root, string leaf) { return IsFile(Join(root, leaf)); }
        static bool Size(string root, string file, long size) {
            string path = Join(root, file);
            return IsFile(path) && new FileInfo(path).Length == size;
        }
        static JsonMap ReadMap(string file) {
            if (!IsFile(file) || new FileInfo(file).Length > 1048576) return null;
            return Json.Deserialize<JsonMap>(File.ReadAllText(file, Encoding.UTF8));
        }
        static void Atomic(string file, string text) {
            Require(Local(file) != "", "工坊目录包含链接或不在本地磁盘。");
            string temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            using (var fs = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                byte[] bytes = Utf8.GetBytes(text);
                fs.Write(bytes, 0, bytes.Length);
                fs.Flush(true);
            }
            if (File.Exists(file)) File.Replace(temp, file, null);
            else File.Move(temp, file);
        }
        static string Version(string game) {
            string file = Join(game, "appxmanifest.xml");
            if (!IsFile(file) || new FileInfo(file).Length > 1048576) return "";
            var opts = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null };
            using (var xml = XmlReader.Create(file, opts)) {
                while (xml.Read()) if (xml.NodeType == XmlNodeType.Element && xml.LocalName == "Identity") return xml.GetAttribute("Version") ?? "";
            }
            return "";
        }
        static string DataPath(JsonMap paths, string runner, string name) {
            string value = Get(paths, name + "Dir");
            if (value != "") return Local(value);
            string beside = Join(runner, name);
            if (runner == "" || Directory.Exists(beside)) return Local(beside);
            return Local(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "larp", name));
        }
        static DateTime LatestSave(string data) {
            DateTime recent = DateTime.MinValue;
            string root = Join(data, @"7952987A\saves");
            if (!Directory.Exists(root) || Local(root) == "") return recent;
            IEnumerable<string> cells = new [] { root };
            foreach (string mask in new [] { "*", "*", "SARC*", "v*" })
                cells = cells.SelectMany(p => Directory.EnumerateDirectories(p, mask).Take(128)).Where(p => Local(p) != "").Take(512);
            foreach (string cell in cells) {
                string file = Path.Combine(cell, "0");
                if (IsFile(file) && new FileInfo(file).Length > 0 && Has(cell,"manifest") && Has(cell,"blobs")) {
                    var t = File.GetLastWriteTime(file);
                    if (t > recent) recent = t;
                }
            }
            return recent;
        }
        static string Stamp(DateTime when) { return when == DateTime.MinValue ? "" : when.ToString("yyyy-MM-dd HH:mm:ss"); }

        sealed class Pair {
            public string game, runner;
            public Pair(string g, string r) { game = g; runner = r; }
            public bool Equal(Pair other) { return other != null && Same.Equals(game, other.game) && Same.Equals(runner, other.runner); }
        }
        sealed class Report {
            public Pair pair;
            public string data = "", cache = "", version = "", launcherVersion = "", viseVersion = "", warning = "";
            public bool hasGame, hasLauncher, hasVise, compatible, matched, hasLevels, hasPacks, hasHandling, locked, portable, isolated;
            public bool ready { get { return hasLauncher && hasGame && matched && compatible && hasVise; } }
            public DateTime save, activity;
            public string id = Guid.NewGuid().ToString("N");
            public string Label {
                get {
                    if (isolated) return "我的车库 · 独立试车";
                    string path = pair.runner != "" ? pair.runner : pair.game;
                    return Same.Equals(Path.GetFileName(path), "Runner") ? Path.GetFileName(Path.GetDirectoryName(path)) : Path.GetFileName(path);
                }
            }
        }
        static string ConfigPath(string runner) {
            if (runner == "") return "";
            string here = Join(runner, Config);
            if (Has(runner, "vodka-portable.txt")) return here;
            foreach (var folder in new [] { Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.ApplicationData })
                foreach (string name in new [] { "vodka", "larp", "VODKA Launcher" }) {
                    string file = Path.Combine(Environment.GetFolderPath(folder), name, Config);
                    if (IsFile(file)) return file;
                }
            return here;
        }

        static Report Scan(string game, string runner) {
            var d = new Report();
            runner = Local(runner);
            var issues = new List<string>();
            try {
                var paths = Child(ReadMap(ConfigPath(runner)), "paths");
                string configured = Local(Get(paths, "gameDir"));
                if (String.IsNullOrEmpty(game)) game = configured;
                string exe = Join(runner, "vodka.exe");
                d.matched = configured.Length > 0 && Same.Equals(configured, Local(game)) &&
                    (Get(paths,"larpExe") == "" || Same.Equals(Local(Get(paths,"larpExe")), exe));
                d.portable = Has(runner, "vodka-portable.txt");
                d.data = DataPath(paths, runner, "data");
                d.cache = DataPath(paths, runner, "cache");
                if (d.data == "" || d.cache == "") d.matched = false;
                if (IsFile(exe) && Has(runner, Launcher)) {
                    var vi = FileVersionInfo.GetVersionInfo(Join(runner, Launcher));
                    d.launcherVersion = vi.ProductVersion ?? "";
                    d.hasLauncher = Same.Equals(vi.FileDescription, "VODKA") && d.launcherVersion != "";
                }
                d.isolated = Has(runner,"workshop-profile.json");
                if (d.isolated && (!SlotPath(runner,d.data,"data") || !SlotPath(runner,d.cache,"cache")
                    || !Same.Equals(Local(Get(paths,"modsDir")),Join(runner,"mods")) || !d.portable)) {
                    d.matched = false;
                    issues.Add("独立配置的存档、缓存或模组目录已改动，请检查工坊试车目录。");
                }
                d.locked = runner != "" && Directory.EnumerateFiles(runner, "native*.json").Any();
                if (Has(runner,@"logs\launcher.log")) d.activity = File.GetLastWriteTime(Join(runner, @"logs\launcher.log"));
                var bundle = ReadMap(Join(runner,"vise-bundle.json"));
                d.viseVersion = Get(bundle,"version");
                d.hasVise = d.viseVersion == "0.9.0" && Get(bundle,"target_build") == Supported && Has(runner,"vise_core.dll") &&
                    Has(runner,"xinput1_4.dll") && Has(runner,@"plugins\vise-vfs.asi") && Has(runner,"vise.ini");
            } catch { issues.Add("无法读取启动器设置或 VISE 清单。"); }
            game = Local(game);
            d.pair = new Pair(game,runner);
            try {
                d.hasGame = Has(game, Master);
                d.version = Version(game);
                d.hasLevels = Size(game,"levels.rpf",76155065056L);
                d.hasPacks = Size(game,"packs.rpf",4798213264L);
                d.hasHandling = Size(game,"data.rpf",481544304L);
                d.compatible = d.hasGame && d.version == Supported && d.hasLevels && d.hasPacks && d.hasHandling;
                d.save = LatestSave(d.data);
            } catch { issues.Add("部分本地文件无法读取，请检查文件夹权限。"); }
            if (!d.hasGame) issues.Add("请选择包含游戏文件的目录。");
            else if (!d.compatible) issues.Add("需要 1.0.2.1 和匹配的 levels、packs、data 资源。");
            if (!d.hasLauncher) issues.Add("请选择包含 VODKA 启动器和运行程序的目录。");
            else {
                if (!d.matched) issues.Add("请在启动器中确认游戏目录和运行程序，再重新检测。");
                if (!d.hasVise) issues.Add("未找到匹配的 VISE 0.9.0 和流式加载组件。");
                if (d.locked) issues.Add("此配置有固定的文件校验。请先创建独立试车环境，原配置将保留。");
            }
            d.warning = String.Join(" ", issues);
            return d;
        }

        static string Settings(string home) { return Path.Combine(home, "workshop-profile-v1.json"); }
        static JsonMap Selection(string home) {
            try { return ReadMap(Settings(home)); }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }
        static Pair Saved(string home) {
            var map = Selection(home);
            if (map == null || Local(Get(map,"game")) == "") return null;
            return new Pair(Local(Get(map,"game")), Local(Get(map,"runner")));
        }
        static bool CurrentPaths(string home, Report d) {
            var map = Selection(home);
            return Same.Equals(Get(map,"data"),d.data) && Same.Equals(Get(map,"cache"),d.cache);
        }
        static Report Confirmed(string home) {
            var saved = Saved(home);
            return saved == null ? null : Scan(saved.game,saved.runner);
        }
        public static string Runner(string home) {
            lock (Sync) {
                var d = Confirmed(home);
                return d != null && d.hasLauncher && d.matched && d.compatible && CurrentPaths(home,d) ? d.pair.runner : "";
            }
        }
        public static string Resource(string home, string key, bool gallery=false) {
            lock (Sync) {
                var pair = Saved(home);
                // First launch may have located a supported game before the player
                // has picked a launcher. Only the two preview sources may use it.
                if(gallery && pair==null && (key=="levels"||key=="ui") &&
                    Same.Equals(Site,home) && Draft!=null && Draft.hasGame)
                    pair=Draft.pair;
                if (pair == null || !Has(pair.game, Master) || Version(pair.game) != Supported) return "";
                string name;
                long size;
                switch (key) {
                    case "ui": name = @"data\ttdb\ui\ttdb_ui.ttpf"; size = 845115648L; break;
                    case "levels": case "levels.rpf": name = "levels.rpf"; size = 76155065056L; break;
                    case "packs": case "packs.rpf": name = "packs.rpf"; size = 4798213264L; break;
                    case "handling": case "data": case "data.rpf": name = "data.rpf"; size = 481544304L; break;
                    default: return "";
                }
                return Size(pair.game, name, size) ? Join(pair.game, name) : "";
            }
        }
    }
}
