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
                var existing=previous.FirstOrDefault(x=>x.directVise && Same.Equals(x.pair.runner,root));
                var legacy=previous.FirstOrDefault(x=>!x.directVise && Same.Equals(x.pair.runner,root));
                string game=Local(c.Game),source=c.GameSource;
                if(legacy!=null && legacy.matched && legacy.compatible && Same.Equals(c.Host,legacy.HostPath)){
                    game=legacy.pair.game;source="configured";
                }else if(game=="" && existing!=null && existing.compatible){game=existing.pair.game;source="saved";}
                var d=ResolveGame(ScanVise(game,root,existing==null?"":existing.pair.menuRoot),prior);
                if(game!="")d.gameSource=source;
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
        static object OpenHost(string home,string id,IEnumerable<HostDiscovery.Candidate> discovered=null) {
            var d=Confirmed(home);
            Require(Draft!=null && Draft.id==id && !Draft.requiresSelection && d!=null && d.directVise &&
                d.ready && Draft.pair.Equal(d.pair) && CurrentPaths(home,d) && d.directLayout==Draft.directLayout,ReviewVise);
            var pair=d.pair;
            var candidates=(discovered??HostDiscovery.Find(new[]{pair.runner,Path.GetDirectoryName(pair.runner),Path.GetDirectoryName(pair.hostPath)})).ToArray();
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
                    using(var process=Process.Start(info))Require(process!=null,"未能打开启动器。");
                }
            }
            return new {launcherOpen=true,message=already?"启动器已打开。":"已打开启动器，请在其中开始游戏。"};
        }
    }
}
