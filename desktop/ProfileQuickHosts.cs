using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace Workshop {
    internal static partial class Profile {
        const string HostChanged="启动器文件已变化，请重新选择并保存。";
        const string PickFront="请选择常用的启动器程序，不要选择游戏或运行程序。";
        // Only alternatives already presented at save time can be skipped.
        static readonly HashSet<string> SeenFronts=new HashSet<string>(Same);

        static bool HostActive(string path) {
            return !String.IsNullOrEmpty(path) && Active(Path.GetFileNameWithoutExtension(path),path);
        }
        static string HostStamp(string path) {
            try {
                if(!IsFile(path) || !Same.Equals(Path.GetExtension(path),".exe") ||
                    Same.Equals(path,Application.ExecutablePath) || Same.Equals(Path.GetFileName(path),Master) ||
                    HostDiscovery.IsRuntime(path) || !GarageLauncher.WindowsProgram(path))return "";
                string name=Path.GetFileNameWithoutExtension(path);
                if(name.StartsWith("game_",StringComparison.OrdinalIgnoreCase) ||
                   name.StartsWith("unins",StringComparison.OrdinalIgnoreCase) ||
                   name.EndsWith("Setup",StringComparison.OrdinalIgnoreCase) ||
                   name.EndsWith("Installer",StringComparison.OrdinalIgnoreCase))return "";
                var f=new FileInfo(path);
                return f.Length+":"+f.LastWriteTimeUtc.Ticks;
            } catch(SystemException){return "";}
        }
        static Report WithHost(Report d,string path,string digest) {
            d.pair.hostPath=Local(path);
            d.pair.hostHash=digest;
            d.hostStamp=HostStamp(d.pair.hostPath);
            d.launcherVersion="";
            if(d.hostStamp!="")try{
                string version=FileVersionInfo.GetVersionInfo(d.pair.hostPath).ProductVersion??"";
                if(System.Text.RegularExpressions.Regex.IsMatch(version,@"\A[vV]?\d+(\.\d+){1,3}([-+][A-Za-z0-9.-]{1,32})?\z") &&
                    version.Trim('0','.','v','V')!="")d.launcherVersion=version;
            }catch(SystemException){}
            return d;
        }
        static void CopyDiscovery(Report from,Report to) {
            to.quick=from.quick;
            to.evidence=from.evidence;
            to.lastUsed=from.lastUsed;
            if(to.gameSource=="" && Same.Equals(from.pair.game,to.pair.game)){
                to.gameSource=from.gameSource;
                to.gameChoices=from.gameChoices;
            }
        }
        static Report RecheckDirect(Report d,string game,string menuRoot) {
            var next=WithHost(ScanVise(game,d.pair.runner,menuRoot),d.pair.hostPath,d.pair.hostHash);
            CopyDiscovery(d,next);
            return next;
        }
        static int EvidenceRank(Report d) {
            return d.evidence=="running"?3:d.evidence=="saved"?2:d.evidence=="log"?1:0;
        }
        static bool MenuHostMatches(Pair prior,Pair next) {
            return prior!=null && (prior.hostPath==""||next.hostPath==""||Same.Equals(prior.hostPath,next.hostPath));
        }
        // Pick an installation, not an executable by itself. One VISE root
        // may be used by several front ends, and one front end by many roots.
        static void QuickOptions(string home,IEnumerable<HostDiscovery.Candidate> candidates,IEnumerable<string> games) {
            var prior=Saved(home);
            var hosts=candidates.ToArray();
            KnownGames=VerifiedGames(games.Concat(Options.Select(o=>o.pair.game)).Concat(hosts.Select(c=>c.Game)));
            var previous=Options.Select(d=>ResolveGame(d,prior)).ToList();
            Options.Clear();
            foreach(var c in hosts) {
                string root=Local(c.Root);
                if(root=="" || Has(root,"workshop-profile.json"))continue;
                var existing=previous.FirstOrDefault(x=>x.directVise && Same.Equals(x.pair.runner,root) &&
                    (x.HostPath==""||c.Host==""||Same.Equals(x.HostPath,c.Host)));
                var legacy=previous.FirstOrDefault(x=>!x.directVise && Same.Equals(x.pair.runner,root));
                string game=Local(c.Game),source=c.GameSource;
                if(legacy!=null && legacy.matched && legacy.compatible && Same.Equals(c.Host,legacy.HostPath)){
                    game=legacy.pair.game;source="configured";
                }else if(game=="" && source!="conflict" && existing!=null && existing.compatible &&
                        Same.Equals(c.Host,existing.HostPath)){game=existing.pair.game;source="saved";}
                var d=ScanVise(game,root,existing==null?"":existing.pair.menuRoot);
                if(game!=""||source=="conflict")d.gameSource=source;
                d=ResolveGame(d,prior);
                if(d.locked || (d.streamIssue!="" && legacy!=null))continue;
                var path=HostStamp(c.Host)==""?"":c.Host;
                if(path=="" && existing!=null && Same.Equals(d.pair.game,existing.pair.game))path=existing.HostPath;
                WithHost(d,path,"");
                d.evidence=c.FrontActive?"running":c.Evidence;
                d.lastUsed=c.LastUsed;
                if(d.pair.Equal(prior)) {
                    if(d.evidence!="running")d.evidence="saved";
                    d.pair.hostHash=prior.hostHash;
                }
                var other=Options.Find(x=>x.pair.Equal(d.pair));
                if(other==null || EvidenceRank(other)<EvidenceRank(d))Remember(d);
            }
            foreach(var d in previous.Where(x=>x.pair.runner!="")) {
                var same=Options.Where(x=>x.directVise && Same.Equals(x.pair.runner,d.pair.runner)).ToList();
                if(same.Any(x=>x.pair.Equal(d.pair)))continue;
                if(d.directVise && same.Any(x=>Same.Equals(x.HostPath,d.HostPath) &&
                        (x.gameSource=="configured"||x.gameSource=="conflict")))continue;
                if(!d.directVise && !d.isolated && !d.locked && !d.pair.Equal(prior) &&
                    Options.Any(x=>x.directVise && x.ready && (Same.Equals(x.pair.runner,d.pair.runner) ||
                        (d.HostPath!="" && Same.Equals(x.HostPath,d.HostPath)))))continue;
                if(d.directVise && d.HostPath=="" && same.Any(x=>Same.Equals(d.pair.game,x.pair.game)))continue;
                if(d.pair.Equal(prior))d.evidence="saved";
                else if(d.activity!=DateTime.MinValue){d.evidence="log";d.lastUsed=d.activity;}
                else d.evidence="layout";
                Remember(d);
            }
            if(Options.Count==0)Options.AddRange(previous);
            var choices=Options.OrderByDescending(o=>o.ready&&!o.locked).ThenByDescending(EvidenceRank)
                .ThenByDescending(o=>o.lastUsed).ThenBy(o=>o.pair.runner,Same).ThenBy(o=>o.HostPath,Same).ToList();
            Options.Clear();
            Options.AddRange(choices);
            foreach(var choice in Options)choice.quick=true;
            Draft=Options.FirstOrDefault()??Scan("","");
            Draft.quick=true;
            Draft.requiresSelection=Options.Count(x=>x.pair.runner!="")>1;
        }

        // A manual anchor narrows the search, but it is not permission to pick
        // the first runner in a launcher's library or an arbitrary front end.
        static Report SelectMatches(string home,HostDiscovery.Candidate[] matches) {
            Require(matches.Length!=0,ReviewVise);
            var known=KnownGames;
            var prior=Saved(home);
            Options.Clear();
            if(prior!=null && prior.direct && matches.Any(c=>Same.Equals(c.Root,prior.runner) &&
                    Same.Equals(c.Host,prior.hostPath) && (c.Game==""||Same.Equals(c.Game,prior.game))))
                Remember(Rescan(prior));
            QuickOptions(home,matches,known);
            return Draft;
        }
        static Report SelectVise(string home,string root) {
            var front=Draft.directVise && !Draft.requiresSelection?Draft.HostPath:"";
            var picked=Draft.gameSource=="manual"?Draft.pair.game:"";
            var hits=HostDiscovery.ForSelection("",root,AppFolders()).Where(c=>c.Host!="").ToList();
            foreach(var d in Options.Where(x=>x.directVise&&Same.Equals(root,x.pair.runner)&&x.HostPath!="").ToArray())
                if(!hits.Any(c=>Same.Equals(c.Host,d.HostPath)) && HostStamp(d.HostPath)!="")
                    hits.AddRange(HostDiscovery.ForSelection(d.HostPath,root,AppFolders()));
            if(front!="" && HostStamp(front)!=""){
                var linked=HostDiscovery.ForSelection(front,"",AppFolders());
                if(linked.Any(c=>Same.Equals(c.Root,root)))
                    hits=linked.Where(c=>Same.Equals(c.Root,root)).ToList();
                else if(linked.Length==0 && hits.Count==0)
                    hits.Add(new HostDiscovery.Candidate{Root=root,Host=front});
            }
            if(hits.Count!=0){
                if(picked!="")foreach(var item in hits.Where(c=>c.Game=="")){
                    item.Game=picked;item.GameSource="manual";
                }
                return SelectMatches(home,hits.ToArray());
            }
            if(Draft.directVise && Same.Equals(Draft.pair.runner,root)&&!Draft.requiresSelection)return Rescan(Draft.pair);
            var only=HostDiscovery.ForSelection("",root,AppFolders()).FirstOrDefault();
            return ResolveGame(ScanVise(only==null?"":only.Game,root),Saved(home),picked);
        }
        static string ChooseHost(Report d) {
            using(var picker=new OpenFileDialog()){
                picker.Title=LocalText(PickFront,"Select the launcher you use, not the game or runtime.");
                picker.InitialDirectory=d.HostPath==""?d.pair.runner:Path.GetDirectoryName(d.HostPath);
                picker.Filter="Windows (*.exe)|*.exe";
                picker.CheckFileExists=true;
                picker.RestoreDirectory=true;
                picker.Multiselect=false;
                if(picker.ShowDialog()!=DialogResult.OK)return null;
                string path=Local(picker.FileName);
                Require(HostStamp(path)!="",PickFront);
                return path;
            }
        }
        // The page only sends an ID. Pin the local file when the player
        // confirms the displayed path. A missing launcher cannot revoke
        // access to an otherwise unchanged vehicle installation.
        static void PinHost(Report draft,Report selected) {
            if(draft.HostPath=="")return;
            Require(draft.hostStamp!="" && draft.hostStamp==selected.hostStamp &&
                Same.Equals(draft.HostPath,selected.HostPath),HostChanged);
            var current=HostDiscovery.ForSelection(draft.HostPath,"",AppFolders());
            var match=current.FirstOrDefault(c=>Same.Equals(c.Root,selected.pair.runner));
            if(current.Length>0 || draft.gameSource=="configured"){
                Require(match!=null,ReviewVise);
                if(selected.pair.game!="" && draft.gameSource!="manual")
                    Require((draft.gameSource!="configured"||match.GameSource=="configured") && match.GameSource!="conflict" &&
                        (match.GameSource!="configured"||Same.Equals(match.Game,selected.pair.game)),ReviewVise);
            }
            selected.pair.hostHash=GarageFile.HashFile(selected.HostPath);
            Require(HostStamp(selected.HostPath)==draft.hostStamp,HostChanged);
        }
        static bool PinnedHost(Report d) {
            try {
                return d.hostStamp!="" && d.pair.hostHash.Length==64 &&
                    d.pair.hostHash==GarageFile.HashFile(d.HostPath);
            } catch(SystemException){return false;}
        }
        static ProcessStartInfo HostPlan(string home,Report d) {
            var saved=Saved(home);
            Require(d!=null && d.directVise && d.ready && d.pair.Equal(saved) && CurrentPaths(home,d),ReviewVise);
            Require(saved.hostHash==d.pair.hostHash && HostStamp(d.HostPath)==d.hostStamp && PinnedHost(d),HostChanged);
            // Use the original executable, working directory and inherited
            // environment. No command-line options or WorkshopSession overrides.
            return new ProcessStartInfo(d.HostPath){WorkingDirectory=Path.GetDirectoryName(d.HostPath),UseShellExecute=false};
        }
        static object ChooseForOpen(string home,Report current,IEnumerable<HostDiscovery.Candidate> hits) {
            var pair=current.pair;
            string root=pair.runner;
            // Never switch a car installation while resolving its launcher.
            Options.Clear();
            foreach(var hit in hits){
                var d=WithHost(ScanVise(pair.game,root,pair.menuRoot),hit.Host,"");
                d.quick=true;d.evidence=hit.FrontActive?"running":hit.Evidence;d.lastUsed=hit.LastUsed;
                Remember(d);
            }
            if(current.hostStamp!="" && !Options.Any(x=>Same.Equals(x.HostPath,pair.hostPath)))
                Remember(WithHost(ScanVise(pair.game,root,pair.menuRoot),pair.hostPath,""));
            if(Options.Count==0)Remember(ScanVise(pair.game,root,pair.menuRoot));
            Draft=Options[0];
            Draft.quick=true;
            Draft.requiresSelection=Options.Count>1;
            return new{choose=true,profile=Describe(home,Draft)};
        }
        static object OpenHost(string home,string id,IEnumerable<HostDiscovery.Candidate> discovered=null,bool observe=false) {
            var d=Confirmed(home);
            Require(Draft!=null && Draft.id==id && !Draft.requiresSelection && d!=null && d.directVise &&
                d.ready && Draft.pair.Equal(d.pair) && CurrentPaths(home,d) && d.directLayout==Draft.directLayout,ReviewVise);
            var pair=d.pair;
            var candidates=(discovered??HostDiscovery.Find(new[]{pair.runner,Path.GetDirectoryName(pair.runner),
                pair.hostPath==""?"":Path.GetDirectoryName(pair.hostPath)})).ToArray();
            var matches=candidates.Where(c=>Same.Equals(c.Root,pair.runner) && HostStamp(c.Host)!="").ToArray();
            if(pair.hostPath!="" && candidates.Any(c=>Same.Equals(c.Host,pair.hostPath)))
                Require(matches.Any(c=>Same.Equals(c.Host,pair.hostPath)),ReviewVise);
            Require(!matches.Any(c=>Same.Equals(c.Host,pair.hostPath) && pair.game!="" && c.Game!="" && !Same.Equals(pair.game,c.Game)),
                "启动器的游戏路径已改变，请重新运行一键配置。");
            var hits=matches.Where(c=>pair.game=="" || c.Game=="" || Same.Equals(c.Game,pair.game)).ToArray();
            if(!PinnedHost(d) || hits.Any(c=>!Same.Equals(c.Host,pair.hostPath) && !SeenFronts.Contains(c.Host)))
                return ChooseForOpen(home,d,hits);
            bool already=HostActive(d.HostPath);
            if(!already){
                Require(!TrialGameRunning()&&!HostDiscovery.Busy(d.pair.runner),"已检测到运行中的游戏。请先退出游戏再试。");
                Require(!Active(d.HostName,null),"另一套启动器正在运行，请先关闭它，以免使用错误的存档。");
                using(var file=File.OpenRead(d.HostPath)){
                    var info=HostPlan(home,d);
                    StartHostSession(home,d,info,observe);
                }
            }
            return new {launcherOpen=true,message=already?"启动器已打开。":"已打开启动器，请在其中开始游戏。"};
        }
    }
}
