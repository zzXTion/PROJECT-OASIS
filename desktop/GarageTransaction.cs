using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Collections.Generic;

namespace Workshop {
    // Staging is private to this profile. No host registration is inferred from an index.
    internal static class GarageAddons {
        internal const string Waiting="新车仍需本机启动目录、组件关联和宿主注册。可先存到车库，暂时无法进入游戏试车。";
        internal const string SetId="workshop_addon_set";
        const int PartsRevision=1,CurrentRevision=3;
        internal static IEnumerable<GarageCar> Active(GarageBook book) {
            return book.Cars.Where(c=>c.Route=="addon" && c.Enabled).OrderBy(c=>c.Id,StringComparer.Ordinal);
        }
        internal static bool Legacy(GarageBook book) {
            if(book.Registration==null)return false;
            var files=book.Registration.Files;
            return Active(book).Any(c=>!files.ContainsKey("addon/"+GarageRegistration.Alias(c.Id)+".zmt"));
        }
        internal static bool HasPrivateTables(GarageBook book){
            if(book.Registration==null)return false;
            return GarageTransport.Ordered(Active(book)).Any(name=>
                book.Registration.Files.ContainsKey("addon/"+GarageTransport.Alias(name)+".zmt"));
        }
        // Versions 1 and 2 can have the same immutable package. Inspect the
        // installed registration separately from the user's editable settings.
        internal static bool NeedsEntryRepair(GarageBook book){
            if(book.Registration==null||!Active(book).Any())return false;
            return book.Registration.Files.Keys.Any(GarageTransport.FileName)||HasPrivateTables(book)||
                (book.RegistrationRevision<CurrentRevision&&Active(book).Any(c=>c.Current.Transport!=null));
        }
        internal static bool NeedsRefresh(GarageBook book){
            return book.Registration!=null&&(NeedsEntryRepair(book)||book.RegistrationRevision<PartsRevision)&&
                Active(book).Any()&&!Legacy(book);
        }
        internal static void Stamp(GarageBook book){
            book.RegistrationRevision=book.Registration==null?0:CurrentRevision;
        }
        internal static GarageVersion Expected(GarageBook book) {
            var v=new GarageVersion{IsSet=true,Files=new Dictionary<string,string>{
                {"vehiclecontent.zmt",""},
                {"VehicleForge/addons.tsv",""},{"VehicleForge/resources.tsv",""}}};
            foreach(var car in Active(book)) {
                v.Files[GarageComponents.Catalog(car.Current.Donor)]="";
                foreach(string name in GarageRegistration.Bundles(car.Id))v.Files.Add("addon/"+name+".zmt","");
                foreach(var pair in car.Current.Files) {
                    // Source hashes remain on Current.Files. Installation hashes
                    // come from the verified, offset-applied copies in staging.
                    if(pair.Key.EndsWith(".zft",StringComparison.Ordinal))
                        v.Files.Add("addon/"+pair.Key,GarageSeatBinding.HasOffset(car.Current.Transport)?"":pair.Value);
                }
            }
            return v;
        }
        internal static bool Changed(GarageBook old,GarageBook next) {
            return !Active(old).Select(c=>c.Current.Sha).SequenceEqual(Active(next).Select(c=>c.Current.Sha));
        }
        internal static void Check(GarageBook book) {
            var cars=book.Cars.Where(c=>c.Route=="addon").ToArray();
            GarageNames.Require(cars.Length<=256,"新车菜单最多容纳 256 个项目。");
            var files=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var keys=new HashSet<string>();
            foreach(var c in cars) {
                GarageNames.CheckTarget(c.Id,true);
                foreach(string f in c.Current.Files.Keys) {
                    string key=GarageNames.ResourceRow(f).Split('\t')[1];
                    GarageNames.Require(files.Add(f) && keys.Add(Path.GetExtension(f)+key),"新增车辆与车库已有的资源编号或文件重名。");
                }
            }
        }
        internal static string Stage(GarageStorage store,GarageBook book,string token) {
            Check(book);
            var rows=book.Cars.Where(c=>c.Route=="addon").OrderBy(c=>c.Id,StringComparer.Ordinal).ToArray();
            book.Addons=rows.Length>0?token:"";
            if(rows.Length==0)return "";
            string root=Path.Combine(store.Home,"addons",token);
            Merge(store,rows,root);
            var active=Active(book).ToArray();
            if(active.Length==rows.Length || active.Length==0)return root;
            string selected=Path.Combine(root,"selected");
            Merge(store,active,selected);
            return selected;
        }
        static void Merge(GarageStorage store,GarageCar[] rows,string root) {
            string output=Path.Combine(root,"common","sdk_addons");
            GarageFile.Make(output);
            var indexes=new List<string>();
            var resources=new List<string>();
            foreach(var entry in rows) {
                string path=store.Archive(entry.Current.Sha);
                var p=GaragePackage.Open(path,entry.Current.Sha);
                GarageNames.Require(p.Id==entry.Id && p.Addon && p.EngineSound==entry.Current.EngineSound &&
                    GarageTransport.Same(p.Transport,entry.Current.Transport),
                    "暂存车辆的身份发生变化。");
                p.Extract(path,output,false);
                indexes.Add(p.Index); resources.Add(p.ResourceIndex);
            }
            GarageFile.Save(Path.Combine(root,"addons.tsv"),String.Concat(indexes));
            GarageFile.Save(Path.Combine(root,"resources.tsv"),String.Concat(resources));
        }
    }

