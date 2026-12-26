using System;
using System.Diagnostics;
using System.IO;

namespace Workshop {
    internal static partial class Profile {
        // Only a saved workshop copy with the verified F4 components may
        // receive Lua scripts. Plain VISE installs get read-only log tracking.
        static bool HostSessionReady(string home,Report d) {
            if(d==null || !d.directVise || !d.ready || !d.compatible || d.HostPath=="" ||
               d.requiresSelection || d.directIssue!="" || d.viseVersion!="0.9.0")return false;
            try {
                string root=d.pair.runner;
                if(!OwnCopy(home,root) || !CurrentPaths(home,d))return false;
                var meta=ReadMap(Join(Path.GetDirectoryName(root),HostMeta));
                object menu;
                // Existing, verified workshop copies retain recording and
                // observation. Provisioning a new copy still pins the latest.
                if(meta==null || !meta.TryGetValue("menu",out menu) || !Object.Equals(menu,true) ||
                    !HostMenuReady(root,true))return false;
                foreach(string file in new[]{"vise_core.dll","xinput1_4.dll",@"plugins\vise-vfs.asi"})
                    if(!Setup.Valid(Join(root,file),HostParts.Vise[file]))return false;
                var saved=Saved(home);
                return d.pair.Equal(saved) && d.pair.hostHash==saved.hostHash && PinnedHost(d) &&
                    Originals.KnownScripts(root);
            } catch(SystemException){return false;}
        }
        static bool SessionMenuReady(string home,Report d) {
            if(d.directVise)return HostSessionReady(home,d);
            return d.isolated && DynamicMenu(d.pair.runner) && Vice.Inventory(d,Vice.Target(home,d))=="installed";
        }
        static void StartHostSession(string home,Report d,ProcessStartInfo info,bool observe) {
            string root=d.pair.runner;
            var pending=new Watch(root,true,d.pair);
            bool scripts=HostSessionReady(home,d);
            Require(!observe||scripts,GarageSound.NeedsSession);
            Action playback=null;
            if(scripts){
                PrepareSound(home,d,ref playback);
                PrepareObservation(home,d,observe,ref pending.observation);
            }else StopSound();
            // Keep the host's normal working directory, environment and settings.
            // The player starts the game in the launcher.
            using(var process=Process.Start(info))Require(process!=null,"未能打开启动器。");
            Session=pending;
            if(playback!=null)playback();
        }
    }
}
