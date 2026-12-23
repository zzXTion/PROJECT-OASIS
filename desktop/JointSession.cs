using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        // The source packages retain ownership of their exact bytes. Only an
        // isolated profile may publish the joint catalog and texture provider.
        // Recover the two source sets before either independent transaction.
        internal static class Joint {
            const string Base=@"mods\stream",Add=@"mods\stream\vi-workshop-addons",Plugins="plugins";
            const string Scratch=@"WorkshopVehicles\joint",Journal=@"WorkshopVehicles\joint.json";
            const string Content="vehiclecontent.zmt",Sport="vehicles_cars_sport.zmt",Art="textures";
            static readonly string[] Slots={Content,Sport,Art};
            static string home;
            internal static Func<string,bool> IndependentCombined=root=>false;
            internal static Func<string,string,string> CatalogueBase=(root,path)=>path;
            static string PathFor(string root,string slot,int index){
                string path;
                if(index<2)path=slot==Art?Join(root,Join(Plugins,index==0?GarageRomaTextures.RomaPlugin:GarageBadges.Plugin)):
                    Join(root,Join(index==0?Base:Add,slot));
                else if(index==2)path=slot==Art?Join(root,Join(Plugins,GarageRomaTextures.Plugin)):PathFor(root,slot,1);
                else path=Join(root,Join(Scratch,slot+"."+index));
                GarageFile.Safe(path);
                return path;
            }
            internal sealed class Row {
                public string Slot,Original,Workshop,Output;
                internal string Input(int i){return i==0?Original:Workshop;}
            }
            static bool Scoped(string root){
                return !String.IsNullOrEmpty(root)&&Same.Equals(Path.GetDirectoryName(root),Join(home,"drives"))&&
                    root.EndsWith(".vi",StringComparison.OrdinalIgnoreCase)&&Has(root,"workshop-profile.json")&&Local(root)!="";
            }
            static bool Roma(string root){
                return Scoped(root)&&Get(ReadMap(Join(root,"workshop-originals-v1.json")),"roma")=="enabled";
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
            static string Stock(string slot){
                return slot==Content?"fe8e347002e7eac3c28d5e797c5a02897220cc94461b196121a83caa85911b5e":
                    slot==Sport?"57716f273715b7a745fd27a6203e7d0c8e0ff5e0893085eb2e71808068002867":GarageRomaTextures.RomaDigest;
            }
            static string Expected(GarageBook book,string slot){
                if(slot==Art)return GarageBadges.Digest;
                string hash;
                Require(book.Registration!=null&&book.Registration.Files.ContainsKey(slot),"缺少合并车辆的原始安装记录。");
                hash=book.Registration.Files[slot];return hash;
            }
            static Row[] Read(string root){
                string journal=Join(root,Journal);
                Require(Scoped(root)&&Local(journal)!="","联合车辆记录目录异常。");
                if(!File.Exists(journal))return new Row[0];
                var rows=Json.Deserialize<Row[]>(GarageFile.Read(journal,4096));
                Require(rows!=null&&rows.Length>=1&&rows.Length<=3&&rows.All(x=>x!=null&&Slots.Contains(x.Slot))
                    &&rows.Select(x=>x.Slot).Distinct().Count()==rows.Length,"联合车辆记录损坏。");
                var book=ReadBook(root);
                foreach(var r in rows)Require(r.Original==Stock(r.Slot)&&r.Workshop==Expected(book,r.Slot)&&
                    (r.Slot==Art?r.Output==GarageRomaTextures.Digest:!String.IsNullOrEmpty(r.Output)&&r.Output.Length==64),
                    "联合车辆安装记录已变更。");
                return rows;
            }
            // During play, inventory checks validate the active output before
            // comparing each owner's independently retained input digest.
            static string Logical(string path){
                string name=Path.GetFileName(path);
                string slot=name==GarageBadges.Plugin||name==GarageRomaTextures.RomaPlugin?Art:name;
                if(!Slots.Contains(slot)&&!name.StartsWith("vehicles_cars_",StringComparison.Ordinal))return path;
                var saved=Saved(home);
                if(saved==null||String.IsNullOrEmpty(saved.runner))return path;
                if(!Scoped(saved.runner))
                    return IsDirectRoot(home,saved.runner)?CatalogueBase(saved.runner,path):path;
                string root=saved.runner;
                if(!Has(root,Journal)||!Slots.Contains(slot))return CatalogueBase(root,path);
                for(int i=0;i<2;i++)if(Same.Equals(path,PathFor(root,slot,i))){
                    var r=Read(root).FirstOrDefault(x=>x.Slot==slot);
                    if(r==null)return CatalogueBase(root,path);
                    string original=PathFor(root,slot,3+i);
                    Require(Match(CatalogueBase(root,PathFor(root,slot,2)),r.Output)&&Match(original,r.Input(i)),
                        "联合车辆资源有变化，请关闭游戏和启动器后重试。");
                    return original;
                }
                return CatalogueBase(root,path);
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
                    Prepare(r);
                };
                OriginalPath=GarageStream.OriginalPath=Logical;
                CheckJointOriginal=(d,folderPath)=>{
                    var book=ReadBook(d.pair.runner);
                    if(book.Registration!=null)
                        Require(GarageStream.Matches(Join(d.pair.runner,Add),book.Registration),"新增车文件已在外部变更，未启用 Roma。");
                    GaragePackage.LoadLamps(d.pair.runner,home,book.Cars);
                    GarageRomaTables.Build(d.pair.game,book.Cars.ToArray(),folderPath);
                };
                GarageRegistration.CheckJoint=(root,game,cars)=>{
                    if(IsDirectRoot(home,root))Independent.CheckDirectChange(home,root,true,null);
                    if(Roma(root)){
                        GaragePackage.LoadLamps(root,home,cars);
                        GarageRomaTables.Build(game,cars,Join(root,Base));
                    }
                };
                CheckMenu=(root,path)=>{
                    var book=ReadBook(root);
                    if(book.Registration==null)return false;
                    string hash;
                    Require(book.Registration.Files.TryGetValue("VehicleForge/addons.tsv",out hash)&&Match(path,hash),
                        "新增载具索引与车库不一致，请先检查已安装的车辆。");
                    return true;
                };
                ManagedTable=(root,path)=>{
                    var name=Path.GetFileName(path);
                    if(!Scoped(root)||(name!=Content&&name!=Sport))return false;
                    if(Same.Equals(path,PathFor(root,name,0))&&!Same.Equals(path,CatalogueBase(root,path)))
                        return Match(CatalogueBase(root,path),Stock(name));
                    if(!Same.Equals(path,PathFor(root,name,1)))return false;
                    var book=ReadBook(root);
                    return book.Registration!=null&&book.Registration.Files.ContainsKey(name)&&Match(Logical(path),Expected(book,name));
                };
                GarageStream.IsRomaTable=(root,path)=>{
                    var name=Path.GetFileName(path);
                    return (name==Content||name==Sport)&&Roma(root)&&Same.Equals(path,PathFor(root,name,0))&&Match(path,Stock(name));
                };
                CombinedPlugin=(root,path)=>Roma(root)&&Same.Equals(path,PathFor(root,Art,2))&&
                    (Has(root,Journal)&&Read(root).Any(x=>x.Slot==Art)||IndependentCombined(root))&&Match(path,GarageRomaTextures.Digest);
            }
            internal static bool DirectBase(string root,string file,byte[] bytes){
                var registration=ReadBook(root).Registration;
                string digest;
                return registration!=null && registration.Files.TryGetValue(file,out digest) && GarageFile.Hash(bytes)==digest;
            }
            internal static void Restore(string root){
                if(!Scoped(root)||!Has(root,Journal))return;
                Require(!TrialBusy(),Vice.Close);
                var rows=Read(root);
                // Do not dismantle a working joint profile when other files in
                // its installation have changed. Partial publishes still recover.
                if(rows.Any(r=>r.Slot==Content)&&rows.All(r=>Match(PathFor(root,r.Slot,2),r.Output))){
                    var book=ReadBook(root);
                    Require(book.Registration!=null&&GarageStream.Matches(Join(root,Add),book.Registration),
                        "已安装的新增车文件有变化，已保留当前试车配置。");
                }
                // Verify the entire transaction before moving even the first provider.
                // A crash may have left individual inputs at either location.
                foreach(var r in rows){
                    var dest=PathFor(root,r.Slot,2);
                    for(int i=0;i<2;i++){
                        string file=PathFor(root,r.Slot,i),backup=PathFor(root,r.Slot,i+3);
                        Require(!Directory.Exists(backup)&&!Directory.Exists(file),"原车辆资源位置已被占用。");
                        if(!File.Exists(backup)){
                            Require(Match(file,r.Input(i)),"未找到完整的合并前资源，已保留现场。");
                        }else{
                            Require(Match(backup,r.Input(i)),"合并前资源已被外部更改。");
                            Require(!File.Exists(file)||(Same.Equals(file,dest)&&Match(dest,r.Output)),"合并资源已在外部更改，未覆盖。");
                        }
                    }
                    if(r.Slot==Art)Require(!Directory.Exists(dest)&&(!File.Exists(dest)||
                        (File.Exists(PathFor(root,r.Slot,4))&&Match(dest,r.Output))),"联合贴图组件异常，已保留现场。");
                    string temp=PathFor(root,r.Slot,5);
                    Require(!Directory.Exists(temp)&&(!File.Exists(temp)||Match(temp,r.Output)),"联合暂存文件异常。");
                }
                Require(!TrialBusy(),Vice.Close);
                foreach(var r in rows.Reverse()){
                    var dest=PathFor(root,r.Slot,2);
                    for(int i=1;i>=0;i--){
                        string file=PathFor(root,r.Slot,i),backup=PathFor(root,r.Slot,i+3);
                        if(!File.Exists(backup)){
                            Require(Match(file,r.Input(i)),"未找到完整的合并前资源，已保留现场。");continue;
                        }
                        Require(Match(backup,r.Input(i)),"合并前资源已被外部更改。");
                        if(i==1&&File.Exists(dest)){
                            Require(Match(dest,r.Output),"合并资源已在外部更改，未覆盖。");
                            File.Delete(dest);
                        }
                        Require(!File.Exists(file)&&!Directory.Exists(file),"原车辆资源位置已被占用。");
                        File.Move(backup,file);
                    }
                    string temp=PathFor(root,r.Slot,5);
                    if(File.Exists(temp)){Require(Match(temp,r.Output),"联合暂存文件异常。");File.Delete(temp);}
                }
                File.Delete(Join(root,Journal));
            }
            internal static void Prepare(string root){
                if(!Roma(root))return;
                var d=Confirmed(home);
                Require(d!=null&&d.isolated&&!d.locked&&Same.Equals(root,d.pair.runner)&&CurrentPaths(home,d)&&!TrialBusy(),Vice.Close);
                var book=ReadBook(root);
                Require(!Has(root,Journal),"已有合并操作，需先还原上次试车文件。");
                GaragePackage.LoadLamps(root,home,book.Cars);
                var outputs=GarageRomaTables.Build(d.pair.game,book.Cars.ToArray(),Join(root,Base),
                    GarageAddons.Legacy(book),GarageAddons.HasPrivateTables(book));
                if(outputs.Count>0)Require(book.Registration!=null&&GarageStream.Matches(Join(root,Add),book.Registration),
                    "已安装的新增车文件有变化，未合并。");
                var art=book.Cars.Where(c=>c.Enabled&&c.Current.Art!=null).ToArray();
                if(art.Length>0){
                    Require(art.Length<=32,"工坊贴图车辆超过数量限制。");
                    GarageRomaTextures.Validate(root);
                    outputs.Add(Art,GarageRomaTextures.Bytes());
                }
                if(outputs.Count==0)return;
                Folder(root,Scratch);
                var rows=outputs.Select(x=>new Row{Slot=x.Key,Original=Stock(x.Key),Workshop=Expected(book,x.Key),Output=GarageFile.Hash(x.Value)}).ToArray();
                foreach(var r in rows){
                    for(int i=0;i<2;i++)Require(Match(PathFor(root,r.Slot,i),r.Input(i)),"合并前车辆资料与安装记录不符。");
                    for(int i=3;i<=5;i++){
                        string file=PathFor(root,r.Slot,i);
                        Require(!File.Exists(file)&&!Directory.Exists(file),"联合试车暂存位置已被占用。");
                    }
                }
                Atomic(Join(root,Journal),Json.Serialize(rows));
                try{
                    foreach(var r in rows){
                        string temp=PathFor(root,r.Slot,5);
                        var bytes=outputs[r.Slot];
                        using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            f.Write(bytes,0,bytes.Length);f.Flush(true);
                        }
                        Require(Match(temp,r.Output)&&!TrialBusy(),"联合资源未能通过写入检查。");
                        for(int i=0;i<2;i++)File.Move(PathFor(root,r.Slot,i),PathFor(root,r.Slot,3+i));
                        File.Move(temp,PathFor(root,r.Slot,2));
                        Require(Match(PathFor(root,r.Slot,2),r.Output),"联合试车数据回读不一致。");
                    }
                }catch{Restore(root);throw;}
            }
            internal static object Launch(string root,Func<object> action){
                if(!Scoped(root)||!Has(root,Journal))return action();
                Restore(root);
                try{return action();}
                catch{
                    if(!TrialBusy()&&!Has(root,Journal)&&!Has(root,"workshop-originals-pending.json"))Prepare(root);
                    throw;
                }
            }
            static bool Busy(string root){
                return TrialBusy();
            }
            internal static object Change(string root,Func<object> action){
                if(!Scoped(root))return action();
                Require(!Busy(root),Vice.Close);
                Restore(root);
                try{return action();}
                finally{
                    if(!Busy(root)&&!Has(root,"workshop-originals-pending.json")){
                        Prepare(root);
                        SessionMenu(home,root);
                    }
                }
            }
        }
    }
}
