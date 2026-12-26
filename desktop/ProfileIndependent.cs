using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Workshop {
    // Per-profile independent inventory. A group owns private files and
    // the exact before/after bytes of each merged catalogue and menu.
    internal static partial class Profile {
        internal static partial class Independent {
            const string Location=@"WorkshopVehicles\independent-v1";
            const string Stream="mods/stream/vi-workshop-independent/";
            const string Textures="mods/textures/VI-Workshop/";
            const string Content="mods/stream/vi-workshop-addons/vehiclecontent.zmt";
            const string Handling="mods/rpf/platform/data/vehiclehandling.zmt";
            const string FlatHandling="mods/platform/data/vehiclehandling.zmt";
            const string LayoutError="VISE 的 mods_dir 与安装车辆时不同，请恢复原目录再操作。";
            const string SharedError="独立车正在使用同一份登记表或贴图组件。请先停用独立车，更新兼容车包后再重新生成独立车。";
            const string Menu="mods/VIWorkshop/addons.tsv",Session="WorkshopSession/VehicleForge/addons.tsv";
            const string Changed="车辆组文件与登记不符，已保留现有内容。";
            const string Rebuild="车库目录或菜单已变化，请重新合并独立车辆组。";
            internal sealed class Car { public string Id{get;set;} public string DisplayName{get;set;} public string Key{get;set;} public bool Disabled{get;set;} }
            internal sealed class Entry { public string Path{get;set;} public string Before{get;set;} public string After{get;set;} public bool Filtered{get;set;} }
            internal sealed class Group { public int Format{get;set;} public Car[] Cars{get;set;} public Entry[] Files{get;set;} public Entry[] Library{get;set;}
                internal Entry[] All {get{return Library??Files;}}
                internal Car[] Selected {get{return Cars.Where(c=>!c.Disabled).ToArray();}}
            }
            static string Place(string at,string name){
                var path=Path.Combine(at,name.Replace('/','\\'));
                GarageFile.Safe(path);
                return path;
            }
            static string Store(string root){return Place(root,Location);}
            static bool Digest(string h){return Regex.IsMatch(h??"",@"\A[0-9a-f]{64}\z");}
            static string Hash(string path){
                GarageFile.Safe(path);
                Require(!Directory.Exists(path),Changed);
                if(!File.Exists(path))return null;
                var n=new FileInfo(path).Length;
                Require(n>=0&&n<=192L*1024*1024,Changed);
                return GarageFile.HashFile(path);
            }
            static Group Read(string dir,string sha){
                var file=Place(dir,"group.json");
                Require(Digest(sha)&&Hash(file)==sha,Changed);
                var g=GarageFile.Json.Deserialize<Group>(GarageFile.Read(file,512*1024));
                Require(g!=null&&g.Format>=1&&g.Format<=3&&g.Cars!=null&&g.Files!=null&&g.Cars.Length<=32&&g.Cars.All(c=>c!=null),Changed);
                var active=g.Selected;
                bool split=active.Length!=g.Cars.Length;
                Require((g.Format==3)==(split||g.Cars.Length==0)&&split==(g.Library!=null),Changed);
                Require(g.All.All(f=>f!=null&&!f.Filtered),Changed);
                CheckSet(g.Cars,g.All,g.Format);
                if(split){
                    CheckSet(active,g.Files,g.Format);
                    var stored=g.Library.ToDictionary(f=>f.Path);
                    foreach(var f in g.Files){
                        Entry original;
                        Require(stored.TryGetValue(f.Path,out original)&&original.Before==f.Before,Changed);
                        bool table=f.Path==Menu||f.Path==Session||f.Path==Handling||AudioPath(f.Path)||f.Path.EndsWith(".zmt",StringComparison.Ordinal)&&!f.Path.StartsWith(Stream+"addon/",StringComparison.Ordinal);
                        Require(f.Filtered==table&&(table||original.After==f.After),Changed);
                    }
                }
                return g;
            }
            static void CheckSet(Car[] cars,Entry[] files,int format){
                if(cars.Length==0){Require(files.Length==0,Changed);return;}
                var handling=files.Any(f=>f!=null&&f.Path==FlatHandling)?FlatHandling:Handling;
                var required=new HashSet<string>{Menu,Session,handling,Stream+"vehiclehandling.zmt"};
                var tables=new HashSet<string>();
                var art=new HashSet<string>();
                foreach(var car in cars){
                    Require(car!=null,Changed);
                    GarageNames.CheckTarget(car.Id,true);
                    Require(GarageNames.Model(car.Id).ToString("x16")==car.Key&&
                        GarageFile.Text(car.DisplayName,160)==car.DisplayName&&car.DisplayName.Length>0,Changed);
                    string id=car.Id;
                    foreach(var suffix in new[]{"","_mid","_hi"})Require(required.Add(Stream+"addon/"+id+suffix+".zft"),Changed);
                    foreach(var alias in GarageRegistration.Bundles(id).Concat(new[]{GarageStartupNames.Resolve(id+"/handlinginfo"),"vg"+GarageNames.Meta(id).ToString("x8")}))
                        Require(required.Add(Stream+"addon/"+alias+".zmt"),Changed);
                    art.Add(Textures+id+".vibadge");
                }
                int classes=0,images=0,lists=0;
                var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach(var f in files){
                    Require(f!=null&&f.Path!=null&&names.Add(f.Path),Changed);
                    if(ProviderFile(f,format))continue;
                    if(AudioPath(f.Path)){
                        Require(format>=2 && f.Path==AudioTarget(handling) && Digest(f.After) &&
                            (f.Before==null||Digest(f.Before)),Changed);
                        continue;
                    }
                    Require(Digest(f.After)&&
                        ((f.Path==Menu||f.Path==Session||Shared(f.Path))?Digest(f.Before)&&f.Before!=f.After:f.Before==null),Changed);
                    if(required.Remove(f.Path))continue;
                    if(art.Remove(f.Path)){lists++;continue;}
                    if(f.Path.StartsWith(Textures,StringComparison.Ordinal)&&Regex.IsMatch(f.Path.Substring(Textures.Length),@"\A[0-9a-f]{16}\.dgtex\z")){images++;continue;}
                    string name=Path.GetFileName(f.Path);
                    Require((Shared(f.Path)||f.Path==Stream+name)&&tables.Add(name),Changed);
                    if(name=="vehiclecontent.zmt")continue;
                    Require(IsClass(name),Changed);
                    classes++;
                }
                Require(lists>0||!names.Contains(SingleProvider),Changed);
                Require(required.Count==0&&tables.Contains("vehiclecontent.zmt")&&classes>=1&&classes<=cars.Length&&images==2*lists&&
                    files.Single(f=>f.Path==handling).After==files.Single(f=>f.Path==Stream+"vehiclehandling.zmt").After,Changed);
            }
            static string Source(string dir,Entry f,bool on){
                return Place(dir,(f.Filtered?"selected/":"")+(on?"payload/":"original/")+f.Path);
            }
            static IEnumerable<Entry> Stored(Group g){
                return g.All.Concat(g.Files.Where(f=>f.Filtered));
            }
            static void Sources(string dir,Group g){
                foreach(var f in Stored(g)){
                    Require(Hash(Source(dir,f,true))==f.After,Changed);
                    if(f.Before!=null)Require(Hash(Source(dir,f,false))==f.Before,Changed);
                }
                VerifyMenu(dir,g.Cars,g.All);
                if(g.Library!=null)VerifyMenu(dir,g.Selected,g.Files);
            }
            static void VerifyMenu(string dir,Car[] cars,Entry[] files){
                if(cars.Length==0)return;
                string rows=String.Concat(cars.Select(c=>c.Id+"\t"+c.Key+"\t"+c.DisplayName+"\n"));
                foreach(string name in new[]{Menu,Session}){
                    var f=files.Single(x=>x.Path==name);
                    var old=GarageFile.Read(Source(dir,f,false),192*1024);
                    Require((old==""||old.EndsWith("\n"))&&GarageFile.Read(Source(dir,f,true),192*1024)==old+rows,Changed);
                }
            }
            static string Token(string dir){return GarageFile.Read(Place(dir,"receipt"),64);}
            static Group Load(string root){
                if(String.IsNullOrEmpty(root))return null;
                var dir=Store(root);
                if(!Directory.Exists(dir))return null;
                return Read(dir,Token(dir));
            }
            static bool Enabled(string root){
                var dir=Store(root);
                string flag=Place(dir,"enabled");
                if(!File.Exists(flag))return false;
                Require(GarageFile.Read(flag,64)==Token(dir),Changed);
                return true;
            }
            static void CheckRoot(string home,string root){
                if(IsDirectRoot(home,root)){
                    Require(!GarageBusy(root),"请先退出游戏，再更新 VISE 车库。");
                    Require(!String.IsNullOrEmpty(DirectGame(home,root)),
                        "新增车辆需要匹配的游戏目录和 VISE 文件覆盖设置，请重新检查直连配置。");
                    return;
                }
                var d=Confirmed(home);
                Require(d!=null&&d.isolated&&d.launcherCompatible&&d.compatible&&d.matched&&!d.locked&&Same.Equals(root,d.pair.runner)&&
                    Same.Equals(Path.GetDirectoryName(root),Join(home,"drives"))&&CurrentPaths(home,d)&&!GarageBusy(root),Vice.Close);
            }
            static string HandlingPath(string root,GarageStream vfs){
                if(!GarageStream.IsDirect(root))return Handling;
                if(Same.Equals(vfs.ModsRoot,Place(root,"mods")))return FlatHandling;
                Require(Same.Equals(vfs.ModsRoot,Place(root,"mods/rpf")),LayoutError);
                return Handling;
            }
            static void CheckLayout(string root,Group g){
                if(g.Files.Length==0)return;
                string expected=GarageStream.IsDirect(root)?HandlingPath(root,new GarageStream(root)):Handling;
                Require(g.All.Any(f=>f.Path==expected),LayoutError);
            }
            // An enabled independent group owns BOTH indexes, even when the
            // regular garage is empty. Never let a session writer flatten it.
            // Older menu installers sometimes left either file at its recorded
            // base value. Only that exact, reproducible state is recoverable.
            internal static bool EnsureSessionMenus(string root,string basis){
                Require(!GarageStream.IsDirect(root),DirectMenuError);
                string dir=Store(root);
                Action idle=()=>{
                    Require(!File.Exists(Place(root,SwitchJournal))&&!File.Exists(Place(dir,"pending")),Changed);
                };
                idle();
                Require(!File.Exists(dir),Changed);
                if(!Directory.Exists(dir))return false;
                string receipt=Token(dir);
                var g=Read(dir,receipt);
                if(!Enabled(root)||g.Selected.Length==0)return false;
                CheckLayout(root,g);
                var indexes=g.Files.Where(f=>f.Path==Menu||f.Path==Session).ToArray();
                string rows=basis+String.Concat(g.Selected.Select(c=>c.Id+"\t"+c.Key+"\t"+c.DisplayName+"\n"));
                Require(indexes.Length==2&&Utf8.GetByteCount(rows)<=192*1024,Changed);
                string before=GarageFile.Hash(Utf8.GetBytes(basis)),after=GarageFile.Hash(Utf8.GetBytes(rows));
                var missing=new List<Entry>();
                foreach(var f in indexes){
                    Require(f.Before==before&&f.After==after,Rebuild);
                    string current=Hash(Place(root,f.Path));
                    if(current==before)missing.Add(f);
                    else Require(current==after,Changed);
                }
                if(missing.Count==0)return true;

                // Check every source, including the filtered roster and its
                // immutable base. A damaged model must never be republished.
                Action recheck=()=>{
                    idle();
                    Require(!GarageBusy(root),Vice.Close);
                    Require(Token(dir)==receipt&&Enabled(root)&&Hash(Place(dir,"group.json"))==receipt,Changed);
                };
                recheck();
                Sources(dir,g);
                foreach(var f in g.Files)if(f.Path!=Menu&&f.Path!=Session)
                    Require(Hash(Place(root,f.Path))==f.After,Changed);
                // Prepare replacements away from the live menu. If interrupted
                // between renames, the next call can finish the other index.
                var staged=new Dictionary<Entry,string>();
                var backups=new Dictionary<Entry,string>();
                try{
                    foreach(var f in missing){
                        string temp=Place(dir,Guid.NewGuid().ToString("N")+".tmp");
                        staged.Add(f,temp);
                        Copy(Source(dir,f,true),temp,after);
                    }
                    foreach(var f in indexes)
                        Require(Hash(Place(root,f.Path))==(missing.Contains(f)?before:after),Changed);
                    foreach(var f in missing){
                        string path=Place(root,f.Path),backup=staged[f]+".bak";
                        recheck();
                        Require(Hash(path)==before&&Hash(staged[f])==after&&Hash(backup)==null,Changed);
                        File.Replace(staged[f],path,backup);
                        backups.Add(f,backup);
                        Require(Hash(backup)==before&&Hash(path)==after,Changed);
                    }
                    recheck();
                    CheckInventory(root,g,true);
                }catch{
                    foreach(var pair in backups){
                        string path=Place(root,pair.Key.Path);
                        recheck();
                        if(Hash(path)==after&&Hash(pair.Value)==before)File.Replace(pair.Value,path,null);
                    }
                    throw;
                }finally{
                    foreach(string temp in staged.Values)if(Hash(temp)==after)File.Delete(temp);
                }
                foreach(string backup in backups.Values)if(Hash(backup)==before)File.Delete(backup);
                return true;
            }
            internal static string VerifiedMenus(string root,string basis){
                Require(!File.Exists(Place(root,SwitchJournal))&&!File.Exists(Place(Store(root),"pending")),DirectMenuError);
                var g=Load(root);
                if(g!=null&&Enabled(root)){
                    CheckInventory(root,g,true);
                    basis+=String.Concat(g.Selected.Select(c=>c.Id+"\t"+c.Key+"\t"+c.DisplayName+"\n"));
                }
                string expected=GarageFile.Hash(Utf8.GetBytes(basis));
                foreach(string file in new[]{Menu,Session}){
                    var hash=Hash(Place(root,file));
                    Require(hash==expected||hash==null&&basis=="",DirectMenuError);
                }
                return basis;
            }
            internal static void CheckDirectChange(string home,string root,bool registration,List<GarageBadges.Change> art){
                Require(!GarageBusy(root),"请先退出游戏，再更新 VISE 车库。");
                Require(IsDirectRoot(home,root)&&Same.Equals(Runner(home),root),DirectMenuError);
                var g=Load(root);
                if(g!=null&&Enabled(root)&&g.Selected.Length>0){
                    // A plain replacement can coexist with the independent
                    // group. Replacing its base table needs a fresh merge.
                    Require(!registration,SharedError);
                    if(g.Files.Any(f=>f.Path.StartsWith(Textures,StringComparison.Ordinal))&&art!=null)
                        Require(!art.Any(c=>c.Name==GarageBadges.Plugin&&c.Next==null),SharedError);
                }
                if(registration)DirectMenu(home,root);
            }
            static void CheckInventory(string root,Group g,bool on){
                CheckLayout(root,g);
                foreach(var f in g.Files){
                    Require(Hash(Place(root,f.Path))==(on?f.After:f.Before),on?Changed:Rebuild);
                }
            }
            static void Conflicts(string root,Group g){
                if(g.Files.Length==0)return;
                var names=new Dictionary<string,string>(Same);
                foreach(var file in g.Files.Where(f=>f.Path.StartsWith(BaseStream,StringComparison.Ordinal))){
                    string leaf=Path.GetFileName(file.Path),stem=Path.GetFileNameWithoutExtension(leaf);
                    string key=leaf.EndsWith(".zft",StringComparison.Ordinal)?GarageNames.Model(stem).ToString("x16")+".zft":GarageNames.Meta(stem).ToString("x8")+".zmt";
                    var allowed=file.Before==null?"":Place(root,file.Path);
                    Require(!names.ContainsKey(leaf)&&!names.ContainsKey(key),Rebuild);
                    names.Add(leaf,allowed);names.Add(key,allowed);
                }
                var pending=new Stack<string>();
                var stream=Place(root,"mods/stream");
                // Count each overlaid table only once. The stream directory
                // may not have been created on a fresh direct installation.
                int limit=GarageStream.IsDirect(root)?new GarageStream(root).MaxFiles:Int32.MaxValue;
                int count=g.Files.Count(f=>f.Path.StartsWith(BaseStream,StringComparison.Ordinal)&&f.Before==null);
                Require(count<=limit,"流式资源数量可能超过 VISE 限制。");
                Require(!File.Exists(stream),Rebuild);
                if(Directory.Exists(stream))pending.Push(stream);
                while(pending.Count!=0){
                    var folder=pending.Pop();GarageFile.Safe(folder);
                    foreach(string p in Directory.EnumerateFileSystemEntries(folder)){
                        var attr=File.GetAttributes(p);
                        Require((attr&FileAttributes.ReparsePoint)==0,Changed);
                        if((attr&FileAttributes.Directory)!=0)pending.Push(p);
                        else{
                            Require(++count<=limit,"流式资源数量可能超过 VISE 限制。");
                            string allowed,leaf=Path.GetFileName(p);
                            if(names.TryGetValue(leaf,out allowed)||names.TryGetValue(Regex.Replace(leaf,"^0[xX]",""),out allowed))
                                Require(Same.Equals(p,allowed),Rebuild);
                        }
                    }
                }
                if(g.Files.Any(f=>f.Path.StartsWith(Textures,StringComparison.Ordinal))){
                    CheckProvider(root,g);
                    Require(Directory.GetFiles(Place(root,Textures),"*.vibadge").Length+g.Files.Count(f=>f.Path.EndsWith(".vibadge",StringComparison.Ordinal))<=32,Rebuild);
                }
            }
            static void Copy(string source,string target,string digest){
                Require(Hash(source)==digest&&!File.Exists(target),Changed);
                GarageFile.Make(Path.GetDirectoryName(target));
                GarageFile.Safe(target);
                File.Copy(source,target,false);
                Require(Hash(target)==digest,Changed);
            }
            // Prepare a complete copy before replacing a menu/table. The
            // persistent marker changes last. On interruption it describes
            // the exact generation to restore from the two immutable sets.
            static void Publish(string root,Group g,bool on){
                CheckLayout(root,g);
                var dir=Store(root);
                foreach(var f in on?g.Files.AsEnumerable():g.Files.Reverse()){
                    var path=Place(root,f.Path);
                    string current=Hash(path),wanted=on?f.After:f.Before;
                    if(current==wanted)continue;
                    Require(current==(on?f.Before:f.After),Changed);
                    Require(!GarageBusy(root,false),Vice.Close);
                    if(wanted==null){
                        Require(!on&&f.Before==null&&current==f.After&&
                            Hash(path)==current,Changed);
                        File.Delete(path);
                    }else{
                        string temp=Place(dir,Guid.NewGuid().ToString("N")+".tmp");
                        Copy(Source(dir,f,on),temp,wanted);
                        GarageFile.Make(Path.GetDirectoryName(path));
                        Require(Hash(path)==current&&!GarageBusy(root,false),Changed);
                        if(current==null)File.Move(temp,path);
                        else File.Replace(temp,path,null);
                    }
                    Require(Hash(path)==wanted,Changed);
                }
                CheckInventory(root,g,on);
            }
            static void Recover(string root,Group g){
                string dir=Store(root),tx=Place(dir,"pending");
                if(!File.Exists(tx))return;
                Require(!GarageBusy(root)&&GarageFile.Read(tx,64)==Token(dir),Changed);
                Sources(dir,g);
                Publish(root,g,Enabled(root));
                File.Delete(tx);
            }
            static void Set(string root,Group g,bool on){
                Require(!GarageBusy(root),Vice.Close);
                var dir=Store(root);
                Recover(root,g);
                var was=Enabled(root);
                CheckInventory(root,g,was);
                if(was==on)return;
                Sources(dir,g);
                if(on)Conflicts(root,g);
                string tx=Place(dir,"pending"),flag=Place(dir,"enabled");
                Require(!GarageBusy(root),Vice.Close);
                GarageFile.Save(tx,Token(dir));
                try{
                    Publish(root,g,on);
                    if(on)GarageFile.Save(flag,Token(dir));else File.Delete(flag);
                    File.Delete(tx);
                }catch{
                    if(!GarageBusy(root)&&File.Exists(tx))Recover(root,g);
                    throw;
                }
            }
            // Local provisioning for prebuilt groups. The automatic desktop
            // route uses an in-process plan and never accepts a path.
            internal static void Register(string home,string src,string digest){
                string root=Runner(home);
                CheckRoot(home,root);
                string dest=Store(root);
                Require(!Directory.Exists(dest)&&!File.Exists(dest),Changed);
                var g=Read(src,digest);
                Sources(src,g);CheckInventory(root,g,false);Conflicts(root,g);
                string tmp=Place(root,Location+"-"+Guid.NewGuid().ToString("N"));
                Require(!Directory.Exists(tmp),Changed);
                foreach(var f in Stored(g)){
                    if(f.After!=null)Copy(Source(src,f,true),Source(tmp,f,true),f.After);
                    if(f.Before!=null)Copy(Source(src,f,false),Source(tmp,f,false),f.Before);
                }
                Copy(Place(src,"group.json"),Place(tmp,"group.json"),digest);
                GarageFile.Save(Place(tmp,"receipt"),digest);
                CheckRoot(home,root);
                Directory.Move(tmp,dest);
                Set(root,Load(root),true);
            }
            internal static object Handle(string home,string action){
                string root=Runner(home);
                if(!String.IsNullOrEmpty(root)&&!GarageBusy(root))RecoverSwitch(root);
                var g=Load(root);
                bool change=action!="garage.independent";
                if(change){
                    CheckRoot(home,root);
                    Require(g!=null&&(action=="garage.independentEnable"||action=="garage.independentDisable"),Changed);
                    if(!IsDirectRoot(home,root)&&Enabled(root)){
                        Recover(root,g);
                        EnsureSessionMenus(root,MenuContents(home,root));
                    }
                    if(action=="garage.independentEnable"&&IsDirectRoot(home,root)&&
                        g.Files.Any(f=>f.Path.StartsWith(Textures,StringComparison.Ordinal)))CheckBadgeTarget(home,root,true);
                    Set(root,g,action=="garage.independentEnable");
                }
                bool canChange=g!=null&&!GarageBusy(root);
                if(canChange&&File.Exists(Place(Store(root),"pending")))Recover(root,g);
                bool enabled=g!=null&&Enabled(root);
                return new {enabled,canChange,receipt=g==null?null:Token(Store(root)),cars=(g==null?new Car[0]:g.Cars)
                    .Select(c=>new{id=c.Id,displayName=c.DisplayName,disabled=!enabled||c.Disabled}).ToArray()};
            }
            // Only inspect the verified, active LOD used by the game. A saved
            // but disabled group must not contribute runtime bone indices.
            internal static void ObservationRigs(string root,Action<Car,byte[],uint> add){
                if(!Enabled(root))return;
                var g=Load(root);
                Require(g!=null,Changed);
                var byName=g.Files.ToDictionary(f=>f.Path);
                Func<string,int,byte[]> read=(leaf,limit)=>{
                    string name=Stream+"addon/"+leaf;
                    var bytes=Small(Place(root,name),limit);
                    Require(GarageFile.Hash(bytes)==byName[name].After,Changed);
                    return bytes;
                };
                foreach(var car in g.Selected){
                    string model=car.Id+".zft",main=GarageRegistration.Bundles(car.Id)[2]+".zmt";
                    var raw=read(model,192*1024*1024);
                    GarageResource.Verify(model,car.Id,raw);
                    add(car,raw,IndependentUpload.ObservationLayout(read(main,1024*1024),car.Id));
                }
            }
            internal static void Bind(){
                GarageBadges.Additional=(root,path)=>{
                    if(!Enabled(root))return false;
                    var f=Load(root).Files.FirstOrDefault(x=>x.Path==Textures+Path.GetFileName(path));
                    return f!=null&&Same.Equals(path,Place(root,f.Path))&&Hash(path)==f.After;
                };
            }
            // Never present a merged table to the older two-owner writer.
            // Reattach the independent set after that writer validates its
            // own sources and rebuilds both menus, before the launcher opens.
            internal static object Around(string root,bool launching,Func<object> run){
                if(!String.IsNullOrEmpty(root))Originals.RequireStandalone(root);
                if(!String.IsNullOrEmpty(root))RecoverSwitch(root);
                var g=Load(root);
                if(g==null)return run();
                Require(!GarageBusy(root),Vice.Close);
                Recover(root,g);
                if(!Enabled(root)||g.Files.Length==0)return run();
                if(GarageStream.IsDirect(root)){
                    Require(!launching,DirectMenuError);
                    CheckLayout(root,g);
                    return run();
                }
                Joint.CheckSessionMenus(root);
                Set(root,g,false);
                bool attached=false;
                Action<string> attach=r=>{
                    Require(Same.Equals(root,r),Changed);
                    Set(root,g,true);attached=true;
                };
                if(launching)BeforeGameStart=attach;
                try{
                    var result=run();
                    if(launching)Require(attached,Changed);
                    return result;
                }finally{
                    BeforeGameStart=null;
                    if(!attached&&!GarageBusy(root)){
                        // Ordinary garage changes may intentionally replace
                        // the old roster. Keep that valid result if so.
                        if(g.Files.All(f=>Hash(Place(root,f.Path))==f.Before))attach(root);
                    }
                }
            }
        }
    }
}
