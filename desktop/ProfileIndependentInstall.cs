using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            // Keep existing meshes on disk. Only the newly built car crosses
            // the desktop bridge, even when many cars share its class table.
            sealed class Writer {
                internal string Dir;
                internal bool Filtered;
                internal readonly List<Entry> Files=new List<Entry>();
                readonly HashSet<string> used=new HashSet<string>(Same);
                internal void Put(string name,byte[] bytes,byte[] original=null){
                    Require(used.Add(name),Rebuild);
                    Require(bytes!=null||name==ParkedProvider,Changed);
                    var f=new Entry{Path=name,Filtered=Filtered,After=bytes==null?null:GarageFile.Hash(bytes),Before=original==null?null:GarageFile.Hash(original)};
                    if(bytes!=null)Save(Source(Dir,f,true),bytes);
                    if(original!=null)Save(Source(Dir,f,false),original);
                    Files.Add(f);
                }
                internal void Keep(string old,Entry f){
                    Require(f.Before==null&&used.Add(f.Path),Changed);
                    Copy(Source(old,f,true),Source(Dir,f,true),f.After);
                    Files.Add(f);
                }
                static void Save(string path,byte[] bytes){
                    GarageFile.Make(Path.GetDirectoryName(path));GarageFile.Safe(path);
                    using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        stream.Write(bytes,0,bytes.Length);stream.Flush(true);
                    }
                }
                internal string Finish(Car[] cars,Entry[] selected){
                    GarageFile.Make(Dir);
                    var g=new Group{Format=selected!=null||cars.Length==0?3:2,Cars=cars,
                        Files=selected??Files.ToArray(),Library=selected==null?null:Files.ToArray()};
                    var desc=Place(Dir,"group.json");
                    GarageFile.Save(desc,GarageFile.Json.Serialize(g));
                    string digest=Hash(desc);
                    GarageFile.Save(Place(Dir,"receipt"),digest);
                    Sources(Dir,Read(Dir,digest));
                    return digest;
                }
            }
            // Reuse the verified per-car assets for a new selection. Only
            // the small shared tables and menus have two representations.
            static IEnumerable<Entry> AssetsFor(string dir,Dictionary<string,Entry> files,Car c){
                foreach(var name in Private(c))yield return files[name];
                Entry art;
                if(!files.TryGetValue(Textures+c.Id+".vibadge",out art))yield break;
                yield return art;
                var data=Small(Source(dir,art,true),4096);
                Require(GarageFile.Hash(data)==art.After&&data.Length>=96&&
                    BitConverter.ToUInt64(data,16)==GarageNames.Model("vehicles_"+c.Id+"_private"),Changed);
                int n=BitConverter.ToInt32(data,80),found=0;
                Require(n>=2&&n<=256&&88+8*n<=data.Length,Changed);
                for(int i=0;i<n;i++){
                    Entry tex;
                    string key=BitConverter.ToUInt64(data,88+i*8).ToString("x16");
                    if(!files.TryGetValue(Textures+key+".dgtex",out tex))continue;
                    yield return tex;found++;
                }
                Require(found==2,Changed);
            }
            static Car[] CarsFor(InstallPlan p){
                if(p.Action!=null){
                    return p.Previous.Where(c=>p.Action!="delete"||c.Id!=p.Id).Select(c=>c.Id!=p.Id?c:
                        new Car{Id=c.Id,DisplayName=c.DisplayName,Key=c.Key,Disabled=p.Action=="disable"}).ToArray();
                }
                var current=new Car{Id=p.Id,DisplayName=p.DisplayName,Key=GarageNames.Model(p.Id).ToString("x16")};
                if(!p.Updated)return p.Previous.Concat(new[]{current}).ToArray();
                return p.Previous.Select(c=>c.Id==p.Id?current:c).ToArray();
            }
            static Dictionary<string,byte[]> ReadUpload(InstallPlan p,string archive,string sha){
                var all=CarsFor(p);
                return IndependentUpload.ReadRoster(archive,sha,p.Action==null?p.Id:null,
                    all.Select(c=>c.Id).ToArray(),all.Where(c=>!c.Disabled).Select(c=>c.Id).ToArray(),
                    p.Previous.Select(c=>c.Id).ToArray());
            }
            static void TablesFor(InstallPlan p,Dictionary<string,byte[]> input,Writer writer,Car[] cars){
                if(cars.Length==0)return;
                string prefix=writer.Filtered?"active/":"";
                byte[] baseContent;
                p.Tables.TryGetValue("content",out baseContent);
                var expected=GarageCatalog.Append(p.Game,baseContent,cars.SelectMany(Startup));
                Require(input[prefix+"vehiclecontent.zmt"].SequenceEqual(expected),Stale);
                var menu=Utf8.GetBytes(p.MenuText+String.Concat(cars.Select(c=>c.Id+"\t"+c.Key+"\t"+c.DisplayName+"\n")));
                Require(menu.Length<=192*1024,Rebuild);
                foreach(var pair in input.OrderBy(x=>x.Key,StringComparer.Ordinal)){
                    if(pair.Key.StartsWith("active/",StringComparison.Ordinal)!=writer.Filtered)continue;
                    string name=pair.Key.Substring(prefix.Length);
                    if(name.StartsWith("addon/",StringComparison.Ordinal)||name.StartsWith("badges/",StringComparison.Ordinal))continue;
                    if(name=="vehiclehandling.zmt"){
                        writer.Put(Stream+name,pair.Value);writer.Put(p.HandlingTarget,pair.Value);
                    }else{
                        Require(name=="vehiclecontent.zmt"||IsClass(name),Changed);
                        string target;
                        if(p.Paths.TryGetValue(name,out target))
                            writer.Put(target,pair.Value,p.Tables[name=="vehiclecontent.zmt"?"content":"base/"+name]);
                        else writer.Put(Stream+name,pair.Value);
                    }
                }
                foreach(string name in new[]{Menu,Session})writer.Put(name,menu,Utf8.GetBytes(p.MenuText));
            }
            static string Stage(InstallPlan p,Dictionary<string,byte[]> input,string dir){
                var cars=CarsFor(p);
                var audio=PrepareAudio(p,input,cars);
                var writer=new Writer{Dir=dir};
                if(p.Old!=null){
                    var old=Store(p.Root);
                    var files=p.Old.All.ToDictionary(f=>f.Path);
                    foreach(var c in cars.Where(c=>c.Id!=p.Id||p.Action!=null))
                        foreach(var f in AssetsFor(old,files,c))writer.Keep(old,f);
                }
                foreach(var pair in input.OrderBy(x=>x.Key,StringComparer.Ordinal)){
                    string name=pair.Key;
                    if(name.StartsWith("addon/",StringComparison.Ordinal))writer.Put(Stream+name,pair.Value);
                    if(name.StartsWith("badges/",StringComparison.Ordinal))writer.Put(Textures+name.Substring(7),pair.Value);
                }
                if(writer.Files.Any(f=>f.Path.StartsWith(Textures,StringComparison.Ordinal)))PrepareProvider(p,writer);
                if(audio!=null)writer.Put(audio.Path,audio.All,audio.Original);
                TablesFor(p,input,writer,cars);
                var selected=cars.Where(c=>!c.Disabled).ToArray();
                if(selected.Length==cars.Length)return writer.Finish(cars,null);
                var subset=new Writer{Dir=dir,Filtered=true};
                var lookup=writer.Files.ToDictionary(f=>f.Path);
                foreach(var c in selected)subset.Files.AddRange(AssetsFor(dir,lookup,c));
                if(subset.Files.Any(f=>f.Path.StartsWith(Textures,StringComparison.Ordinal)))
                    subset.Files.AddRange(writer.Files.Where(f=>f.Path==ParkedProvider||f.Path==CombinedProvider||f.Path==SingleProvider));
                if(audio!=null&&audio.Active!=null)subset.Put(audio.Path,audio.Active,audio.Original);
                TablesFor(p,input,subset,selected);
                return writer.Finish(cars,subset.Files.ToArray());
            }
            internal static object Install(string home,InstallPlan plan,string archive,string sha){
                var data=ReadUpload(plan,archive,sha);
                var p=Recheck(home,plan);
                var root=p.Root;
                if(p.Old!=null){
                    Sources(Store(root),p.Old);
                    if(p.Active)CheckInventory(root,p.Old,true);
                }
                string nonce=Guid.NewGuid().ToString("N"),dir=NextDir(root,nonce);
                Require(!Directory.Exists(dir)&&!File.Exists(dir),Changed);
                var digest=Stage(p,data,dir);
                try{return Commit(home,p,nonce,digest);}
                finally{if(Directory.Exists(dir))Retire(root,dir,digest);}
            }
            static object Commit(string home,InstallPlan p,string nonce,string digest){
                var root=p.Root;
                var next=Read(NextDir(root,nonce),digest);
                Recheck(home,p);
                if(next.Files.Any(f=>f.Path.StartsWith(Textures,StringComparison.Ordinal))){
                    CheckBadgeTarget(home,root,true);
                    GarageFile.Make(Place(root,Textures));
                }
                // A brand-new saved profile may not have run SessionMenu yet.
                foreach(var name in new[]{Menu,Session}){
                    var path=Place(root,name);
                    if(!File.Exists(path)){
                        GarageFile.Make(Path.GetDirectoryName(path));
                        using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            var baseRows=Utf8.GetBytes(p.MenuText);
                            output.Write(baseRows,0,baseRows.Length);output.Flush(true);
                        }
                    }
                }
                CheckRoot(home,root);
                Switch(p,nonce,digest);
                if(p.Action!=null)return new{id=p.Id,action=p.Action,count=next.Cars.Length,activeCount=next.Selected.Length};
                return new{id=p.Id,displayName=p.DisplayName,count=next.Cars.Length,updated=p.Updated,enabled=true};
            }
        }
    }
}
