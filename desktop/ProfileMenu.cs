using System;
using System.IO;
using System.Diagnostics;
namespace Workshop {
    internal static partial class Profile {
        // VISE 0.9.0 uses the launching process's local app data for its spawner.
        // Session setup works entirely under the selected local profile.
        internal static Func<string,string,bool> CheckMenu=(root,path)=>IsFile(path);
        internal static string MenuContents(string home,string runner) {
            bool direct=IsDirectRoot(home,runner);
            if(direct)Require(!String.IsNullOrEmpty(DirectGame(home,runner)),DirectMenuError);
            else Require(Same.Equals(Path.GetDirectoryName(runner),Join(home,"drives")) &&
                Local(runner)!="" && Has(runner,"workshop-profile.json"),"需要工坊独立试车配置。");
            const string leaf=@"mods\stream\vi-workshop-addons\VehicleForge\addons.tsv";
            var src=Join(runner,leaf);
            Require(Local(src)!="","车库索引路径异常。");
            string contents="";
            if(CheckMenu(runner,src)){
                Require(new FileInfo(src).Length<=192*1024,"菜单索引异常。");
                contents=File.ReadAllText(src,Utf8);
            }else if(direct)Require(!File.Exists(src)&&!Directory.Exists(src),DirectMenuError);
            if(!direct&&Get(ReadMap(Join(runner,"workshop-originals-v1.json")),"roma")=="enabled"){
                Require(!("\n"+contents).Contains("\nroma\t"),"独立车型代号与 Roma 75 重复。");
                contents="roma\tb9d9c1064519ac32\tFerrari Roma\n"+contents;
            }
            Require(Utf8.GetByteCount(contents)<=192*1024,"菜单条目过多。");
            return contents;
        }
        const string DirectMenuError="VISE 车库索引与已启用的车辆不一致，已保留现有文件。";
        // Return only verified, currently enabled entries. Neither this read
        // nor garage publication touches the user's global VehicleForge index.
        internal static string DirectMenu(string home,string root){
            Require(!String.IsNullOrEmpty(DirectGame(home,root)),DirectMenuError);
            return Independent.VerifiedMenus(root,MenuContents(home,root));
        }
        static string AddonIndexHash(GarageVersion version){
            if(version==null)return GarageFile.Hash(new byte[0]);
            Require(version.IsSet&&version.Files.ContainsKey("VehicleForge/addons.tsv"),DirectMenuError);
            string hash=version.Files["VehicleForge/addons.tsv"];
            Require(hash!=null&&hash.Length==64,DirectMenuError);
            return hash;
        }
        // The regular garage has already committed or restored its stream
        // directory when this runs. Only replace old or partially synced rows.
        static void SyncDirectMenus(string home,string root,GarageVersion previous,GarageVersion current){
            Require(!String.IsNullOrEmpty(DirectGame(home,root))&&!GarageBusy(root),DirectMenuError);
            var before=AddonIndexHash(previous);
            var after=AddonIndexHash(current);
            var source=Join(root,@"mods\stream\vi-workshop-addons\VehicleForge\addons.tsv");
            string contents=current==null?"":GarageFile.Read(source,192*1024);
            Require(GarageFile.Hash(Utf8.GetBytes(contents))==after,DirectMenuError);
            foreach(string name in new[]{@"mods\VIWorkshop\addons.tsv",@"WorkshopSession\VehicleForge\addons.tsv"}){
                var path=Join(root,name);
                GarageFile.Safe(path);
                Require(!Directory.Exists(path)&&(!File.Exists(path)||new FileInfo(path).Length<=192*1024),DirectMenuError);
                var hash=File.Exists(path)?GarageFile.HashFile(path):AddonIndexHash(null);
                if(hash==after)continue;
                Require(hash==before&&!GarageBusy(root),DirectMenuError);
                GarageFile.Make(Path.GetDirectoryName(path));
                GarageFile.Save(path,contents);
                Require(GarageFile.HashFile(path)==after,DirectMenuError);
            }
        }
        internal static string SessionMenu(string home,string runner) {
            Require(!IsDirectRoot(home,runner),DirectMenuError);
            string contents=MenuContents(home,runner);
            // F4 reads a per-profile directory next to the menu, independent
            // of the launcher's working directory or inherited environment.
            Folder(runner,@"mods\VIWorkshop");
            string local=Join(runner,@"mods\VIWorkshop\addons.tsv");
            Require(Local(local)!=""&&!Directory.Exists(local),"F4 菜单目录不可用。");
            Atomic(local,contents);
            Require(File.ReadAllText(local,Utf8)==contents,"F4 菜单索引回读失败。");
            string dest=Join(runner,"WorkshopSession");
            Folder(runner,@"WorkshopSession\VehicleForge");
            string index=Join(dest,@"VehicleForge\addons.tsv");
            Require(Local(index)!="","车库菜单路径已改变。");
            Atomic(index,contents);
            Require(File.ReadAllText(index,Utf8)==contents,"菜单索引回读失败。");
            return dest;
        }
        static void MenuEnvironment(ProcessStartInfo start,string home,Report d) {
            if(!d.isolated)return;
            start.EnvironmentVariables["VI_WORKSHOP_LANGUAGE"]=UiLanguage;
            start.EnvironmentVariables["LOCALAPPDATA"]=SessionMenu(home,d.pair.runner);
        }
    }
}
