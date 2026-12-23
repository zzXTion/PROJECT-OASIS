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
            var current=Rescan(data.pair);
            if(data.inferredGame && !data.directVise){
                var configured=Scan(null,data.pair.runner);
                if(configured.pair.game!="")current=configured;
            }
            CopyDiscovery(data,current);
            if(!data.pair.Equal(current.pair))Options.Remove(data);
            Remember(current);
            return current;
        }
        static void CheckInstallFolder(string path, HashSet<string> found, HashSet<string> games) {
            if (Has(path,Launcher)) found.Add(path);
            if (Has(path,Master)) games.Add(path);
            // Install bundles may put the game beside Runner. Probe only that named child.
            string game = Join(path,"Game");
            if (Directory.Exists(game) && Local(game) != "" && Has(game,Master)) games.Add(game);
        }
        static void FromLauncherConfig(string file,HashSet<string> found,HashSet<string> games) {
            try{
                var paths=Child(ReadMap(file),"paths");
                string runtime=Local(Get(paths,"larpExe")),game=Local(Get(paths,"gameDir"));
                if(Has(game,Master))games.Add(game);
                if(Same.Equals(Path.GetFileName(runtime),GarageLauncher.Runtime) && IsFile(runtime)){
                    string root=Path.GetDirectoryName(runtime);
                    if(Has(root,Launcher))found.Add(root);
                }
            }catch(SystemException){} // A malformed settings file is not a search root.
        }
        static void Discover(string home,bool quick=false) {
            Options.Clear();
            var found = new HashSet<string>(Same);
            var games = new HashSet<string>(Same);
            var extra = new HashSet<string>(Same);
            // Bounded discovery: common install paths, one level below drive roots,
            // and explicitly saved folders. No scanning full drives or network shares.
            Action<string> check = p => {
                CheckInstallFolder(p,found,games);
                if(quick && Directory.Exists(p) && HostDiscovery.Hint(p) && Local(p)!="")extra.Add(p);
            };
            foreach (var drive in DriveInfo.GetDrives()) {
                try {
                    if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
                    foreach (string p in Children(drive.RootDirectory.FullName)) {
                        check(p); check(Join(p,"Runner"));
                        string name=Path.GetFileName(p);
                        if (Same.Equals(name,"Games")||Same.Equals(name,"XboxGames"))
                            foreach (string inner in Children(p)) {
                                check(inner); check(Join(inner,"Runner"));
                                if(Same.Equals(name,"XboxGames"))check(Join(inner,"Content"));
                            }
                    }
                } catch { }
            }
            foreach (var root in new [] { Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.ProgramFiles,
                Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.DesktopDirectory }) {
                var path = Environment.GetFolderPath(root);
                foreach (string sub in new [] { "VODKA", "vodka-win64", @"Programs\VODKA", "GTA6", @"GTA6\Runner" }) check(Join(path,sub));
            }
            string downloads=Join(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),"Downloads");
            foreach(string sub in new[]{"VODKA","vodka-win64","GTA6",@"GTA6\Runner"})check(Join(downloads,sub));
            foreach (string p in Children(Join(home,"drives")))
                if (Has(p,"workshop-profile.json") && p.EndsWith(".vi",StringComparison.OrdinalIgnoreCase)) check(p);
            foreach(var file in LauncherConfigs(AppFolders()))FromLauncherConfig(file,found,games);
            var saved = Saved(home);
            if (saved != null) {
                if (saved.runner != "") found.Add(saved.runner);
                if (saved.game != "") games.Add(saved.game);
            }
            foreach (string p in found.Take(80)) {
                var d = Scan(null, p);
                if (!d.hasLauncher) continue;
                Options.Add(d);
            }
            if(!quick){
                KnownGames=VerifiedGames(games.Concat(Options.Select(x=>x.pair.game)));
                for(int i=0;i<Options.Count;i++)Options[i]=ResolveGame(Options[i],saved);
            }
            // Prefer an explicitly confirmed profile, then the most recently used working pair.
            if (Options.Count == 0) foreach (string p in games.Take(20)) Options.Add(Scan(p,""));
            Options.Sort((a,b) => {
                int test = b.ready.CompareTo(a.ready);
                if (test == 0) test = (b.launcherCompatible && b.matched && b.compatible).CompareTo(a.launcherCompatible && a.matched && a.compatible);
                if (test == 0) test = b.activity.CompareTo(a.activity);
                return test != 0 ? test : b.save.CompareTo(a.save);
            });
            var other=ReadPair(Child(Selection(home),"alternate"));
            if(other!=null && !Options.Any(x=>x.pair.Equal(other)))Options.Add(Rescan(other));
            if (saved != null) Remember(Rescan(saved));
            else Draft = Options.Count == 0 ? Scan("","") : Options[0];
            if(quick){
                foreach(var pair in new[]{saved,other})if(pair!=null){
                    if(pair.direct && pair.hostPath!="")extra.Add(Path.GetDirectoryName(pair.hostPath));
                    if(pair.runner!=""){extra.Add(pair.runner);extra.Add(Path.GetDirectoryName(pair.runner));}
                    if(pair.game!="")extra.Add(Path.GetDirectoryName(pair.game));
                }
                foreach(var item in Options)if(item.compatible)games.Add(item.pair.game);
                var copies=HostCopies(home).ToArray();
                var detected=HostDiscovery.Find(extra).ToList();
                foreach(var copy in copies)
                    if(!detected.Any(c=>Same.Equals(c.Root,copy.Root)&&c.Host!="")){
                        detected.RemoveAll(c=>Same.Equals(c.Root,copy.Root));
                        detected.Add(copy);
                    }
                QuickOptions(home,detected,games);
            }
        }
        static Report Choose(bool game,bool vise=false,bool importLegacy=false) {
            using (var picker = new FolderBrowserDialog()) {
                picker.Description = game ? LocalText("选择含 levels.rpf 的 GTA6 游戏目录","Choose the GTA6 folder containing levels.rpf") :
                    vise ? LocalText("请选择含 vise_core.dll 的 VISE 根目录。","Choose the VISE folder containing vise_core.dll.") :
                    LocalText("选择启动器或运行程序目录","Select the launcher or runner folder");
                picker.ShowNewFolderButton = false;
                picker.SelectedPath = game ? Draft.pair.game : Draft.pair.runner;
                if (picker.ShowDialog() != DialogResult.OK) return null;
                string path = Local(picker.SelectedPath);
                Require(path != "" && Directory.Exists(path), "请选择本机磁盘上的普通文件夹。");
                if(!game&&!vise&&!importLegacy&&!Has(path,"workshop-profile.json")){
                    var matches=HostDiscovery.Under(path,true);
                    if(matches.Length!=0)return SelectMatches(Site,matches);
                    if(!Has(path,Launcher)){
                        var bin=Join(path,"bin");
                        if(HostDiscovery.RunnerFilesAt(bin,"").Length>0)path=bin;
                        Require(HostDiscovery.RunnerFilesAt(path,"").Length>0,"请选择包含运行程序的 VISE 目录。");
                        return SelectVise(Site,path);
                    }
                }
                string required = game ? Master : vise ? "vise_core.dll" : Launcher;
                if (!Has(path,required)) {
                    if(vise){
                        var found=HostDiscovery.Under(path);
                        if(found.Length!=0)return SelectMatches(Site,found);
                    }
                    path = Join(path, game ? "Game" : "Runner");
                }
                Require(Has(path,required), "所选文件夹中没有 " + required + "。");
                if(game)return WithGame(Draft,path,"manual");
                if(vise)return SelectVise(Site,path);
                var d=Scan(null,path);
                string picked=Draft.gameSource=="manual"?Draft.pair.game:"";
                return ResolveGame(d,Saved(Site),picked);
            }
        }

        static void Confirm(string home, Report d, bool autoMenu=false) {
            if(d.directVise)Require(d.ready && d.directLayout!="",d.warning==""?ReviewVise:d.warning);
            else Require(d.hasGame && d.compatible, "请先选定 1.0.2.1 的完整游戏目录。");
            if (!d.directVise && d.pair.runner != "") {
                Require(d.launcherCompatible,d.launcherIssue);
                Require(d.matched,"请在启动器中保存上方游戏目录，退出启动器后重新检测。");
            }
            var selection=Selection(home);
            string menuTarget=autoMenu&&d.directVise&&d.directMenu&&d.directIssue==""?ViseMenuPath(d.pair.menuRoot):"";
            var prior=ReadPair(selection);
            // Keep the other mode selectable without importing any launcher files.
            var alternate=prior!=null && prior.direct!=d.directVise ? prior : ReadPair(Child(selection,"alternate"));
            Atomic(Settings(home), Json.Serialize(new {game = d.pair.game, runner = d.pair.runner, d.data, d.cache,
                mode=d.directVise?"vise":"standard",layout=d.directLayout,menuTarget,d.pair.menuRoot,d.pair.hostPath,d.pair.hostHash,
                alternate=alternate==null?null:new{alternate.game,alternate.runner,alternate.menuRoot,alternate.hostPath,
                    alternate.hostHash,mode=alternate.direct?"vise":"standard"}}));
            Session=null;
            Remember(d);
            SeenFronts.Clear();
            if(d.directVise && d.HostPath!="")foreach(var option in Options)
                if(option.directVise && Same.Equals(option.pair.runner,d.pair.runner) &&
                    Same.Equals(option.pair.game,d.pair.game))SeenFronts.Add(option.HostPath);
            if(menuTarget!="")SyncAfterChange(home,d.pair.runner);
        }
        static object Describe(string home, Report d) {
            var prior=Saved(home);
            bool previous = d.pair.Equal(prior);
            bool sameMenuHost=MenuHostMatches(prior,d.pair);
            bool menuKnown = d.directVise && prior!=null && prior.direct && Same.Equals(prior.runner,d.pair.runner)
                && (!sameMenuHost || Same.Equals(prior.menuRoot,d.pair.menuRoot));
            bool hostOpen=HostActive(d.HostPath);
            bool saved = previous && CurrentPaths(home,d) && (d.directVise?d.ready:d.pair.runner == "" || (d.launcherCompatible && d.matched));
            string warning = previous && !CurrentPaths(home,d)
                ? (d.directVise?ReviewVise:"存档或缓存位置已改变。请先确认配置再保存。 ") + d.warning : d.warning;
            return new {
                hostCopy=d.directVise&&OwnCopy(home,d.pair.runner),hostSession=saved&&HostSessionReady(home,d),
                hostTools=d.directVise&&d.pair.runner!=""&&!d.locked,
                saved, game = d.pair.game, runner = d.pair.runner, launcher = d.directVise?"":Join(d.pair.runner,Launcher),
                d.gameSource,d.inferredGame,d.canBootstrap,hasD3D12=Has(d.pair.runner,@"D3D12\D3D12Core.dll"),
                gameChoices=d.gameChoices.Select(x=>new{x.id,x.game}).ToArray(),
                d.directVise, d.directIssue, d.directTextures, menuPath=d.directVise?ViseMenuPath(d.pair.menuRoot):"",
                customMenu=d.directVise && d.pair.menuRoot!="",
                menuKnown,autoMenu=menuKnown && sameMenuHost && MenuAuthorized(home,d.pair.runner),
                d.quick,d.requiresSelection,hostPath=d.HostPath,hostName=d.HostName,hostOpen,d.evidence,lastUsed=Stamp(d.lastUsed),
                menuIssue=saved && d.directVise ? PendingMenuIssue(home,d.pair.runner) : "",
                d.data, d.cache, d.version, gameVersion = d.version, d.launcherVersion, d.viseVersion,
                d.launcherCompatible, d.launcherIssue, d.launcherNote, d.streamIssue,
                d.hasGame, d.hasLauncher, d.hasVise, hasSave = d.save != DateTime.MinValue, d.compatible,
                d.matched, d.ready, d.hasLevels, d.hasPacks, d.hasHandling, warning, d.locked, d.isolated,
                hasMenu = d.directVise ? d.directMenu : DynamicMenu(d.pair.runner),
                setup=d.directVise ? DirectSetup(d) : Setup.Describe(home,d,saved,TrialBusy()),
                vice = saved && d.isolated ? ViceState(home,d) : null,
                preferences = saved && d.isolated ? Preferences(home,d) : null,
                canIsolate = (d.ready && d.portable && !d.isolated && d.data != "") || Setup.CanPrepare(d),
                saveTime = Stamp(d.save), running = TrialGameRunning() || (d.directVise && HostDiscovery.Busy(d.pair.runner)),
                launcherOpen = d.directVise?hostOpen:Active("vodka-launcher",null), associated = Associated(),
                shortcut = Shortcut(false,""), canOriginal = saved && OriginalRunner(home,d) != "",
                id = d.id, label = d.Label,
                choices = Options.Where(o => o.pair.runner != "" || o.pair.game != "")
                    .Select(o => new { o.id, label = o.Label, o.pair.game, o.pair.runner, saveTime = Stamp(o.save), o.isolated, o.locked, o.directVise,
                        hostPath=o.HostPath,hostName=o.HostName,o.launcherVersion,o.evidence,lastUsed=Stamp(o.lastUsed),o.ready }).ToArray()
            };
        }
        public static object Handle(string action, string home, JsonMap args) {
            lock (Sync) {
                if (!Same.Equals(Site, home)) { Draft = null; Site = home; Options.Clear(); SeenFronts.Clear(); Session = null; }
                switch (action) {
                    case "syncViseMenu":return SyncSelectedMenu(home,Get(args,"id"));
                    case "setupLink": return Setup.Open(Get(args,"key"));
                    case "setupDownload": return Setup.Download(home,Get(args,"key"));
                    case "launch": return Start(home,Get(args,"observe")!="off");
                    case "openHost":return OpenHost(home,Get(args,"id"),null,Get(args,"observe")=="on");
                    case "hostTrial":return HostTrial(home,Get(args,"id"));
                    case "hostSource":return PickHostSource(home,args);
                    case "hostCopy":return ApplyHostTrial(home,args);
                    case "hostMerge":return MergeHostSettings(home,Get(args,"id"));
                    case "setupInstall":
                    case "originals": case "changeOriginals": case "mergePreferences": case "restoreVice":
                        if(Draft!=null && Draft.directVise) {
                            if(action=="originals")return null;
                            throw new InvalidOperationException(ViseOnly);
                        }
                        Require(Draft!=null && Draft.id==Get(args,"id") && Draft.pair.Equal(Saved(home)) && CurrentPaths(home,Draft),
                            "试车配置已切换，请刷新车库后重新确认。");
                        if(action=="setupInstall"){
                            Require(Get(args,"key")=="" || Get(args,"key")=="menu" || Get(args,"key")=="hook","不支持的本地配置操作。");
                            return Setup.Install(home,Draft);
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
                bool quick=Get(args,"quick")=="yes";
                if (Draft == null || (action == "detect" && id == "")) Discover(home,quick && action=="detect");
                switch (action) {
                    case "current":
                        var d = Confirmed(home);
                        if (d != null) { d.evidence="saved"; Remember(d); }
                        else if(Draft!=null)Reload(Draft);
                        break;
                    case "detect":
                        if (id != "") {
                            var choice=Draft.gameChoices.FirstOrDefault(g=>g.id==id);
                            if(choice!=null){
                                Require(!Draft.requiresSelection && ValidGame(choice.game),"游戏目录已更改，请重新选择。");
                                var chosen=WithGame(Draft,choice.game,"manual");
                                Options.Remove(Draft);
                                Remember(chosen);
                                break;
                            }
                            var entry = Options.Find(o => o.id == id);
                            Require(entry != null, "检测结果已更新，请重新选择启动器。");
                            Reload(entry);
                            Draft.quick=quick;
                        }
                        break;
                    case "chooseHost":
                    case "clearHost":{
                        bool discover=action=="chooseHost"&&Get(args,"discover")=="yes";
                        Require(Draft!=null&&Draft.id==id&&(discover||Draft.directVise)&&(action=="chooseHost"||!Draft.requiresSelection),ReviewVise);
                        string path=action=="chooseHost"?ChooseHost(Draft):"";
                        if(path==null)return null;
                        if(path!=""){
                            var matches=HostDiscovery.ForSelection(path,"",AppFolders());
                            if(matches.Length>0){
                                if(!discover && Get(args,"match")!="yes" && Draft.pair.runner!=""){
                                    matches=matches.Where(c=>Same.Equals(c.Root,Draft.pair.runner)).ToArray();
                                    Require(matches.Length>0,"这个启动器使用其他 VISE 目录，请重新运行一键配置。");
                                }
                                SelectMatches(home,matches);
                                break;
                            }
                            if(discover){
                                var pending=WithHost(ScanVise("",""),path,"");
                                pending.quick=true;
                                Options.Clear();
                                Remember(pending);
                                break;
                            }
                        }
                        var changed=WithHost(ScanVise(Draft.pair.game,Draft.pair.runner,Draft.pair.menuRoot),path,"");
                        CopyDiscovery(Draft,changed);
                        if(changed.pair.game=="" && path!="")
                            changed=ResolveSelectedFront(changed,Saved(home),
                                HostDiscovery.Find(new[]{Path.GetDirectoryName(path),changed.pair.runner}));
                        Remember(changed);
                        break;
                    }
                    case "chooseViseMenu":
                    case "resetViseMenu":{
                        Require(Draft!=null&&Draft.id==id&&Draft.directVise&&Draft.directMenu&&!Draft.requiresSelection,ReviewVise);
                        string custom="";
                        if(action=="chooseViseMenu"){
                            using(var picker=new FolderBrowserDialog()){
                                picker.Description=LocalText("选择宿主的 LOCALAPPDATA 目录或其中的 VehicleForge 文件夹。",
                                    "Select the host's LOCALAPPDATA folder or its VehicleForge subfolder.");
                                picker.ShowNewFolderButton=false;
                                picker.SelectedPath=Draft.pair.menuRoot==""?Draft.pair.runner:Draft.pair.menuRoot;
                                if(picker.ShowDialog()!=DialogResult.OK)return null;
                                custom=MenuRootFromFolder(picker.SelectedPath,Draft.pair.runner);
                            }
                        }
                        var updated=RecheckDirect(Draft,Draft.pair.game,custom);
                        Options.Remove(Draft);
                        Remember(updated);
                        break;
                    }
                    case "chooseGame":
                    case "chooseVise":
                    case "chooseRunner":{
                        string forTrial=Get(args,"forTrial");
                        if(forTrial!="")Require(action=="chooseRunner" && forTrial==Draft.id && Draft.isolated &&
                            Draft.pair.Equal(Saved(home)) && CurrentPaths(home,Draft),"试车配置已切换，请刷新车库后重新确认。");
                        var chosen=Choose(action=="chooseGame",action=="chooseVise",forTrial!="");
                        if(forTrial!="")return chosen==null?null:TrialOptions(home,Draft,chosen);
                        if(chosen!=null){
                            if(chosen.compatible && !KnownGames.Contains(chosen.pair.game,Same))
                                KnownGames=KnownGames.Concat(new[]{chosen.pair.game}).ToArray();
                            chosen.quick=Draft.quick;
                            Remember(chosen);
                        }
                        break;
                    }
                    case "save":
                        Require(!Draft.requiresSelection && (id == "" || id == Draft.id), "请确认当前选择的目录。");
                        if(Draft.directVise && Get(args,"gameOnly")!="yes"){
                            Require(id==Draft.id,ReviewVise);
                            var selected=RecheckDirect(Draft,Get(args,"viseOnly")=="yes"?"":Draft.pair.game,Draft.pair.menuRoot);
                            Require(Draft.directLayout==selected.directLayout,ReviewVise);
                            PinHost(Draft,selected);
                            Confirm(home,selected,Get(args,"autoMenu")=="yes" ||
                                (Get(args,"autoMenu")=="" && MenuHostMatches(Saved(home),selected.pair) && MenuAuthorized(home,selected.pair.runner)
                                    && Same.Equals(Get(Selection(home),"menuRoot"),selected.pair.menuRoot)));
                        }else Confirm(home, Scan(Draft.pair.game,Get(args,"gameOnly")=="yes"?"":Draft.pair.runner));
                        break;
                    case "trial": Require(!Draft.directVise,ViseOnly); return TrialOptions(home,Draft);
                    case "isolate": Require(!Draft.directVise,ViseOnly); ApplyTrial(home,args); break;
                    default: throw new InvalidOperationException("不支持的本地配置操作。");
                }
                return Describe(home,Draft);
            }
        }
    }
}
