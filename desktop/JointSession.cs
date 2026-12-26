using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        internal static class Joint {
            const string Base=@"mods\stream";
            static string home;
            static bool Scoped(string root){
                return !String.IsNullOrEmpty(root)&&Same.Equals(Path.GetDirectoryName(root),Join(home,"drives"))&&
                    root.EndsWith(".vi",StringComparison.OrdinalIgnoreCase)&&Has(root,"workshop-profile.json")&&Local(root)!="";
            }
            static GarageBook ReadBook(string root){
                string key=GarageFile.Hash(GarageFile.Utf8.GetBytes(root.ToLowerInvariant())).Substring(0,20);
                string path=Path.Combine(home,"Garage",key,"vehicles.json");GarageFile.Safe(path);
                if(!File.Exists(path))return new GarageBook();
                var book=GarageFile.Json.Deserialize<GarageBook>(GarageFile.Read(path,48*1024*1024));
                book.Validate();
                Require(book.Registration==null||Same.Equals(book.Stream,Join(root,Base)),"合并试车需要工坊原有的流式目录。");
                return book;
            }
            static bool Match(string path,string hash){
                return IsFile(path)&&new FileInfo(path).Length<=4*1024*1024&&GarageFile.HashFile(path)==hash;
            }
            internal static void Bind(string folder){
                home=folder;
                GarageStream.IsDirect=r=>IsDirectRoot(home,r);
                GarageStream.HostBusy=HostDiscovery.Busy;
                GarageSound.DirectReady=root=>{
                    var d=Confirmed(home);
                    return d!=null&&Same.Equals(root,d.pair.runner)&&HostSessionReady(home,d);
                };
                GarageRegistration.DirectGame=DirectGame;
                GarageStorage.CheckDirect=(root,registration,art)=>Independent.CheckDirectChange(home,root,registration,art);
                GarageStorage.DirectIndex=(root,previous,current)=>SyncDirectMenus(home,root,previous,current);
                GarageBadges.CheckProfile=CheckBadgeTarget;
                BadgeLaunch=(h,r)=>{
                    var store=new GarageStorage(r,h);
                    if(GarageAddons.Legacy(store.Book)||GarageAddons.NeedsEntryRepair(store.Book))store.UpgradeRegistration();
                    GarageBadges.Plan(store,h,store.Book,store.Book,true);
                };
                GarageRegistration.CheckJoint=(root,game,cars)=>{
                    if(IsDirectRoot(home,root))Independent.CheckDirectChange(home,root,true,null);
                };
                CheckMenu=(root,path)=>{
                    var book=ReadBook(root);
                    if(book.Registration==null)return false;
                    string hash;
                    Require(book.Registration.Files.TryGetValue("VehicleForge/addons.tsv",out hash)&&Match(path,hash),
                        "新增载具索引与车库不一致，请先检查已安装的车辆。");
                    return true;
                };
            }
            internal static void CheckSessionMenus(string root){
                if(Scoped(root))Independent.EnsureSessionMenus(root,MenuContents(home,root));
            }
            internal static bool DirectBase(string root,string file,byte[] bytes){
                var registration=ReadBook(root).Registration;
                string digest;
                return registration!=null && registration.Files.TryGetValue(file,out digest) && GarageFile.Hash(bytes)==digest;
            }
            static bool Busy(string root){
#if TEST_BUILD
                // The smoke harness runs against inert files in its own temporary home.
                if(Same.Equals(root,Join(home,@"drives\fixture.vi")))return false;
#endif
                return TrialBusy();
            }
            internal static object Change(string root,Func<object> action){
                if(!Scoped(root))return action();
                Originals.RequireStandalone(root);
                Require(!Busy(root),Vice.Close);
                try{return action();}
                finally{if(!Busy(root))SessionMenu(home,root);}
            }
        }
    }
}
