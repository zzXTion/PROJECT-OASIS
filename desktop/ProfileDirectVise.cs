using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        const string ReviewVise="VISE 配置已变化，请重新检查并保存。";
        const string ViseOnly="此模式只管理车辆。请用原来的方式启动游戏。";
        const string ViseGame="普通替换可只选 VISE。新增车和原色贴图还需选择 1.0.2.1 游戏目录。";
        const string ViseLayout="新增车需要 plugins、mods/stream 和 mods 或 mods/rpf。自定义目录仅支持普通替换。";

        // Deliberately independent of ConfigPath, the launcher, saves and cache.
        // No directories are created by scanning or by saving this selection.
        static Report ScanVise(string game,string folder,string menuRoot="") {
            string root=Local(folder);
            var d=new Report{pair=new Pair(Local(game),root,true){menuRoot=menuRoot}};
            var issues=new List<string>();
            try {
                InspectGame(d);
                if(!String.IsNullOrEmpty(game) && !d.compatible)
                    issues.Add("需要 1.0.2.1 和匹配的 levels、packs、data 资源。");
                Require(root!="" && Directory.Exists(root),"请选择含 vise_core.dll 的 VISE 根目录。");
                var stream=new GarageStream(root,true);
                d.locked=stream.Fixed;
                d.viseVersion=stream.BundleVersion;
                d.directMenu=stream.HasMenu;
                d.directTextures=stream.HasTextures;
                d.hasVise=stream.StreamReady;
                if(!stream.Ready)d.streamIssue=stream.Message;
                else if(new[]{"workshop-profile.json","workshop-originals-v1.json","workshop-originals-pending.json",
                              @"WorkshopVehicles\joint.json"}.Any(f=>Has(root,f)))
                    d.streamIssue="这里有工坊管理的试车配置。请在原配置中管理，或另选 VISE 文件夹。";
                if(d.streamIssue==""){
                    d.directLayout=GarageFile.Hash(Utf8.GetBytes(Json.Serialize(new[]{
                        stream.Root,stream.PluginRoot,stream.ModsRoot,stream.BundleVersion,stream.AddonIssue
                    })));
                    if(!d.compatible)d.directIssue=ViseGame;
                    else if(stream.AddonIssue!="")d.directIssue=stream.AddonIssue;
                    else if(!Same.Equals(stream.Root,Join(root,@"mods\stream")) ||
                            !Same.Equals(stream.PluginRoot,Join(root,"plugins")) ||
                            !(Same.Equals(stream.ModsRoot,Join(root,"mods")) || Same.Equals(stream.ModsRoot,Join(root,@"mods\rpf"))))
                        d.directIssue=ViseLayout;
                    if(d.viseVersion=="")issues.Add("未找到 VISE 版本清单。仅检查目录结构，请确认宿主已加载兼容的 VISE。");
                }
            }catch(Exception e){d.streamIssue=e.Message;}
            if(d.streamIssue!="")issues.Add(d.directIssue=d.streamIssue);
            d.warning=String.Join(" ",issues);
            return d;
        }
        internal static bool IsDirectRoot(string home,string root) {
            var pair=Saved(home);
            return pair!=null && pair.direct && Same.Equals(pair.runner,root);
        }
        // Shared by package registration, independent uploads and texture checks.
        // Never supply game data from a different (or stale) selection.
        internal static string DirectGame(string home,string root) {
            if(!IsDirectRoot(home,root))return "";
            var d=Confirmed(home);
            return d!=null && d.directVise && Same.Equals(d.pair.runner,root) && d.ready && d.compatible &&
                d.directIssue=="" && CurrentPaths(home,d) ? d.pair.game : "";
        }
        static object DirectSetup(Report d) {
            var items=new List<object>();
            Action<string,string,string,string> add=(key,label,status,detail)=>
                items.Add(new{key,label,status,detail,install=false,actionText="",link=false,download=false,cached=false});
            add("vise","VISE",d.streamIssue==""?"ready":"blocked",d.streamIssue!=""?d.streamIssue:
                d.viseVersion==""?"未找到 VISE 版本清单。仅检查目录结构，请确认宿主已加载兼容的 VISE。":"VISE 流式目录已核对，加载结果需在游戏中确认。");
            add("runner",d.HostName==""?"启动器":d.HostName,d.hostStamp!=""?"ready":"optional",
                d.hostStamp!=""?d.HostPath:"未选择启动器，仍可安装车辆。");
            add("game","游戏资源",d.compatible?"ready":d.pair.game==""?"optional":"blocked",
                d.compatible?"已匹配 1.0.2.1 和制作资源。":ViseGame);
            add("textures","vise-textures",d.directTextures?"ready":"optional",
                d.directTextures?"已找到贴图插件。原色贴图会在安装时核对本机索引。":"原色贴图需要 vise-textures.asi，普通模型可单独替换。");
            add("menu","VISE Menu",d.directMenu?"ready":"optional",
                d.directMenu?"已找到 VISE 菜单。同步列表后请重启游戏并检查注册。":"未找到 vise-menu.asi。车辆仍可安装，生成车辆需要可用的菜单或其他工具。");
            return new{items,busy=TrialGameRunning()||HostDiscovery.Busy(d.pair.runner),fresh=false,menuKey="Insert / F4"};
        }
        static object SyncSelectedMenu(string home,string id){
            Require(Draft!=null && Draft.directVise && Draft.id==id && CurrentPaths(home,Draft),ReviewVise);
            return PublishMenu(home,Draft.pair.runner);
        }
        static bool MenuAuthorized(string home,string root){
            var selection=Selection(home);
            var pair=ReadPair(selection);
            if(pair==null||!pair.direct||!Same.Equals(pair.runner,root))return false;
            string path=ViseMenuPath(pair.menuRoot);
            return path!="" && Same.Equals(Get(selection,"menuTarget"),path);
        }
        static string MenuNotice(string home,string root){
            return Join(home,"vise-sync-"+GarageFile.Hash(Utf8.GetBytes(root.ToUpperInvariant())).Substring(0,20)+".txt");
        }
        static string PendingMenuIssue(string home,string root){
            string file=MenuNotice(home,root);
            return IsFile(file)&&new FileInfo(file).Length<8192 ? GarageFile.Read(file,8192) : "";
        }
        // A locked or conflicting optional menu must never undo a committed car.
        internal static void SyncAfterChange(string home,string root){
#if !TEST_BUILD
            if(!MenuAuthorized(home,root))return;
            try {
                var current=Confirmed(home);
                Require(current!=null && current.directMenu,ReviewVise);
                PublishMenu(home,root);
            } catch(Exception ex){
                try { GarageFile.Save(MenuNotice(home,root),"VISE 菜单未同步。"+ex.Message); }
                catch(IOException){} catch(UnauthorizedAccessException){}
            }
#endif
        }
        static object PublishMenu(string home,string root){
            Require(!GarageStream.Running(root),"请先退出游戏，再更新 VISE 车库。");
            Require(DirectGame(home,root)!="",ReviewVise);
            string rows=DirectMenu(home,root);
            Require(!GarageStream.Running(root) && DirectGame(home,root)!="",ReviewVise);
            var pair=Saved(home);
            Require(pair!=null && pair.direct && Same.Equals(root,pair.runner),ReviewVise);
            var result=SyncViseMenu(home,root,rows,pair.menuRoot);
            string notice=MenuNotice(home,root);
            if(IsFile(notice))GarageFile.Save(notice,"");
            return result;
        }
    }
}
