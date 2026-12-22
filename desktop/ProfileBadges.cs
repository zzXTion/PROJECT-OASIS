using System;
using System.IO;

namespace Workshop {
    internal static partial class Profile {
        internal static Action<string,string> BadgeLaunch=null;
        static bool KnownBadgePlugin(string root,string file){
            return Same.Equals(file,Join(root,@"plugins\workshop-badges.asi")) && Local(file)!="" &&
                Vice.Digest(Vice.Read(file,1024*1024))=="FA9093D721291FA73FC0A3A545FBAC57920AAEF91B0DE99B286295B5E1015F7D";
        }
        internal static void CheckBadgeTarget(string home,string root,bool prepare){
            var d=Confirmed(home);
            Require(d!=null&&Same.Equals(root,d.pair.runner)&&d.ready&&d.compatible,"请先确认独立试车环境。");
            Originals.CheckBadges(home,d,prepare);
        }
        static partial class Originals {
            internal static void CheckBadges(string home,Report d,bool prepare){
                ValidateRoot(home,d);
                NoPending(d);
                foreach(string asset in Engine)CheckFile(Join(d.pair.runner,asset),asset,prepare);
                if(Active(State(d),"roma"))CheckFile(TargetFile(d,Dep),Dep,true);
                else Require(!Has(d.pair.runner,Dep),"发现未登记的 Roma 贴图组件，请先核对来源。");
                if(prepare)TexturePools.Prepare(home,d);
                else TexturePools.Preflight(d);
            }
        }
    }
}
