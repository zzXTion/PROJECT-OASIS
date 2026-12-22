using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.RegularExpressions;

namespace Workshop {
    // Only the installed Workshop supplies executable code. Archive entries are
    // two checked texture images and a bounded per-model resource directory.
    internal static class GarageBadges {
        internal const string Plugin="workshop-badges.asi";
        internal const string Digest="fa9093d721291fa73fc0a3a545fbac57920aaef91b0de99b286295b5e1015f7d";
        internal static Action<string,string,bool> CheckProfile=null;
        internal static Func<string,string,bool> Additional=(root,path)=>false;
        internal sealed class Change {public string Name,Old,Next;}
        static void Require(bool ok,string message){GarageNames.Require(ok,message);}
        static bool Hash(string h){return Regex.IsMatch(h??"",@"\A[0-9a-f]{64}\z");}
        static bool DataName(string n){return Regex.IsMatch(n??"",@"\A(?:[a-z0-9_]{1,48}\.vibadge|[0-9a-f]{16}\.dgtex)\z");}
        internal static void Validate(string id,Dictionary<string,string> data){
            Require(data.Count==3 && data.ContainsKey(id+".vibadge") && data.All(x=>DataName(x.Key)&&Hash(x.Value)) &&
                data.Keys.Count(k=>k.EndsWith(".dgtex",StringComparison.Ordinal))==2,"车标记录格式错误。");
        }
        static string Folder(string root){return Path.Combine(root,@"mods\textures\VI-Workshop");}
        static string Live(string root,string name){
            Require(name==Plugin || DataName(name),"车标路径无效。");
            string path=Path.Combine(name==Plugin?Path.Combine(root,"plugins"):Folder(root),name);
            GarageFile.Safe(path);
            return path;
        }
        static IEnumerable<GarageCar> Active(GarageBook b) {
            return b.Cars.Where(c=>c.Enabled&&c.Current.Art!=null);
        }
        static Dictionary<string,string> Expected(GarageBook book) {
            var result=new Dictionary<string,string>();
            foreach(var car in Active(book)) {
                Validate(car.Id,car.Current.Art);
                foreach(var pair in car.Current.Art){
                    Require(!result.ContainsKey(pair.Key),"不同车辆使用了同一车标编号，无法同时启用。");
                    result.Add(pair.Key,pair.Value);
                }
            }
            Require(result.Count<=96,"同时启用的带图案车辆超过加载器的 32 辆上限。");
            if(result.Count>0)result.Add(Plugin,Digest);
            return result;
        }
        static bool Same(string path,string hash){
            return File.Exists(path) && !Directory.Exists(path) && GarageFile.HashFile(path)==hash;
        }
        internal static List<Change> Plan(GarageStorage store,string home,GarageBook before,GarageBook after,bool install){
            var old=Expected(before);var next=Expected(after);
            var changes=new List<Change>();
            if(old.Count==0 && next.Count==0)return changes;
            string root=store.Runner,folder=Folder(root);
            GarageFile.Safe(folder);
            if(Directory.Exists(folder))foreach(var f in Directory.EnumerateFileSystemEntries(folder))
                Require((old.ContainsKey(Path.GetFileName(f)) && Path.GetFileName(f)!=Plugin && File.Exists(f))||Additional(root,f),
                    "车标目录含外部文件，已保留现有内容。");
            foreach(var name in old.Keys.Union(next.Keys)){
                string a,b,path=Live(root,name);
                old.TryGetValue(name,out a);next.TryGetValue(name,out b);
                if(name==Plugin&&a!=null)path=GarageStream.OriginalPath(path);
                Require(a==null?!File.Exists(path)&&!Directory.Exists(path):Same(path,a),
                    "车标资源已被更改、缺失或与现有文件重名，未覆盖 "+name+"。");
                if(a!=b)changes.Add(new Change{Name=name,Old=a,Next=b});
            }
            if(next.Count>0){
                if(File.Exists(Path.Combine(root,@"plugins\roma-deps.asi")))
                    Require(CheckProfile!=null,"无法核对 Roma 75 的贴图组件。");
                Require(CheckProfile!=null,"当前环境无法检查独立试车配置。");
                CheckProfile(home,root,install);
            }
            return changes;
        }
        internal static string Status(GarageStorage store,string home,GarageBook before,GarageBook after){
            try{Plan(store,home,before,after,false);return "";}catch(Exception e){return e.Message;}
        }
        static string Stage(string temp,string prefix,string name) {
            Require(name==Plugin || DataName(name),"车标恢复清单无效。");
            var path=Path.Combine(temp,prefix+"-art-"+name);
            GarageFile.Safe(path);return path;
        }
        static void Save(Stream input,string path,string digest){
            Require(input!=null,"工坊内置车标组件缺失。");
            using(var f=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                input.CopyTo(f);f.Flush(true);
            }
            Require(Same(path,digest),"车标文件落盘验证失败。");
        }
        internal static void Prepare(GarageStorage store,GarageBook after,List<Change> changes,string temp){
            if(changes.Count==0)return;
            var pending=changes.Where(c=>c.Next!=null).ToDictionary(c=>c.Name);
            if(pending.ContainsKey(Plugin)){
                using(var src=typeof(GarageBadges).Assembly.GetManifestResourceStream("VI.Badges.asi"))
                    Save(src,Stage(temp,"new",Plugin),Digest);
                pending.Remove(Plugin);
            }
            foreach(var car in Active(after)){
                if(!car.Current.Art.Keys.Any(pending.ContainsKey))continue;
                string path=store.Archive(car.Current.Sha);
                var pkg=GaragePackage.Open(path,car.Current.Sha);
                Require(pkg.Id==car.Id && pkg.Art!=null,"车辆包的车标编号已变化。");
                using(var zip=ZipFile.OpenRead(path)){
                    foreach(var file in pkg.ArtworkNames){
                        var name=pkg.ArtTarget(file);Change c;
                        if(!pending.TryGetValue(name,out c))continue;
                        using(var input=zip.GetEntry("badges/"+file).Open())Save(input,Stage(temp,"new",name),c.Next);
                        pending.Remove(name);
                    }
                }
            }
            Require(pending.Count==0,"未能准备全部车标文件。");
        }
        internal static void Apply(string root,List<Change> changes,string temp){
            if(changes.Count==0)return;
            GarageFile.Make(Folder(root));
            foreach(var c in changes.OrderBy(x=>x.Name==Plugin?1:0)){
                string path=Live(root,c.Name);
                if(c.Old!=null){
                    Require(Same(path,c.Old),"车标文件已改变，取消安装。");
                    File.Move(path,Stage(temp,"old",c.Name));
                }
                if(c.Next!=null){
                    File.Move(Stage(temp,"new",c.Name),path);
                    Require(Same(path,c.Next),"车标安装回读失败。");
                }
            }
        }
        internal static void Recover(string root,List<Change> changes,string temp,bool committed){
            if(changes==null)return;
            foreach(var c in changes){
                Require((c.Old==null||Hash(c.Old))&&(c.Next==null||Hash(c.Next))&&c.Old!=c.Next &&
                    (c.Name!=Plugin||(c.Old??c.Next)==Digest),"车标恢复记录无效。");
                var path=Live(root,c.Name);
                string old=Stage(temp,"old",c.Name),fresh=Stage(temp,"new",c.Name);
                if(!committed){
                    if(c.Next!=null && !File.Exists(fresh)&&File.Exists(path)&&(c.Old==null||File.Exists(old))){
                        Require(Same(path,c.Next),"外部修改阻止了车标回退，已保留备份。");
                        File.Move(path,fresh);
                    }
                    if(File.Exists(old)){
                        Require(Same(old,c.Old)&&!File.Exists(path),"车标备份已变化，无法安全恢复。");
                        File.Move(old,path);
                    }
                }
                if(committed&&File.Exists(old)){
                    Require(Same(old,c.Old),"外部已修改车标备份，已保留。");
                    File.Delete(old);
                }
                if(File.Exists(fresh)){
                    Require(Same(fresh,c.Next),"车标暂存副本不完整，已保留。");
                    File.Delete(fresh);
                }
            }
        }
    }
}
