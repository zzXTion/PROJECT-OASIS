using System;
using System.IO;
using System.Linq;
using JsonMap = System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    internal static partial class Profile {
        // A saved external VISE runner is never an upgrade target. Keep the
        // menu transaction separate from initial provisioning and TSV sync.
        static bool HostMenuUpgradeCandidate(string home,Report d) {
            if(d==null || !d.directVise || !OwnCopy(home,d.pair.runner))return false;
            try {
                string root=d.pair.runner,parent=Path.GetDirectoryName(root);
                var meta=ReadMap(Join(parent,HostMeta));
                string front=Local(Get(meta,"front"));
                return front!="" && Same.Equals(front,d.HostPath) &&
                    (Same.Equals(Path.GetDirectoryName(front),root)||Same.Equals(Path.GetDirectoryName(front),parent)) &&
                    Same.Equals(Local(Get(meta,"game")),d.pair.game) &&
                    HostDiscovery.RunnerFilesAt(root,front).Any(f=>Same.Equals(Path.GetFileName(f),Get(meta,"runtime"))) &&
                    Setup.Valid(Join(Join(root,"mods"),Vice.Menu),Setup.PriorWorkshopMenu);
            } catch(SystemException){return false;}
        }
        static object UpgradeHostMenu(string home,JsonMap args) {
            var expected=Draft;
            string id=Get(args,"id");
            Require(args.Count==2 && Get(args,"confirm")=="yes" && id!="" && expected!=null &&
                expected.directVise && expected.id==id && !expected.requiresSelection,ReviewVise);
            Action<bool> check=installed=>{
                RequireSource(expected,id);
                var d=Confirmed(home);
                Require(d!=null && expected.pair.Equal(d.pair) && expected.directLayout==d.directLayout &&
                    expected.hostStamp==d.hostStamp && expected.pair.hostHash==d.pair.hostHash &&
                    HostSessionReady(home,d) &&
                    (installed?HostMenuReady(d.pair.runner):HostMenuUpgradeCandidate(home,d)),ReviewVise);
            };
            check(false);
            var bytes=Setup.Embedded("VI.Menu.asi",Setup.MenuHash);
            string backup=ReplaceHostMenu(home,expected,bytes,check);
            return new {backup};
        }
        static string ReplaceHostMenu(string home,Report d,byte[] bytes,Action<bool> check) {
            string root=d.pair.runner,parent=Path.GetDirectoryName(root);
            string path=Join(Join(root,"mods"),Vice.Menu);
            Require(OwnCopy(home,root) && Setup.Valid(path,Setup.PriorWorkshopMenu) &&
                Vice.Digest(bytes)==Setup.MenuHash,ReviewVise);
            // Keep backups and transient files outside the loader's mods directory.
            Folder(parent,"WorkshopMenuBackup");
            string backup=Join(parent,@"WorkshopMenuBackup\"+Guid.NewGuid().ToString("N")+".bak");
            string temp=backup+".tmp";
            Require(Local(temp)!="" && Local(backup)!="",ReviewVise);
            bool created=false;
            try {
                using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    created=true;output.Write(bytes,0,bytes.Length);output.Flush(true);
                }
                check(false);
                Require(Setup.Valid(temp,Setup.MenuHash) && Setup.Valid(path,Setup.PriorWorkshopMenu) &&
                    Local(backup)!="" && !File.Exists(backup) && !Directory.Exists(backup),ReviewVise);
                File.Replace(temp,path,backup);
                created=false;
                try {
                    Require(Setup.Valid(backup,Setup.PriorWorkshopMenu) && Setup.Valid(path,Setup.MenuHash),ReviewVise);
                    check(true);
                } catch(Exception failure) {
                    // Do not roll back over a third party's edit, a link or a
                    // newly running host. Retain the verified previous file.
                    try {
                        RequireSource(d,d.id);
                        Require(OwnCopy(home,root) && Setup.Valid(backup,Setup.PriorWorkshopMenu) &&
                            Setup.Valid(path,Setup.MenuHash),ReviewVise);
                        CopyChecked(backup,temp);
                        created=true;
                        RequireSource(d,d.id);
                        Require(Setup.Valid(temp,Setup.PriorWorkshopMenu) && Setup.Valid(path,Setup.MenuHash),ReviewVise);
                        File.Replace(temp,path,null);
                        created=false;
                        Require(Setup.Valid(path,Setup.PriorWorkshopMenu),ReviewVise);
                    } catch {
                        throw new IOException(LocalText("菜单升级检查失败，请先关闭游戏并核对备份 ",
                            "Menu verification failed. Close the game and check the backup at ")+backup,failure);
                    }
                    throw new IOException(LocalText("菜单升级未通过检查，已恢复原版本。",
                        "Menu verification failed. The previous version was restored."),failure);
                }
                return backup;
            } finally {
                if(created && IsFile(temp))File.Delete(temp);
            }
        }
    }
}
