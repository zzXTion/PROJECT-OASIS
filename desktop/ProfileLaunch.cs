using System;
using System.Diagnostics;
using System.IO;
using System.Text;

namespace Workshop {
    internal static partial class Profile {
        internal static readonly string BuildVersion=typeof(Profile).Assembly.GetName().Version.ToString(3);
        static bool Active(string name, string expected) {
            bool found = false;
            foreach (Process p in Process.GetProcessesByName(name)) using (p) {
                try {
                    if (!p.HasExited && (expected == null || Same.Equals(expected, p.MainModule.FileName))) found = true;
                } catch {
                    if (expected == null) found = true; // Can't safely exclude a running instance.
                }
            }
            return found;
        }

        // Only show a bounded local excerpt. When opened from this tool, ignore
        // stale content from previous sessions even if the game hasn't started yet.
        sealed class Tail {
            public string file;
            long offset;
            DateTime initial, created;
            public DateTime last;
            public Tail(string path, bool begin) {
                file = path;
                if (!begin || !IsFile(file)) return;
                try {
                    var info = new FileInfo(file);
                    initial = info.LastWriteTimeUtc;
                    created = info.CreationTimeUtc;
                    offset = info.Length;
                } catch (IOException) { file=""; }
                catch (UnauthorizedAccessException) { file=""; }
            }
            public string Read() {
                try {
                    if (!IsFile(file)) return "";
                    using (var stream = new FileStream(file,FileMode.Open,FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) {
                        if(!Vice.SingleFile(stream))return "";
                        if (stream.Length < offset || File.GetCreationTimeUtc(file) != created) offset = 0;
                        if (File.GetLastWriteTimeUtc(file) == initial && stream.Length <= offset) return "";
                        stream.Position = Math.Max(offset,stream.Length-4096);
                        last = File.GetLastWriteTime(file);
                        var buf = new byte[4096];
                        return Encoding.UTF8.GetString(buf, 0, stream.Read(buf,0,buf.Length)).Trim();
                    }
                } catch (IOException) { return ""; }
                catch (UnauthorizedAccessException) { return ""; }
            }
        }
        sealed class Watch {
            public string runner;
            public Pair direct;
            public DateTime began, written;
            public bool seen;
            public string phase;
            public Tail game, vise;
            public Func<object> observation;
            public Watch(string root, bool begin, Pair host=null) {
                runner = root;
                direct=host;
                began = begin ? DateTime.UtcNow : DateTime.MinValue;
                // A third-party launcher may keep private settings in its logs.
                // Read only the VISE tail after a user-initiated launch.
                game = new Tail(host==null?Join(root,@"logs\launcher.log"):"",begin);
                vise = new Tail(host==null||begin?Join(root,"vise.log"):"",begin);
            }
            public bool Matches(Pair pair) {
                if(pair==null||!Same.Equals(runner,pair.runner))return false;
                return pair.direct?direct!=null&&direct.Equal(pair)&&direct.hostHash==pair.hostHash:direct==null;
            }
        }
        static Watch Session;
        // The desktop edition attaches a local sound session to an isolated launch.
        static partial void PrepareSound(string home,Report d,ref Action start);
        static partial void PrepareObservation(string home,Report d,bool enable,ref Func<object> read);
        static partial void SoundStatus(string root,ref string message);