    internal sealed class GaragePlan {
        public string Token,Stream;
        public bool DirectMenu;
        public List<Change> Cars=new List<Change>();
        public List<GarageBadges.Change> Artwork=new List<GarageBadges.Change>();
        public sealed class Change {public string Id;public GarageVersion Old,Next;}
    }

    // Only rename complete verified directories on the same volume. The final JSON replace is
    // the commit point. Before it we can restore the original directories, after it only clean up.
    internal sealed class GarageStorage {
        internal static Action<string,bool,List<GarageBadges.Change>> CheckDirect=null;
        internal static Action<string,GarageVersion,GarageVersion> DirectIndex=null;
        internal readonly string Runner,Home;
        readonly string app;
        internal readonly GarageStream Vfs;
        readonly string state,journal;
        internal GarageBook Book;
        internal GarageStorage(string runner,string home) {
            GarageNames.Require(!String.IsNullOrEmpty(runner) && Directory.Exists(runner),"请先在设置中确认启动器。");
            Runner=Path.GetFullPath(runner).TrimEnd('\\');
            app=home;
            GarageFile.Safe(Runner);
            Vfs=new GarageStream(Runner);
            string key=GarageFile.Hash(GarageFile.Utf8.GetBytes(Runner.ToLowerInvariant())).Substring(0,20);
            Home=Path.Combine(Path.GetFullPath(home),"Garage",key);
            GarageFile.Safe(Home);
            state=Path.Combine(Home,"vehicles.json");journal=Path.Combine(Home,"pending.json");
            Book=File.Exists(state)?GarageFile.Json.Deserialize<GarageBook>(GarageFile.Read(state,48*1024*1024)):new GarageBook();
            Book.Validate();
            GarageEngineSound.CheckState(Book);
            GarageNames.Require((Book.Registration!=null)==GarageAddons.Active(Book).Any(),"新增安装记录与车库状态不匹配。");
            if(File.Exists(journal)){
                GarageNames.Require(!GarageStream.Running(Runner),"上一次安装未完成，请关闭游戏后重新打开车库，自动恢复之前的状态。");
                Recover();
            }
        }
        internal string CheckAddons(GarageBook book) {
            if(!Vfs.Ready)return Vfs.Message;
            if(GarageAddons.Active(book).Any(c=>c.Current.Files.ContainsKey(c.Id+"_handlinginfo.zmt")))
                return "独立操控表还需要专用启动目录。可先保存到车库。";
            try {return GarageRegistration.Check(Runner,app,book)??"";}
            catch(Exception ex){return "暂不能启用新增车辆。"+ex.Message;}
        }
        string Destination(string id) {return id==GarageAddons.SetId?Vfs.AddonFolder:Vfs.Destination(id);}
        static void ClearStaged(string dir,IEnumerable<GarageCar> rows) {
            string common=Path.Combine(dir,"common"),files=Path.Combine(common,"sdk_addons");
            GarageFile.Safe(files);
            var index=new List<string>();var resources=new List<string>();
            var expected=new GarageVersion{Files=new Dictionary<string,string>()};
            foreach(var item in rows.OrderBy(c=>c.Id,StringComparer.Ordinal)){
                foreach(var pair in item.Current.Files)expected.Files.Add(pair.Key,pair.Value);
                index.Add(item.Id+"\t"+GarageNames.Model(item.Id).ToString("x16")+"\t"+item.Current.DisplayName+"\n");
                resources.AddRange(item.Current.Files.Keys.Select(GarageNames.ResourceRow).OrderBy(n=>n,StringComparer.Ordinal).Select(n=>n+"\n"));
            }
            string a=Path.Combine(dir,"addons.tsv"),b=Path.Combine(dir,"resources.tsv");
            GarageNames.Require(GarageFile.Read(a,256*1024)==String.Concat(index) && GarageFile.Read(b,256*1024)==String.Concat(resources),
                "备份清单已改变。");
            RemoveVerified(files,expected);
            Directory.Delete(common,false);
            File.Delete(a);File.Delete(b);Directory.Delete(dir,false);
        }
        internal string Archive(string sha) {
            GarageNames.Require(Regex.IsMatch(sha??"",@"\A[0-9a-f]{64}\z"),"无效的车库包编号。");
            string path=Path.Combine(Home,"packages",sha+".viCAR");
            GarageFile.Safe(path);
            return path;
        }
        internal void Keep(string source,GaragePackage p) {
            string dest=Archive(p.Sha);
            GarageFile.Make(Path.GetDirectoryName(dest));
            if(!File.Exists(dest)) {
                string temp=Path.Combine(Path.GetDirectoryName(dest),Guid.NewGuid().ToString("N")+".tmp");
                try {
                    File.Copy(source,temp,false);
                    GarageNames.Require(GarageFile.HashFile(temp)==p.Sha,"归档副本验证失败。");
                    File.Move(temp,dest);
                } finally {if(File.Exists(temp)) File.Delete(temp);}
            }
            GarageNames.Require(GarageFile.HashFile(dest)==p.Sha,"已存车辆包被改动，请检查车库。");
        }
        static IEnumerable<string> Packages(GarageBook book) {
            return book.Cars.SelectMany(c=>new[]{c.Current,c.Previous}).Where(v=>v!=null).Select(v=>v.Sha);
        }
        // Only reclaim data explicitly listed by the last committed record. Never walk or
        // recursively delete an unknown directory. Changed local files are retained.
        internal string Prune(GarageBook old) {
            const string notice=" 部分旧备份被改动或占用，已保留。";
            try {
                if(!String.IsNullOrEmpty(old.Addons) && old.Addons!=Book.Addons) {
                    string dir=Path.Combine(Home,"addons",Token(old.Addons));
                    string selected=Path.Combine(dir,"selected");
                    if(Directory.Exists(selected))ClearStaged(selected,GarageAddons.Active(old));
                    ClearStaged(dir,old.Cars.Where(c=>c.Route=="addon"));
                }
                foreach(string sha in Packages(old).Except(Packages(Book))){
                    string file=Archive(sha);
                    if(!File.Exists(file))continue;
                    if(GarageFile.HashFile(file)!=sha)return notice;
                    File.Delete(file);
                }
                return "";
            } catch(IOException){return notice;}
              catch(UnauthorizedAccessException){return notice;}
              catch(InvalidOperationException){return notice;}
        }
        static string Token(string token) {
            GarageNames.Require(Regex.IsMatch(token??"",@"\A[0-9a-f]{32}\z"),"安装记录不完整，请检查车库。");
            return token;
        }
        static void RemoveVerified(string path,GarageVersion version) {
            if(!Directory.Exists(path))return;
            GarageFile.Safe(path);
            var files=GarageStream.Snapshot(path,version.IsSet);
            foreach(var file in files) {
                string digest;
                GarageNames.Require(version.Files.TryGetValue(file.Key,out digest) && file.Value==digest,
                    "检测到外部更改，已停止清理工坊临时文件。");
            }
            foreach(string file in files.Keys)File.Delete(Path.Combine(path,file));
            if(version.IsSet)foreach(string sub in new[]{"addon","VehicleForge"}){
                string nested=Path.Combine(path,sub);
                if(Directory.Exists(nested))Directory.Delete(nested,false);
            }
            Directory.Delete(path,false);
        }
        string Temp(GaragePlan plan){return Path.Combine(Runner,"vi-txn-"+Token(plan.Token));}
        static string Folder(string dir,string kind,string id){return Path.Combine(dir,kind+"-"+GarageNames.Valid(id));}
        void CheckClosed() {GarageNames.Require(!GarageStream.Running(Runner),"请退出正在运行的游戏再管理车辆。");}
        void SyncMenus(GaragePlan plan,bool forward){
            if(!plan.DirectMenu)return;
            var change=plan.Cars.Single(c=>c.Id==GarageAddons.SetId);
            GarageNames.Require(GarageStream.IsDirect(Runner)&&DirectIndex!=null,
                "请恢复已保存的 VISE 目录后再同步车库。");
            DirectIndex(Runner,forward?change.Old:change.Next,forward?change.Next:change.Old);
        }
        void Recover() {
            var plan=GarageFile.Json.Deserialize<GaragePlan>(GarageFile.Read(journal,48*1024*1024));
            GarageNames.Require(!Vfs.Fixed && String.Equals(plan.Stream,Vfs.Root,StringComparison.OrdinalIgnoreCase)
                && !String.IsNullOrEmpty(plan.Stream),"上次安装的 VISE 路径已改变，请恢复当时的配置再打开车库。");
            bool committed=Book.Revision==plan.Token;
            string temp=Temp(plan);GarageFile.Safe(temp);
            GarageBadges.Recover(Runner,plan.Artwork,temp,committed);
            foreach(var change in plan.Cars) {
                string dst=Destination(change.Id);
                string old=Folder(temp,"old",change.Id),fresh=Folder(temp,"new",change.Id);
                GarageFile.Safe(dst);GarageFile.Safe(old);GarageFile.Safe(fresh);
                foreach(var version in new[]{change.Old,change.Next}.Where(v=>v!=null)) {
                    if(change.Id==GarageAddons.SetId)version.CheckSet();
                    else if(change.Id==GarageEngineSound.Group)GarageEngineSound.CheckTable(version);
                    else version.Validate(change.Id,false);
                }
                if(!committed) {
                    if(change.Next!=null && !Directory.Exists(fresh) && Directory.Exists(dst) &&
                        (change.Old==null || Directory.Exists(old))) {
                        GarageNames.Require(GarageStream.Matches(dst,change.Next),"外部修改阻止了自动恢复，已保留备份。");
                        Directory.Move(dst,fresh);
                    }
                    if(change.Old!=null && Directory.Exists(old)) {
                        GarageNames.Require(GarageStream.Matches(old,change.Old) && !Directory.Exists(dst),
                            "备份或安装目录在外部更改，无法自动恢复。");
                        Directory.Move(old,dst);
                    }
                }
                if(change.Old!=null && committed)RemoveVerified(old,change.Old);
                if(change.Next!=null)RemoveVerified(fresh,change.Next);
            }
            // The published registration determines the menu after recovery.
            // Repair either partially written copy before retiring the journal.
            SyncMenus(plan,committed);
            if(Directory.Exists(temp))Directory.Delete(temp,false);
            File.Delete(journal);
        }
        internal string UpgradeRegistration(){
            bool legacy=GarageAddons.Legacy(Book);
            bool repair=GarageAddons.NeedsEntryRepair(Book);
            GarageNames.Require(legacy||GarageAddons.NeedsRefresh(Book),"车辆注册文件已更新，请刷新车库。");
            var old=Book;
            var next=old.Copy();
            const string restored="已核对驾驶位与车门入口。乘员偏移已按车包设置写入，原工程和门轴保持不变。请重新生成车辆并试乘。";
            foreach(var car in GarageAddons.Active(next))car.Record(repair&&car.Current.Transport!=null?restored:legacy?"已补齐独立车型主定义、流式部件及车壳，等待游戏确认。":
                "已刷新新增车的部件绑定，车辆模型和工程保持不变。");
            Commit(next,true,true);
            return (repair?restored:legacy?"已修复新增载具注册。请从车库打开游戏，在 F4 中生成车辆。":
                "已刷新新增车的部件绑定，车辆模型和工程保持不变。")+Prune(old);
        }
        internal void Commit(GarageBook after,bool rebuildAddons,bool refreshRegistration=false) {
            string token=Guid.NewGuid().ToString("N");
            var plan=new GaragePlan{Token=token,Stream=Vfs.Root};
            foreach(string id in Book.Cars.Concat(after.Cars).Select(x=>x.Id).Distinct()){
                var old=Book.Live(id);var next=after.Live(id);
                if(old==null && next==null || old!=null && next!=null && old.Sha==next.Sha)continue;
                plan.Cars.Add(new GaragePlan.Change{Id=id,Old=old,Next=next});
            }
            after.Revision=token;
            after.Validate();
            byte[] engineTable=GarageEngineSound.Plan(Runner,app,Book,after,plan,Archive);
            bool switchSet=GarageAddons.Changed(Book,after)||(rebuildAddons&&
                (GarageAddons.Legacy(Book)||GarageAddons.NeedsEntryRepair(Book)||refreshRegistration&&GarageAddons.NeedsRefresh(Book)));
            if(switchSet) {
                CheckClosed();
                GarageNames.Require(Vfs.Ready,Vfs.Message);
                if(GarageAddons.Active(after).Any()) {
                    string reason=CheckAddons(after);GarageNames.Require(reason=="",reason);
                    after.Registration=GarageAddons.Expected(after);
                }else after.Registration=null;
                GarageAddons.Stamp(after);
                plan.Cars.Add(new GaragePlan.Change{Id=GarageAddons.SetId,Old=Book.Registration,Next=after.Registration});
            }
            GarageFile.Make(Home);
            if(plan.Cars.Count==0) {
                if(rebuildAddons)GarageAddons.Stage(this,after,token);
                GarageFile.Save(state,GarageFile.Json.Serialize(after));Book=after;return;
            }
            CheckClosed();
            GarageNames.Require(Vfs.Ready,Vfs.Message);
            GarageNames.Require(!Book.Cars.Any(c=>c.Enabled) || String.Equals(Book.Stream,Vfs.Root,StringComparison.OrdinalIgnoreCase),
                "检测到流式目录发生变化，请先恢复安装时的目录。");
            after.Stream=Vfs.Root;
            plan.Artwork=GarageBadges.Plan(this,app,Book,after,true);
            if(GarageStream.IsDirect(Runner)){
                GarageNames.Require(CheckDirect!=null,"请恢复已保存的 VISE 目录后再同步车库。");
                CheckDirect(Runner,switchSet,plan.Artwork);
                plan.DirectMenu=switchSet;
            }
            foreach(var change in plan.Cars) {
                if(change.Old!=null)GarageNames.Require(GarageStream.Matches(Destination(change.Id),change.Old),
                    "车辆文件已被外部修改，为避免丢失改动，未写入。");
                if(change.Next!=null) {
                    string conflict=Vfs.Conflict(change.Id,change.Next,change.Old);
                    GarageNames.Require(conflict=="",conflict);
                }
            }
            string selected=(rebuildAddons || switchSet)?GarageAddons.Stage(this,after,token):null;
            GarageFile.Make(Vfs.Root);
            string temp=Temp(plan);
            GarageFile.Make(temp);
            if(switchSet && after.Registration!=null) {
                string dest=Folder(temp,"new",GarageAddons.SetId);
                GarageFile.Make(dest);
                try {
                    GarageRegistration.Build(Runner,app,after,selected,dest);
                    var actual=GarageStream.Snapshot(dest,true);
                    foreach(var item in after.Registration.Files) {
                        string digest;
                        GarageNames.Require(actual.TryGetValue(item.Key,out digest) && (item.Value=="" || item.Value==digest),
                            "新增资源回读不完整，原安装保持不变。");
                    }
                    GarageNames.Require(actual.Count==after.Registration.Files.Count,"新增资源集合含意外文件。");
                    after.Registration.Files=actual;
                    after.Registration.CheckSet();
                    string reason=Vfs.Conflict(GarageAddons.SetId,after.Registration,Book.Registration);
                    GarageNames.Require(reason=="",reason);
                } catch {
                    // No live files were touched yet. Only remove expected, privately built paths.
                    var partial=GarageStream.Snapshot(dest,true);
                    if(partial.Keys.All(n=>after.Registration.Files.ContainsKey(n))) {
                        RemoveVerified(dest,new GarageVersion{IsSet=true,Files=partial});
                        Directory.Delete(temp,false);
                    }
                    Prune(after);
                    throw;
                }
            }
            string data=GarageFile.Json.Serialize(after);
            GarageFile.Save(journal,GarageFile.Json.Serialize(plan));
            try {
                GarageBadges.Prepare(this,after,plan.Artwork,temp);
                foreach(var change in plan.Cars) {
                    if(change.Next==null || change.Id==GarageAddons.SetId)continue;
                    if(change.Id==GarageEngineSound.Group){
                        string target=Folder(temp,"new",change.Id);
                        GarageFile.Make(target);
                        using(var file=new FileStream(Path.Combine(target,GarageEngineSound.Table),FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            file.Write(engineTable,0,engineTable.Length);file.Flush(true);
                        }
                        GarageNames.Require(GarageStream.Matches(target,change.Next),"待安装文件回读失败。");
                        continue;
                    }
                    string path=Archive(change.Next.Sha),dest=Folder(temp,"new",change.Id);
                    var p=GaragePackage.Open(path,change.Next.Sha);
                    GarageNames.Require(!p.Addon && p.Id==change.Id && p.EngineSound==change.Next.EngineSound,"安装包与车辆身份不符。");
                    GarageFile.Make(dest);
                    p.Extract(path,dest,false);
                    GarageNames.Require(GarageStream.Matches(dest,change.Next),"待安装文件回读失败。");
                }
                CheckClosed();
                var current=new GarageStream(Runner);
                GarageNames.Require(current.Ready && current.Root==Vfs.Root,"安装前检测到 VISE 配置变化，请重试。");
                foreach(var change in plan.Cars) {
                    string dst=Destination(change.Id);
                    GarageFile.Safe(dst);
                    if(change.Old!=null) {
                        string old=Folder(temp,"old",change.Id);
                        Directory.Move(dst,old);
                        GarageNames.Require(GarageStream.Matches(old,change.Old),"原文件备份与记录不符。");
                    }
                    if(change.Next!=null) {
                        string latest=current.Conflict(change.Id,change.Next,null);
                        GarageNames.Require(latest=="",latest);
                        Directory.Move(Folder(temp,"new",change.Id),dst);
                        GarageNames.Require(GarageStream.Matches(dst,change.Next),"安装后文件回读不一致。");
                    }
                }
                CheckClosed();
                GarageBadges.Apply(Runner,plan.Artwork,temp);
                SyncMenus(plan,true);
                GarageFile.Save(state,data);
                Book=after;
            } finally {Recover();}
        }
    }
}
