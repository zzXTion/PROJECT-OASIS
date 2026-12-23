using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Workshop {
    using Map=Dictionary<string,object>;
    internal sealed class GarageVersion {
        public string EngineSound;
        public bool SharedBeams;
        internal GarageBeams.Reader Projectors;
        internal bool UsesMainTable(){return EngineSound!=null||SharedBeams;}
        public int[] Transport;
        public string Sha,DisplayName,Author,Preview,Donor;
        public bool Project,IsSet,SourceExhaust;
        public string LampHash;
        public string SoundHash;
        public int SoundVolume;
        internal byte[] LampBytes;
        internal byte[] CheckedLights(){
            GarageNames.Require(LampHash==null?LampBytes==null:LampBytes!=null&&GarageFile.Hash(LampBytes)==LampHash,
                "新增车型灯点绑定已损坏，请重新制作。");
            return LampBytes;
        }
        public Dictionary<string,string> Files,Art;
        internal static GarageVersion From(GaragePackage p) {
            return new GarageVersion {Sha=p.Sha,DisplayName=p.DisplayName,Author=p.Author,Preview=p.Preview,
                SoundVolume=p.SoundVolume,SoundHash=p.SoundBytes==null?null:GarageFile.Hash(p.SoundBytes),
                EngineSound=p.EngineSound,
                SharedBeams=p.Projectors!=null,Projectors=p.Projectors,
                Transport=p.Transport,
                Project=p.HasProject,Files=p.Hashes,Art=p.Art,Donor=p.Donor,SourceExhaust=p.SourceExhaust,
                LampBytes=p.LampBytes,LampHash=p.LampBytes==null?null:GarageFile.Hash(p.LampBytes)};
        }
        internal void Validate(string id,bool addon) {
            if(EngineSound!=null)GarageEngineSound.Validate(EngineSound);
            GarageNames.Require(!SharedBeams||!addon&&GarageBeams.Supports(id),"此车型没有通过核对的远景灯组。");
            GarageTransport.Check(Transport,addon);
            GarageNames.Require(!IsSet,"车型记录格式错误。");
            GarageNames.Require(SoundHash==null?SoundVolume==0:String.IsNullOrEmpty(EngineSound)&&
                SoundVolume>=1&&SoundVolume<=100&&Regex.IsMatch(SoundHash,@"\A[0-9a-f]{64}\z"),GarageSound.Error);
            GarageNames.Require((!SourceExhaust||addon)&&(LampHash==null||addon&&Regex.IsMatch(LampHash,@"\A[0-9a-f]{64}\z")),
                "新增车型灯点绑定已损坏，请重新制作。");
            if(Art!=null)GarageBadges.Validate(id,Art);
            string[] needed={id+".zft",id+"_hi.zft",id+"_mid.zft"};
            var expected=new List<string>(needed);
            string lamp=addon?null:GarageLamps.FileName(id);
            if(lamp!=null&&Files.ContainsKey(lamp))expected.Add(lamp);
            if(addon) {
                // Versions installed before donor selection supported only Phoenix.
                GarageNames.Require(GarageRegistration.SupportsDonor(Donor??"phoenix"),"车库中的新增车型参考车未知。");
                expected.Add(id+"_vehicleinfostr.zmt");
                if(Files.ContainsKey(id+"_handlinginfo.zmt"))expected.Add(id+"_handlinginfo.zmt");
            }
            GarageNames.Require(Regex.IsMatch(Sha??"",@"\A[0-9a-f]{64}\z") && Files.Count==expected.Count &&
                expected.All(n=>Files.ContainsKey(n) && Regex.IsMatch(Files[n]??"",@"\A[0-9a-f]{64}\z")) &&
                (Preview=="" || Preview.StartsWith("data:image/png;base64,",StringComparison.Ordinal)),
                "车库记录已损坏，无法继续。");
        }
        internal void CheckSet() {
            GarageNames.Require(IsSet && Files.Count>0 && Files.Keys.All(n=>GarageComponents.Supported(n)||GarageTransport.FileName(n)||Regex.IsMatch(n,
                @"\A(vehiclecontent\.zmt|addon/[a-z0-9_]{1,90}\.(zft|zmt)|VehicleForge/(addons|resources)\.tsv)\z"))
                && Files.Values.All(h=>Regex.IsMatch(h,@"\A[0-9a-f]{64}\z")),"新增车辆集合包含未支持的文件。");
        }
    }
    internal sealed class GarageCar {
        public string Id,Route,Updated;
        public GarageVersion Current,Previous;
        public bool Enabled;
        public List<Dictionary<string,string>> Records=new List<Dictionary<string,string>>();
        internal void Record(string note) {
            Updated=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
            Records.Insert(0,new Dictionary<string,string>{{"time",Updated},{"note",note}});
            if(Records.Count>100)Records.RemoveAt(100);
        }
        internal Map Describe(string status) {
            string lamp=Route=="replace"?GarageLamps.FileName(Id):null;
            return new Map{{"id",Id},{"route",Route},{"displayName",Current.DisplayName},{"author",Current.Author},
                {"donor",Route=="addon"?(Current.Donor??"phoenix"):Id},
                {"engineSound",Current.EngineSound},
                {"occupantOffset",GarageSeatBinding.HasOffset(Current.Transport)},
                {"entryPlan",Current.Transport!=null&&Current.Transport[6]!=0},
                {"lamps",lamp!=null && Current.Files.ContainsKey(lamp)?lamp:""},
                {"soundVolume",Current.SoundVolume},
                {"preview",Current.Preview},{"hasProject",Current.Project},{"hasPrevious",Previous!=null},{"badges",Current.Art!=null},
                {"enabled",Enabled},{"status",status},{"updated",Updated},{"historyCount",Records.Count}};
        }
    }
    internal sealed class GarageBook {
        public string Revision="",Stream="",Addons="";
        // Missing on older profiles. This is independent of the vehicle package version.
        public int RegistrationRevision;
        public GarageVersion Registration;
        public GarageVersion EngineTable;
        public List<GarageCar> Cars=new List<GarageCar>();
        internal GarageCar Find(string id){return Cars.FirstOrDefault(c=>c.Id==id);}
        internal GarageVersion Live(string id){var c=Find(id);return c!=null && c.Enabled && c.Route=="replace"?c.Current:null;}
        internal GarageBook Copy(){return GarageFile.Json.Deserialize<GarageBook>(GarageFile.Json.Serialize(this));}
        internal void Validate() {
            var ids=new HashSet<string>();
            GarageNames.Require(Addons=="" || Regex.IsMatch(Addons??"",@"\A[0-9a-f]{32}\z"),"车库待注册索引格式不正确。");
            if(Registration!=null)Registration.CheckSet();
            if(EngineTable!=null)GarageEngineSound.CheckTable(EngineTable);
            foreach(var car in Cars){
                GarageNames.Require(ids.Add(GarageNames.Valid(car.Id)) &&
                    (car.Route=="replace" || car.Route=="addon"),"车库内车型重复或状态错误。");
                GarageNames.CheckTarget(car.Id,car.Route=="addon");
                car.Current.Validate(car.Id,car.Route=="addon");
                if(car.Previous!=null)car.Previous.Validate(car.Id,car.Route=="addon");
            }
        }
    }
    internal static class Garage {
        static void Require(bool ok,string why){GarageNames.Require(ok,why);}
        internal static object Handle(string action,string runner,string home,Map args,string input,string output) {
            var store=new GarageStorage(runner,home);
            var vfs=store.Vfs;
            bool running=GarageStream.Running(runner);
            var book=store.Book;
            bool changed=book.Cars.Any(c=>c.Enabled) && !String.Equals(book.Stream,vfs.Root,StringComparison.OrdinalIgnoreCase);
            if(action=="list") {
                var items=new List<Map>();
                string registrationIssue=null,badgeIssue=null;
                string soundIssue=null;
                foreach(var entry in book.Cars) {
                    string status=entry.Enabled?"enabled":"disabled";
                    string reason="";
                    if(entry.Enabled) {
                        if(changed || !vfs.Ready)reason=changed?"流式安装目录已变更。":vfs.Message;
                        else if(entry.Route=="addon") {
                            if(registrationIssue==null)registrationIssue=book.Registration==null?"缺少已安装的新增资源记录。":
                                vfs.Conflict(entry.Id,book.Registration,book.Registration);
                            reason=registrationIssue;
                        } else reason=vfs.Conflict(entry.Id,entry.Current,entry.Current);
                        if(reason=="" && entry.Route=="replace" && entry.Current.UsesMainTable())
                            reason=soundIssue??(soundIssue=vfs.Conflict(GarageEngineSound.Group,book.EngineTable,book.EngineTable));
                        if(reason=="" && entry.Current.Art!=null)reason=badgeIssue??(badgeIssue=GarageBadges.Status(store,home,book,book));
                        if(reason!="")status="changed";
                    } else if(entry.Route=="addon"){
                        entry.Enabled=true;
                        try {reason=store.CheckAddons(book);}
                        finally {entry.Enabled=false;}
                        if(reason!="")status="staged";
                    }
                    var item=entry.Describe(status);item["enabled"]=status=="enabled";
                    // The complete package changes when only the livery does.
                    item["previewKey"]=entry.Current.Sha;
                    item["modelKey"]=entry.Current.Files[entry.Id+"_mid.zft"];
                    item["reason"]=reason;
                    if(status=="enabled" && entry.Route=="addon")item["menuStatus"]=GarageMenuEvidence.Describe(runner,entry.Id,entry.Updated);
                    if(status=="enabled" && entry.Current.Art!=null)
                        item["badgeStatus"]=GarageBadgeEvidence.Describe(runner,entry.Id,entry.Current.Art);
                    items.Add(item);
                }
                return new {items=items,running=running,upgradeRegistration=GarageAddons.Legacy(book),
                    repairEntry=GarageAddons.NeedsEntryRepair(book),
                    refreshRegistration=GarageAddons.NeedsRefresh(book),viseReady=vfs.Ready && !changed,
                    viseMessage=changed?"流式安装目录已变更，请恢复原设置再管理已启用的车。":vfs.Message};
            }
            if(action=="repairRegistration"){
                Require(!running&&!changed&&vfs.Ready,"请关闭游戏，确认原独立配置后重试。");
                return new {ok=true,message=store.UpgradeRegistration()};
            }
            var next=book.Copy();
            string id=GarageFile.Get(args,"id");
            string message="";bool addons=false;
            if(action=="inspect" || action=="install") {
                string digest=action=="inspect"?null:GarageFile.Get(args,"sha256");
                var p=GaragePackage.Open(input,digest);
                id=p.Id;
                var old=book.Find(id);
                var version=GarageVersion.From(p);
                bool stage=GarageFile.Flag(args,"stage");
                var car=next.Find(id);
                if(car==null) {
                    car=new GarageCar{Id=id,Route=p.Route};
                    next.Cars.Add(car);
                } else if(car.Current.Sha!=p.Sha)car.Previous=car.Current;
                car.Current=version;
                var issues=new List<string>();
                bool canStage=old==null || !old.Enabled;
                if(running)issues.Add("请先退出游戏。");
                if(changed)issues.Add("流式安装目录变更，请先恢复原目录。");
                if(!vfs.Ready)issues.Add(vfs.Message);
                if(vfs.Direct && version.SoundHash!=null && !GarageSound.DirectReady(runner)){
                    canStage=false;
                    issues.Add(GarageSound.NeedsSession);
                }
                if(p.Addon){
                    try{GarageAddons.Check(next);}
                    catch(InvalidOperationException ex){canStage=false;issues.Add(ex.Message);}
                    car.Enabled=true;
                    string reason=store.CheckAddons(next);
                    if(reason!="" && !issues.Contains(reason))issues.Add(reason);
                    if(vfs.Ready && reason=="") {
                        string why=vfs.Conflict(id,GarageAddons.Expected(next),book.Registration);
                        if(why!="")issues.Add(why);
                    }
                } else {
                    string why=vfs.Conflict(id,version,book.Live(id));
                    if(why!="" && !issues.Contains(why))issues.Add(why);
                    if(vfs.Ready && (version.UsesMainTable() || book.Live(id)!=null && book.Live(id).UsesMainTable())){
                        car.Enabled=true;
                        string conflict=GarageEngineSound.Preflight(runner,home,vfs,book,next);
                        if(conflict!=""&&!issues.Contains(conflict))issues.Add(conflict);
                    }
                }
                if(version.Art!=null || old!=null && old.Current.Art!=null) {
                    car.Enabled=true;
                    string badgeIssue=GarageBadges.Status(store,home,book,next);
                    if(badgeIssue!="")issues.Add(badgeIssue);
                }
                bool canInstall=issues.Count==0;
                if(action=="inspect") {
                    var info=car.Describe(p.Addon&&!canInstall?"staged":"disabled");
                    info["enabled"]=old!=null && old.Enabled;
                    info["running"]=running; info["canStage"]=canStage;info["canInstall"]=canInstall;
                    info["issues"]=issues;info["updating"]=old!=null;info["sha256"]=p.Sha;
                    info["staleDamage"]=p.StaleDamage;
                    info["profileLocked"]=vfs.Fixed;info["streamChanged"]=changed;
                    info["viseReady"]=vfs.StreamReady; info["viseMessage"]=vfs.Problem;
                    return info;
                }
                Require(stage?canStage:canInstall,String.Join("\n",issues.ToArray())+
                    (stage&&!canStage?"\n请先停用当前车辆或更换车型代号。":""));
                store.Keep(input,p);
                car.Enabled=!stage;
                message=p.Addon?(stage?"车辆资源和菜单索引已暂存，等待宿主注册。":"已安装并核对新增资源，请进游戏确认注册和生成结果。"):stage?"已存入车库，尚未启用。":
                    (old==null?"已安装":"已更新")+"并核对三档模型文件，请在游戏中试车。";
                if(!stage && p.Art!=null)message+=" 已安装车辆图集与三档贴图依赖，需进游戏检查显色。";
                car.Record(message);
                addons=p.Addon;
            } else if(action=="restore") {
                foreach(var car in next.Cars.Where(c=>c.Enabled)){
                    car.Enabled=false;
                    if(car.Route=="addon")addons=true;
                    car.Record("已停用本工坊安装的车辆。");
                }
                message="已停用本车库安装的全部车辆，其他 MOD 和存档保持不变。";
            } else {
                var car=next.Find(GarageNames.Valid(id));
                Require(car!=null,"请刷新车库后重新选择车辆。");
                switch(action){
                    case "export":case "project":
                        var path=store.Archive(car.Current.Sha);
                        var package=GaragePackage.Open(path,car.Current.Sha);
                        GarageFile.Safe(output);
                        if(action=="export")package.Share(path,output);
                        else package.Extract(path,output,true);
                        return new{ok=true,id=id,message="已导出。"};
                    case "history":return new {records=car.Records};
                    case "record":
                        message=GarageFile.Get(args,"note").Trim();
                        Require(message.Length>0 && message.Length<=2000,"试车说明应为 1 至 2000 个字符。");
                        break;
                    case "enable":
                        Require(!car.Enabled,"当前车辆已启用。");
                        car.Enabled=true;addons=car.Route=="addon";
                        message=addons?"已启用新增资源，等待游戏内确认。":"已启用并核对三档模型。";break;
                    case "disable":
                        Require(car.Enabled,"当前车辆已停用。");
                        car.Enabled=false;addons=car.Route=="addon";message="已停用。";break;
                    case "rollback":
                        Require(car.Previous!=null,"没有可供恢复的上一版本。");
                        GaragePackage.Open(store.Archive(car.Previous.Sha),car.Previous.Sha);
                        GarageVersion swap=car.Previous;
                        car.Previous=car.Current;car.Current=swap;
                        addons=car.Route=="addon";message=addons&&!car.Enabled?"已恢复上一版本的暂存资源。":"已恢复上一版本。";break;
                    case "uninstall":
                        next.Cars.Remove(car);
                        addons=car.Route=="addon";message="已卸载并从车库移除。";break;
                    default:throw new InvalidOperationException("不支持的车库操作。");
                }
                if(vfs.Direct && (action=="enable"||action=="rollback") && car.Enabled && car.Current.SoundHash!=null)
                    Require(GarageSound.DirectReady(runner),GarageSound.NeedsSession);
                car.Record(message);
            }
            store.Commit(next,addons,action=="install"&&addons&&next.Find(id).Enabled);
            message+=store.Prune(book);
            return new{ok=true,id=id,message=message};
        }
    }
}
