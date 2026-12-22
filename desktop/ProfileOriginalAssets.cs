using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        // Import only the user's pinned 75 install. The sole script update is an
        // assembly resource, never code supplied by the browser or a vehicle package.
        internal static Func<string,string> OriginalPath=p=>p;
        static Action<Report,string> CheckJointOriginal=(d,folder)=>{};
        internal static Func<string,string,bool> ManagedTable=(root,file)=>false;
        internal static Func<string,string,bool> CombinedPlugin=(root,file)=>false;
        static partial class Originals {
            static readonly Dictionary<string,string> Hashes=new Dictionary<string,string>(Same) {
                {@"DivoStream\addon\n15rhuphv98c.zmt","A80193EB9D0CB199E5815E94CD421A8A7F3C5F657287050543CC6F83C74CA9C5"},
                {@"DivoStream\addon\n15rli87mx2b.zmt","384FA00766568ECE4A831B7E46A830E0461CE7897B3E93105BBF17C4D890A4B0"},
                {@"DivoStream\addon\n15roma.zmt","F5A6BFE923906F3D6748E4AE3FB4272104EC00C5B8CF6F3C7F98B74A3878C804"},
                {@"DivoStream\addon\n15rsrztgtaa.zmt","8FCC6D7ADC90BFBF338B90DC06125E8FFE7E9352D3389671D01728717964F176"},
                {@"DivoStream\addon\roma.zft","B923F646B21451F8760C04D73B0D61ED6C0B372145BF7FC1BF1F65F51C07582C"},
                {@"DivoStream\addon\roma_hi.zft","749B693743B9AE6239A4A52818B16F893E9FABCB33F7A154A8D4A75D482E6613"},
                {@"DivoStream\addon\roma_mid.zft","A93680287FB0DFF32E046012BF73B70A09ECFC76CB91957A416FB561206907AC"},
                {@"DivoStream\thrax.zft","549A5B89790FE72C200D893099F50CEF45E0F531EED0C59D8299AF7080A63924"},
                {@"DivoStream\thrax_hi.zft","269FCE74E146817A20EA0B0982C1683C47587D855190F11340B84AA86E850DE7"},
                {@"DivoStream\thrax_mid.zft","6C66DAB7D3C159219B8D1A1C7FB3BE19CDF430F92ADFB0DEEA70796A849CD62F"},
                {@"DivoStream\vehiclecontent.zmt","FE8E347002E7EAC3C28D5E797C5A02897220CC94461B196121A83CAA85911B5E"},
                {@"DivoStream\vehicles_cars_sport.zmt","57716F273715B7A745FD27A6203E7D0C8E0FF5E0893085EB2E71808068002867"},
                {@"mods\scripts\RomaDetail\main.lua","C3EFD9A548BFC9A95BF993EFD4B9EFE2733045B13E49C2643A72370C355A2070"},
                {@"mods\scripts\RomaDetail\manifest.ini","293D5E2EA0D874FBE9E7F9321A27DB6A92F77C6EF9F6936B8F8A4D56864BE7DD"},
                {Finish,"72A0E22C63B4584CA7A8094C08FD535A52E7D8681D8E7A91DCC845CA5E197D30"},
                {@"mods\scripts\RomaFinish\manifest.ini","F8349DA544F5C3EC86B189529D5FA9573F7852423396B9DA8C603ACB611B7FD8"},
                {@"mods\scripts\RomaSignals\main.lua","6B2AB7321E7E83B4861D5DBC085FD3A3836146438A1AA7C5F5461FAD93E444B0"},
                {@"mods\scripts\RomaSignals\manifest.ini","C748A99C793A5DBC6A07B562CADA032FA4CD62AB241A73EA2839517CF9028CD0"},
                {@"mods\textures\790-roma-color.dgtex","5C53EE3EDE54E9D1E4A9555F4A237025BEA68E70232A128B6ADBB96F5EE1D0C6"},
                {@"mods\textures\791-roma-normal.dgtex","A7BD720B4444015EFAD958361C101D47069CA3625D64ECCC5E655F46860E8F80"},
                {@"plugins\roma-deps.asi","393CA026E4A81585F6C0B09FDC1B29B32A09CEFCC468C01406104FDFA89BE8A1"},
                {@"plugins\vise-textures.asi","AD3E7FB2C02D42BAD7E6E276DE21D1FD478D0C2A768B12511003EB8FCFFF02BA"},
                {@"plugins\vise-vfs.asi","F2D7E5485376B89066727081E691B1AAD7849F755DA88A6BC7C6F0902AF715EB"},
                {@"vise_core.dll","04D12E4D1D73B2AC91419835F56573BC11949B76BFFAB71738745C8AB8AACC3C"},
                {@"xinput1_4.dll","5D413B7A489C162140555534951ED3C1959BF840BB6C35DE3AE3737ADD4AB6FC"}
            };
            static readonly string[] Engine={@"plugins\vise-vfs.asi",@"plugins\vise-textures.asi","vise_core.dll","xinput1_4.dll"};
            const string Dep=@"plugins\roma-deps.asi";
            const string Content=@"DivoStream\vehiclecontent.zmt";
            const string Stream=@"mods\stream";
            static readonly string[] Keys={"divo","roma"};
            static string[] Assets(string key) {
                Require(Keys.Contains(key),"未知的原配置车型。");
                return Hashes.Keys.Where(s=>!Engine.Contains(s) &&
                  s.StartsWith(@"DivoStream\thrax",StringComparison.Ordinal)==(key=="divo"))
                  .OrderBy(s=>s==Content?2:s==Dep?1:0).ToArray();
            }
            static string Relative(string asset) {
                return asset.StartsWith(@"DivoStream\",StringComparison.Ordinal)?Stream+asset.Substring(10):asset;
            }
            static string TargetFile(Report d,string asset) {return OriginalPath(Join(d.pair.runner,Relative(asset)));}
            static readonly Dictionary<string,string> Recent=new Dictionary<string,string>(Same);
            static void CheckFile(string path,string asset,bool fresh=false) {
                if(Same.Equals(asset,Finish)){FinishVersion(path);return;}
                var file=new FileInfo(path);
                Require(IsFile(path) && file.Length>0 && file.Length<=32*1024*1024,"车辆资源缺失或路径异常："+asset);
                string stamp=Hashes[asset]+"|"+file.Length+"|"+file.CreationTimeUtc.Ticks+"|"+file.LastWriteTimeUtc.Ticks;
                string seen;
                if(!fresh && Recent.TryGetValue(path,out seen) && seen==stamp)return;
                Require(Vice.Digest(Vice.Read(path,32*1024*1024,true))==Hashes[asset],"文件与 75 号清单不一致："+asset);
                if(Recent.Count>256)Recent.Clear();
                Recent[path]=stamp;
            }
            internal static bool KnownDependency(string root,string file) {
                if(!Same.Equals(file,Join(root,Dep)))return false;
                CheckFile(file,Dep,true);
                return true;
            }
            static partial void CheckSoundScript(string folder,ref bool known);
            internal static bool KnownScripts(string root) {
                string dir=Join(root,@"mods\scripts");
                if(!Directory.Exists(dir))return !File.Exists(dir);
                if(Local(dir)=="")return false;
                foreach(var folder in Directory.EnumerateFileSystemEntries(dir)) {
                    if(!Directory.Exists(folder)||Local(folder)=="")return false;
                    bool sound=false;
                    CheckSoundScript(folder,ref sound);
                    if(sound)continue;
                    string rel=folder.Substring(root.Length+1);
                    if(!Hashes.ContainsKey(Join(rel,"main.lua")))return false;
                    foreach(var file in Directory.EnumerateFileSystemEntries(folder)){
                        string asset=file.Substring(root.Length+1);
                        if(!Hashes.ContainsKey(asset))return false;
                        CheckFile(file,asset,true);
                    }
                }
                return true;
            }
            // The same ID can appear as a readable name or as a numeric resource name.
            static readonly string[] DivoAliases={"98616824b640027a.zft","d57d3daa22ca804b.zft","db9f66b029a10184.zft"};
            static readonly string[] RomaAliases={"b9d9c1064519ac32.zft","69b8982ee1e072bf.zft","de20cb08796cd28d.zft",
                "4f68606d.zmt","2a6b031e.zmt","9f20cda5.zmt","7765cf2f.zmt","86623016.zmt","9c10ee4b.zmt"};
            static void CheckConflicts(Report d,string key) {
                var assets=Assets(key);
                var reserved=new HashSet<string>(assets.Select(Path.GetFileName),Same);
                reserved.UnionWith(key=="divo"?DivoAliases:RomaAliases);
                string root=d.pair.runner;
                var paths=new HashSet<string>(assets.Select(a=>TargetFile(d,a)),Same);
                var stack=new Stack<string>();
                stack.Push(Join(root,Stream));
                if(key=="roma")stack.Push(Join(root,@"mods\textures"));
                int count=0;
                while(stack.Count>0) {
                    var folder=stack.Pop();
                    if(!Directory.Exists(folder))continue;
                    Require(Local(folder)!="","不能核对链接目录。");
                    foreach(var entry in Directory.EnumerateFileSystemEntries(folder)) {
                        Require(++count<=100000 && (File.GetAttributes(entry)&FileAttributes.ReparsePoint)==0,"流式目录过大或包含链接。");
                        if(Directory.Exists(entry)){stack.Push(entry);continue;}
                        string name=Path.GetFileName(entry);
                        if(name.StartsWith("0x",StringComparison.OrdinalIgnoreCase))name=name.Substring(2);
                        if(key=="roma"&&reserved.Contains(name)&&ManagedTable(root,entry))continue;
                        Require(!reserved.Contains(name)||paths.Contains(entry),"已有车辆占用了 "+name+"，请先停用冲突车辆。");
                    }
                }
            }
        }
    }
}
