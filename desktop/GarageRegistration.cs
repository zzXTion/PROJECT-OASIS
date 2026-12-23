using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;

namespace Workshop {
    // Data-only VISE streaming on an isolated 1.0.2.1 profile. Build the complete
    // set from the originals on each change; never patch a previous index in place.
    internal static partial class GarageRegistration {
        sealed class Template {
            internal readonly string Donor,Skeleton;
            internal Template(string donor,string skeleton){Donor=donor;Skeleton=skeleton;}
        }
        internal static bool SupportsDonor(string donor){
            return Definitions.Values.Any(t=>t.Donor==donor);
        }
        internal static IEnumerable<string> Donors {get{return Definitions.Values.Select(t=>t.Donor);}}
        internal const string Group="vi-workshop-addons";
        static void Require(bool ok,string why){GarageNames.Require(ok,why);}
        internal static string Alias(string id) {return "vm"+GarageNames.Meta(id).ToString("x8");}
        internal static string[] Bundles(string id){
            return new[]{GarageStartupNames.Resolve(id+"/vehicleinfostr"),GarageStartupNames.Resolve(id+"/hullinfo"),Alias(id)};
        }
        internal static string[] Startup(GarageCar[] cars){
            return cars.SelectMany(c=>Bundles(c.Id)).ToArray();
        }
        static GarageCar[] Active(GarageBook b) {
            return b.Cars.Where(c=>c.Enabled&&c.Route=="addon").OrderBy(c=>c.Id,StringComparer.Ordinal).ToArray();
        }
        // Standalone garage tests and tools do not have a profile selector.
        // Only the desktop host can resolve a confirmed direct installation.
        internal static Func<string,string,string> DirectGame=(home,runner)=>"";
        internal static string Game(string runner,string home) {
            GarageFile.Safe(runner);
            if(GarageStream.IsDirect(runner)){
                var direct=DirectGame(home,runner);
                Require(!String.IsNullOrEmpty(direct),
                    "新增车辆需要匹配的游戏目录和 VISE 文件覆盖设置，请重新检查直连配置。");
                return direct;
            }
            Require(String.Equals(Path.GetDirectoryName(runner),Path.Combine(home,"drives"),StringComparison.OrdinalIgnoreCase)
                && runner.EndsWith(".vi",StringComparison.OrdinalIgnoreCase) && File.Exists(Path.Combine(runner,"workshop-profile.json")),
                "新增车辆只在工坊独立试车配置中启用，请先在设置中创建。");
            var config=GarageFile.Json.Deserialize<Dictionary<string,object>>(GarageFile.Read(Path.Combine(runner,"launcher-config.json"),1048576));
            var launcher=GarageLauncher.Inspect(runner,config,true);
            Require(launcher.Issue=="",launcher.Issue);
            var paths=config["paths"] as Dictionary<string,object>;
            var game=GarageFile.Get(paths,"gameDir");
            Require(Path.IsPathRooted(game)&&game.Length>3,"找不到独立配置的游戏数据。");
            GarageFile.Safe(game);
            foreach(string key in new[]{"levels.rpf","packs.rpf"}) {
                string file=Path.Combine(game,key); GarageFile.Safe(file);
                Require(File.Exists(file)&&new FileInfo(file).Length==(key=="levels.rpf"?76155065056L:4798213264L),"新增车需要 1.0.2.1 的原车目录。");
            }
            return game;
        }
        internal static Action<string,string,GarageCar[]> CheckJoint=(runner,game,cars)=>{};
        internal static string Check(string runner,string home,GarageBook book) {
            try {
                var cars=Active(book);
                if(cars.Length==0)return "";
                string game=Game(runner,home);
                Require(cars.Length<=256,"新增车数量超出菜单容量。");
                Require(!cars.Any(c=>c.Current.Files.Keys.Any(n=>n.EndsWith("_handlinginfo.zmt",StringComparison.Ordinal))),
                    "此注册方式沿用参考车操控。请取消独立操控绑定并重新制作，或先暂存。");
                var keys=new HashSet<uint>{GarageNames.Meta("vehiclecontent")};
                foreach(string table in cars.Select(c=>GarageComponents.Catalog(c.Current.Donor)).Distinct()){
                    Require(keys.Add(GarageNames.Meta(Path.GetFileNameWithoutExtension(table))),"新增车型组件表编号冲突。");
                    Require(!book.Cars.Any(c=>c.Enabled&&c.Route=="replace"&&c.Current.Files.ContainsKey(table)),
                        "已启用的替换车正在使用同一组件表 "+table+"。请先停用该替换车或取消其自定义灯点。");
                }
                var aliases=new HashSet<string>();
                foreach(var car in cars)GarageNames.CheckTarget(car.Id,true);
                foreach(string alias in Startup(cars))
                    Require(aliases.Add(alias)&&keys.Add(GarageNames.Meta(alias)),"车辆定义重名，请更换新车代号。");
                CheckJoint(runner,game,cars);
                return "";
            } catch(Exception ex){return ex.Message;}
        }
        static void Write(string path, byte[] data){
            GarageFile.Safe(path);
            using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                file.Write(data,0,data.Length);file.Flush(true);
            }
            Require(GarageFile.HashFile(path)==GarageFile.Hash(data),"新增资源回读不一致。");
        }
        // Derive the donor from the bytes themselves, even for public packages
        // without a project. The primary identity is the sole editable field.
        internal static string Identify(byte[] raw,string id,string skeleton){
            GarageResource.Verify(id+"_vehicleinfostr.zmt",id,raw);
            int dir=checked((int)(BitConverter.ToUInt32(raw,16+56)-0x50000000))+16;
            int count=BitConverter.ToUInt16(raw,16+76),slot=-1;
            for(int i=0;i<count;i++){
                int p=dir+16*i;
                if(BitConverter.ToUInt32(raw,p)==0xf14244fd)
                    slot=checked((int)(BitConverter.ToUInt32(raw,p+8)-0x50000000))+24;
            }
            Require(slot>=16&&slot+8<=raw.Length,"未找到流式部件表的车型归属。");
            var normalized=(byte[])raw.Clone();
            Array.Clear(normalized,slot,8);
            Template template;
            Require(Definitions.TryGetValue(GarageFile.Hash(normalized),out template),
                "车辆定义超出已核对的单车型模板，或原厂关联已改变。请选用支持的新增参考车重新制作。");
            string tree=skeleton==null?null:GarageFile.Hash(Encoding.UTF8.GetBytes(skeleton));
            string[] allowed;
            Require(tree!=null && (tree==template.Skeleton||
                (MountRigs.TryGetValue(template.Donor,out allowed)&&allowed.Contains(tree))),
                "新增车辆的骨架与车型定义不属于同一参考车。");
            return template.Donor;
        }
        internal static void Build(string runner,string home,GarageBook book,string staging,string output) {
            string why=Check(runner,home,book);
            Require(why=="",why);
            var cars=Active(book);
            Require(cars.Length>0,"新增列表为空。");
            GaragePackage.LoadLamps(runner,home,cars);
            BuildFiles(Game(runner,home),cars,staging,output);
        }
        internal static void BuildFiles(string game,GarageCar[] cars,string staging,string output){
            string source=Path.Combine(staging,"common","sdk_addons"),flat=Path.Combine(output,"addon"),menu=Path.Combine(output,"VehicleForge");
            GarageFile.Safe(source);GarageFile.Safe(output);
            GarageFile.Make(flat);GarageFile.Make(menu);
            var occupied=new HashSet<uint>();
            // Loading a custom CAR hash does not create a seat in the game's
            // transport registry. Only reference verified native seat graphs.
            var layouts=GarageTransport.NativeLayouts(game,cars);
            Write(Path.Combine(output,"vehiclecontent.zmt"),GarageCatalog.Build(game,Startup(cars)));
            var rows=new List<string>();var names=new List<string>();
            foreach(var car in cars) {
                string id=car.Id,skeleton=null;
                var projectors=new GarageBeams.Reader();
                GarageNames.CheckTarget(id,true);
                foreach(string suffix in new[]{".zft","_mid.zft","_hi.zft","_vehicleinfostr.zmt"}){
                    string name=id+suffix, file=Path.Combine(source,name);
                    GarageFile.Safe(file);
                    Require(new FileInfo(file).Length<=192*1024*1024,"启动资源超出大小限制。");
                    var data=File.ReadAllBytes(file);
                    Require(GarageFile.Hash(data)==car.Current.Files[name],"启动资源与车型不匹配。");
                    if(suffix.EndsWith(".zmt",StringComparison.Ordinal)) {
                        Require(Identify(data,id,skeleton)==(car.Current.Donor??"phoenix"),"新增车型与车库记录的参考车不一致。");
                        string[] bundles=Bundles(id);
                        var definitions=GarageMainDefinition.Build(game,car.Current.Donor??"phoenix",id,data,occupied,
                            car.Current.SourceExhaust,car.Current.EngineSound,layouts[car.Current.Donor??"phoenix"]);
                        projectors.Apply(car.Current.Donor??"phoenix",definitions[2]);
                        for(int j=0;j<definitions.Length;j++){
                            string resource=bundles[j]+".zmt";
                            Write(Path.Combine(flat,resource),definitions[j]);
                            rows.Add(GarageNames.ResourceRow(resource));
                        }
                        continue;
                    } else {
                        var tree=GarageResource.Verify(name,id,data);
                        if(GarageSeatBinding.HasOffset(car.Current.Transport)){
                            string tier=suffix==".zft"?"base":suffix=="_hi.zft"?"hi":"mid";
                            GarageSeatBinding.Apply(data,tier,car.Current.Transport);
                            Require(GarageResource.Verify(name,id,data)==tree,GarageTransport.Error);
                        }
                        projectors.Observe(data);
                        Require(skeleton==null || tree==skeleton,"启动资源的三档骨架不一致。");
                        skeleton=tree;
                    }
                    Write(Path.Combine(flat,name),data);
                    rows.Add(GarageNames.ResourceRow(name));
                }
                names.Add(id+"\t"+GarageNames.Model(id).ToString("x16")+"\t"+GarageFile.Text(car.Current.DisplayName,400));
            }
            foreach(var group in cars.GroupBy(c=>GarageComponents.Catalog(c.Current.Donor))){
                Write(Path.Combine(output,group.Key),GarageComponents.Build(game,group.Key,
                    group.Select(c=>c.Id).ToArray(),group.Select(c=>c.Current.Donor??"phoenix").ToArray(),null,
                    group.Select(c=>c.Current.CheckedLights()).ToArray()));
            }
            string index=String.Join("\n",names)+"\n";
            Require(GarageFile.Read(Path.Combine(staging,"addons.tsv"),192*1024)==index,"合并菜单与已启用车辆不一致。");
            GarageFile.Save(Path.Combine(menu,"addons.tsv"),index);
            GarageFile.Save(Path.Combine(menu,"resources.tsv"),String.Join("\n",rows)+"\n");
        }
    }
}
