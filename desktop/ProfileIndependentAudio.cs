using System;
using System.Linq;
using System.Collections.Generic;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            const string AudioTable="audio/config/game_common.dat581.rel";
            static string AudioTarget(string handling){
                return (handling==FlatHandling?"mods/":"mods/rpf/")+AudioTable;
            }
            static bool AudioPath(string path){return path=="mods/"+AudioTable||path=="mods/rpf/"+AudioTable;}
            sealed class AudioSets {
                internal string Path;
                internal byte[] Original,All,Active;
            }
            // Read from the native CAR definition already validated by the
            // independent installer. The browser cannot upload a REL table.
            static KeyValuePair<string,uint>[] AudioChoices(InstallPlan p,Dictionary<string,byte[]> input,Car[] cars){
                var choices=new List<KeyValuePair<string,uint>>();
                foreach(var car in cars){
                    string file="addon/"+GarageRegistration.Bundles(car.Id)[2]+".zmt";
                    byte[] bytes;
                    if(input!=null && p.Action==null && car.Id==p.Id)bytes=input[file];
                    else{
                        var f=p.Old.All.Single(x=>x.Path==Stream+file);
                        bytes=Small(Source(Store(p.Root),f,true),1024*1024);
                        Require(GarageFile.Hash(bytes)==f.After,Changed);
                    }
                    uint audio=IndependentUpload.AudioChoice(bytes,car.Id);
                    if(audio!=0)choices.Add(new KeyValuePair<string,uint>(car.Id,audio));
                }
                return choices.ToArray();
            }
            static AudioSets PrepareAudio(InstallPlan p,Dictionary<string,byte[]> input,Car[] cars){
                var choices=AudioChoices(p,input,cars);
                if(choices.Length==0)return null;
                var selected=new HashSet<string>(cars.Where(c=>!c.Disabled).Select(c=>c.Id));
                var active=choices.Where(x=>selected.Contains(x.Key)).ToArray();
                var target=AudioTarget(p.HandlingTarget);
                var conflict=LocalText(
                    "已有其他模组使用车辆音频表，未覆盖。请检查当前 VISE 目录中的文件。",
                    "Another mod owns the vehicle audio table. The file was left unchanged. Check the current VISE folder.")+"\n"+Place(p.Root,target);
                long limit=AudioCatalog.Length+60*32;
                string path=Place(p.Root,target);
                Require(!System.IO.Directory.Exists(path) && (!System.IO.File.Exists(path)||
                    new System.IO.FileInfo(path).Length<=limit),conflict);
                var catalog=new AudioCatalog(p.Game);
                var original=p.Basis(target,(int)limit);
                if(original!=null){
                    // Existing managed generations retain a verified before-image.
                    // For an earlier stand-alone file, require an exact match from
                    // this garage's previous, untouched native selections.
                    var previous=p.Old==null?null:p.Old.All.FirstOrDefault(f=>f.Path==target);
                    bool known=previous!=null && previous.Before==GarageFile.Hash(original);
                    Require(known || p.Old!=null && catalog.Recognises(original,AudioChoices(p,null,p.Old.Cars)),conflict);
                }
                var all=catalog.Build(choices);
                return new AudioSets{Path=target,Original=original,All=all,
                    Active=active.Length==0?null:active.Length==choices.Length?all:catalog.Build(active)};
            }
        }
    }
}
