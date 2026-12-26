using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            const string Legacy="mods/stream/vi-workshop-addons/",BaseStream="mods/stream/";
            const string Stale="车库已变化，请重新加入。";
            static readonly string[] Kinds={"compact","sedan","suv","coupe","muscle","sport-classic","sport","super"};
            static bool IsClass(string name){
                return Kinds.Any(k=>name=="vehicles_cars_"+k+".zmt");
            }
            static bool Shared(string name){
                string leaf=Path.GetFileName(name);
                return (leaf=="vehiclecontent.zmt"||IsClass(leaf))&&(name==BaseStream+leaf||name==Legacy+leaf);
            }
            static object Names(string id){
                var b=GarageRegistration.Bundles(id);
                return new{vehicleinfostr=b[0],hullinfo=b[1],handlinginfo=GarageStartupNames.Resolve(id+"/handlinginfo"),vehicleinfo=b[2]};
            }
            static string[] Startup(Car c){
                var b=GarageRegistration.Bundles(c.Id);
                return new[]{b[0],b[1],GarageStartupNames.Resolve(c.Id+"/handlinginfo"),b[2]};
            }
            static string[] Private(Car c){
                return new[]{"","_mid","_hi"}.Select(s=>Stream+"addon/"+c.Id+s+".zft")
                    .Concat(Startup(c).Concat(new[]{"vg"+GarageNames.Meta(c.Id).ToString("x8")}).Select(s=>Stream+"addon/"+s+".zmt")).ToArray();
            }
            static byte[] Small(string path,int limit){
                GarageFile.Safe(path);
                Require(new FileInfo(path).Length<=limit,Changed);
                return File.ReadAllBytes(path);
            }
            internal sealed class InstallPlan {
                internal string Token=Guid.NewGuid().ToString("N"),Root,Game,Receipt,Id,DisplayName,MenuText;
                internal string HandlingTarget=Handling;
                internal bool Direct;
                internal bool Active,Updated;
                internal string Action;
                internal Group Old;
                internal Dictionary<string,byte[]> Tables=new Dictionary<string,byte[]>();
                internal Dictionary<string,string> Paths=new Dictionary<string,string>();
                internal Car[] Previous {get{
                    if(Old==null)return new Car[0];
                    if(Active)return Old.Cars;
                    // A legacy global pause becomes individual pauses on the
                    // first card edit. Never turn its siblings back on.
                    return Old.Cars.Select(c=>new Car{Id=c.Id,Key=c.Key,DisplayName=c.DisplayName,Disabled=true}).ToArray();
                }}
                internal void Manage(string action,string receipt,string scope,bool enabled){
                    Require(Action==null&&Updated&&Active==enabled&&Receipt==receipt&&PreviewScope(Root)==scope,Stale);
                    var item=Previous.Single(c=>c.Id==Id);
                    Require(action=="delete"||action==(item.Disabled?"enable":"disable"),Stale);
                    Action=action;
                    DisplayName=item.DisplayName;
                }
                internal object Describe(){
                    return new {token=Token,displayName=DisplayName,aliases=Names(Id),
                        previous=Previous.Select(c=>new{id=c.Id,displayName=c.DisplayName,aliases=Names(c.Id),disabled=c.Disabled}).ToArray(),
                        tables=Tables.ToDictionary(k=>k.Key,v=>new{size=v.Value.Length,sha256=GarageFile.Hash(v.Value)})};
                }
                internal bool SameInputs(InstallPlan p){
                    return Id==p.Id&&Action==p.Action&&Root==p.Root&&Game==p.Game&&Receipt==p.Receipt&&Active==p.Active&&MenuText==p.MenuText&&
                        Direct==p.Direct&&HandlingTarget==p.HandlingTarget&&
                        Tables.Count==p.Tables.Count&&Tables.All(k=>p.Tables.ContainsKey(k.Key)&&p.Tables[k.Key].SequenceEqual(k.Value))&&
                        Paths.Count==p.Paths.Count&&Paths.All(k=>p.Paths.ContainsKey(k.Key)&&p.Paths[k.Key]==k.Value);
                }
                internal byte[] Basis(string relative,int limit){
                    var path=Place(Root,relative);
                    var f=Active?Old.Files.FirstOrDefault(x=>x.Path==relative):null;
                    if(f!=null){
                        Require(Hash(path)==f.After,Changed);
                        if(f.Before==null)return null;
                        path=Source(Store(Root),f,false);Require(Hash(path)==f.Before,Changed);
                    }
                    return File.Exists(path)?Small(path,limit):null;
                }
                internal void BaseTable(string name,string key){
                    foreach(var prefix in new[]{Legacy,BaseStream}){
                        string path=prefix+name;
                        var bytes=Basis(path,4*1024*1024);
                        if(bytes==null)continue;
                        if(Direct)Require(prefix==Legacy&&Joint.DirectBase(Root,name,bytes),
                            "已有其他模组使用同一份车辆登记表，未覆盖。");
                        Require(!Tables.ContainsKey(key),Rebuild);
                        Tables.Add(key,bytes);Paths.Add(name,path);
                    }
                }
            }
            static InstallPlan Gather(string root,string game,string id,string displayName,string menu){
                Originals.RequireStandalone(root);
                GarageNames.CheckTarget(id,true);
                var old=Load(root);
                var p=new InstallPlan{Root=root,Game=game,Id=id,MenuText=menu,Old=old,Active=old!=null&&Enabled(root),Direct=GarageStream.IsDirect(root),
                    Receipt=old==null?null:Token(Store(root))};
                if(p.Direct){
                    var vfs=new GarageStream(root);
                    Require(vfs.Ready,vfs.Message);
                    p.HandlingTarget=HandlingPath(root,vfs);
                    if(old!=null&&p.Active&&old.Files.Length>0)CheckLayout(root,old);
                    Require(p.Basis(p.HandlingTarget,16*1024*1024)==null,"已有其他模组使用同一份车辆登记表，未覆盖。");
                }
                var found=p.Previous.FirstOrDefault(c=>c.Id==id);
                p.Updated=found!=null;
                Require(p.Updated||p.Previous.Length<32,"独立车辆组已达到 32 辆上限。");
                p.DisplayName=GarageFile.Text(String.IsNullOrWhiteSpace(displayName)?(found==null?id:found.DisplayName):displayName,160);
                var roster=new HashSet<string>(p.Previous.Select(c=>c.Id),Same);roster.Add(id);
                foreach(var line in menu.Split(new[]{'\n'},StringSplitOptions.RemoveEmptyEntries))
                    Require(roster.Add(line.Split('\t')[0]),"车辆 ID 与原车库冲突，请更换独立车型 ID。");
                foreach(var path in new[]{Menu,Session}){
                    var data=p.Basis(path,192*1024);
                    Require(data==null||data.SequenceEqual(Utf8.GetBytes(menu)),Rebuild);
                }
                if(old!=null)foreach(var f in old.All){
                    string leaf=Path.GetFileName(f.Path);
                    string key=f.Path==Handling||f.Path==FlatHandling?"handling":IsClass(leaf)?"class/"+leaf:null;
                    if(key==null)continue;
                    byte[] bytes=Small(Source(Store(root),f,true),16*1024*1024);
                    Require(GarageFile.Hash(bytes)==f.After,Changed);
                    p.Tables.Add(key,bytes);
                    if(IsClass(leaf)&&f.Before!=null){
                        var prior=Small(Source(Store(root),f,false),4*1024*1024);
                        Require(GarageFile.Hash(prior)==f.Before,Changed);
                        p.Tables.Add("prior/"+leaf,prior);
                    }
                }
                p.BaseTable("vehiclecontent.zmt","content");
                foreach(var k in Kinds){
                    var name="vehicles_cars_"+k+".zmt";
                    p.BaseTable(name,"base/"+name);
                }
                return p;
            }
            static InstallPlan Recheck(string home,InstallPlan plan){
                var p=Plan(home,plan.Id,plan.DisplayName);
                if(plan.Action!=null)p.Manage(plan.Action,plan.Receipt,PreviewScope(plan.Root),plan.Active);
                Require(plan.SameInputs(p),Stale);
                return p;
            }
            internal static InstallPlan Plan(string home,string id,string displayName){
                string root=Runner(home);
                Require(!String.IsNullOrEmpty(root),"请先在设置中保存正式车库配置。");
                CheckRoot(home,root);
                RecoverSwitch(root);
                var old=Load(root);
                if(old!=null)Recover(root,old);
                var d=Confirmed(home);
                Require(d!=null&&Same.Equals(root,d.pair.runner)&&d.ready&&d.hasGame&&(d.directVise||d.hasLauncher),Rebuild);
                var vfs=new GarageStream(root);
                Require(vfs.Ready&&Same.Equals(vfs.Root,Place(root,"mods/stream")),Rebuild);
                string basis=MenuContents(home,root);
                if(!d.directVise&&old!=null&&Enabled(root))EnsureSessionMenus(root,basis);
                return Gather(root,d.pair.game,id,displayName,basis);
            }
        }
    }
}
