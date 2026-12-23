using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        sealed class GameChoice {
            public readonly string id=Guid.NewGuid().ToString("N");
            public string game;
        }
        static string[] KnownGames=new string[0];
        static bool ValidGame(string folder) {
            if(String.IsNullOrEmpty(folder))return false;
            try {
                var check=new Report{pair=new Pair(folder,"")};
                InspectGame(check);
                return check.compatible;
            } catch(SystemException){return false;}
        }
        static string[] VerifiedGames(IEnumerable<string> paths) {
            return paths.Select(Local).Where(p=>p!="").Distinct(Same).Take(128)
                .Where(ValidGame).OrderBy(p=>p,Same).ToArray();
        }
        // A launcher may be installed before its settings have been saved.
        // A game suggestion never confers access to a launcher's save slots.
        static Report ResolveGame(Report d,Pair saved,string picked="") {
            if(d.isolated || (!d.hasLauncher && !d.directVise) || d.pair.game!="")return d;
            var root=d.pair.runner;
            if(String.IsNullOrEmpty(root))return d;
            string parent=Path.GetDirectoryName(root);
            var near=VerifiedGames(new[]{Join(root,"Game"),Join(parent,"Game"),root,parent});
            var paths=near.Concat(KnownGames).Distinct(Same).ToList();
            string game="",source="";
            if(picked!="" && ValidGame(picked)){game=picked;source="manual";}
            else if(d.gameSource=="conflict"){
                d.gameChoices=paths.Select(p=>new GameChoice{game=p}).ToArray();
                return d;
            }
            else if(near.Length==1){game=near[0];source="nearby";}
            else if(saved!=null && ValidGame(saved.game) && (near.Length==0 || near.Contains(saved.game,Same))){
                game=saved.game;source="saved";
            }
            else if(paths.Count==1){game=paths[0];source="detected";}
            if(game==""){
                d.gameChoices=paths.Select(p=>new GameChoice{game=p}).ToArray();
                return d;
            }
            return WithGame(d,game,source);
        }
        static Report WithGame(Report d,string game,string source) {
            var next=d.directVise?RecheckDirect(d,game,d.pair.menuRoot):Scan(game,d.pair.runner);
            CopyDiscovery(d,next);
            if(next.gameSource!="configured")next.gameSource=source;
            return next;
        }
        static Report ResolveSelectedFront(Report d,Pair saved,IEnumerable<HostDiscovery.Candidate> candidates) {
            if(d.pair.game!="" || d.HostPath=="")return d;
            var match=candidates.FirstOrDefault(c=>Same.Equals(c.Host,d.HostPath) &&
                Same.Equals(c.Root,d.pair.runner) && ValidGame(c.Game));
            if(match!=null)return WithGame(d,match.Game,match.GameSource==""?"detected":match.GameSource);
            return ResolveGame(d,saved);
        }
    }
}