        internal static Action<string> BeforeGameStart=null;
        static ProcessStartInfo LaunchPlan(string home,Report d) {
            Require(d!=null && d.pair.Equal(Saved(home)) && CurrentPaths(home,d) && d.launcherCompatible &&
                d.hasGame && d.matched && d.compatible && !d.locked,"请确认已保存的启动配置。");
            string root=d.pair.runner;
            Originals.CheckLaunch(home,d);
            if(d.isolated && BadgeLaunch!=null)BadgeLaunch(home,root);
            // All entry points stop at the VODKA window. Only the player starts the game.
            var info=new ProcessStartInfo(Join(root,Launcher)) { WorkingDirectory=root, UseShellExecute=false };
            MenuEnvironment(info,home,d);
            if(BeforeGameStart!=null)BeforeGameStart(root);
            if(d.isolated) {
                info.EnvironmentVariables.Remove("LARP_PROMOTE_BINDINGS");
                if(d.launcherVersion=="0.7.7" && Get(ReadMap(Join(root,"workshop-profile.json")),"bindingsMode")=="roma75")
                    info.EnvironmentVariables["LARP_PROMOTE_BINDINGS"]="0";
            }
            return info;
        }
        static object Start(string home,bool observe=true) {
            Report d = Confirmed(home);
            Require(d==null || !d.directVise,ViseOnly);
            Require(d != null && d.launcherCompatible && d.hasGame && d.compatible && d.matched && CurrentPaths(home,d),
                "请先保存与游戏目录匹配的启动配置。");
            string root = d.pair.runner;
            Require(!TrialGameRunning(), "已检测到运行中的游戏。请先退出游戏再试。");
            bool already = Active("vodka-launcher", Join(root,Launcher));
            Require(!d.locked,"这个配置有专用启动流程，请通过原入口启动，或选择工坊独立试车配置。");
            Require(!already||!d.isolated,"请先关闭当前启动器，再从车库打开，以读取最新的车辆菜单。");
            Require(already || !Active("vodka-launcher",null), "另一套启动器正在运行，请先关闭它，以免使用错误的存档。");
            var pending = new Watch(root,true);
            if (!already) {
                var info=LaunchPlan(home,d);
                Action playback=null;
                if(d.isolated)PrepareSound(home,d,ref playback);
                if(d.isolated)PrepareObservation(home,d,observe,ref pending.observation);
                using (var proc = Process.Start(info)) Require(proc != null,"未能打开启动器。");
                if(playback!=null)playback();
            }
            Session = pending;
            return Status(home);
        }
        static object Status(string home) {
            Pair pair = Saved(home);
            string root = pair == null ? "" : pair.runner;
            bool direct=pair!=null&&pair.direct;
            bool launched = Session != null && Session.Matches(pair);
            var watch = launched ? Session : new Watch(root,false,direct?pair:null);
            bool running = direct?HostDiscovery.Running(root,pair.hostPath):root!=""&&Active("vodka",Join(root,"vodka.exe"));
            bool launcherOpen = direct?HostActive(pair.hostPath):root!=""&&Active("vodka-launcher",Join(root,Launcher));
            watch.seen |= running;
            string phase, message;
            if (running) { phase = "running"; message = "已检测到此配置的游戏进程。请在游戏中检查车辆。"; }
            else if (!launched) { phase = "idle"; message = launcherOpen ? "启动器已打开。" : "游戏尚未启动。"; }
            else if (watch.seen) { phase = "ended"; message = "游戏进程已退出，请记录试车结果。"; }
            else if (launcherOpen) { phase = "waiting"; message = "启动器已打开。"; }
            else if ((DateTime.UtcNow-watch.began).TotalSeconds >= 30) {
                phase = "timeout"; message = "启动器已关闭或未能打开。可以从车库重新打开。";
            } else { phase = "waiting"; message = "正在等待启动器打开。"; }
            if(launched&&(running||launcherOpen))SoundStatus(root,ref message);
            string log = watch.game.Read(), viseLog = watch.vise.Read();
            string logTime = Stamp(watch.game.last > watch.vise.last ? watch.game.last : watch.vise.last);
            var trial = !direct && Has(root,"workshop-profile.json") ? Scan(pair.game,root) : null;
            var result = new { workshopVersion=launched?BuildVersion:null, running, launcherOpen, started = watch.seen, phase, message, log, viseLog, logTime,
                observation=watch.observation==null?null:watch.observation(),
                vice=trial==null?null:ViceState(home,trial), originals=direct?null:Originals.Describe(home,trial) };
            if (launched && (phase != watch.phase || (phase == "running" && (DateTime.UtcNow-watch.written).TotalSeconds > 20))) {
                try {
                    Atomic(Join(home,"last-run.json"),Json.Serialize(new {
                        profile = root, began = Stamp(watch.began.ToLocalTime()), checkedAt = Stamp(DateTime.Now), result
                    }));
                    watch.written = DateTime.UtcNow;
                } catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                watch.phase = phase;
            }
            return result;
        }
    }
}
