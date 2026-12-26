using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Workshop
{
    // Only the embedded first-party page can call this dispatcher. No eval, path or command API.
    internal sealed class Bridge : IDisposable
    {
        const int Block=768*1024;
        const long Limit=830L*1024*1024;
        readonly GlbSelection model=new GlbSelection();
        readonly string home, work, input, output;
        readonly string initial;
        readonly SemaphoreSlim requests = new SemaphoreSlim(1,1);
        readonly SemaphoreSlim updates = new SemaphoreSlim(1,1);
        internal Func<bool,Task<object>> CheckUpdate;
        internal Func<string,Task> InstallUpdate;
        internal bool RestartPending {get;private set;}
        internal bool UiReady {get;private set;}
        readonly McpHost mcp;
        internal IProgress<McpFrame> McpMessages;
        string pending;
        Profile.Independent.InstallPlan groupPlan;
        string groupDigest;
        long groupSize;
        byte[] groupPreview;
        string GroupInput {get{return Path.Combine(work,"independent.zip");}}
        void CloseGroup(){
            groupPlan=null;groupDigest=null;groupSize=0;
            File.Delete(GroupInput);
        }
        internal int BeginGroupPreview(string root,string id,string key,string detailKey=null){
            Require(groupPreview==null&&!File.Exists(output),"请先完成当前文件读取。");
            groupPreview=Profile.Independent.PreviewBytes(root,id,key,detailKey);
            return groupPreview.Length;
        }
        object GroupTransfer(string method,Dictionary<string,object> a){
            if(method=="garage.independentPlan"){
                CloseGroup();
                var next=Profile.Independent.Plan(home,Get(a,"id"),Get(a,"displayName"));
                var action=Get(a,"action");
                if(action!="")next.Manage(action,Get(a,"receipt"),Get(a,"scope"),Get(a,"enabled")=="True");
                groupPlan=next;
                return next.Describe();
            }
            var plan=groupPlan;
            Require(plan!=null&&plan.Token==Get(a,"token"),"车库写入会话已失效，请重新加入。");
            switch(method){
                case "garage.independentRead":{
                    var offset=(int)Number(a,"offset",32L*1024*1024);
                    int size=(int)Number(a,"size",Block);
                    byte[] data;
                    Require(plan.Tables.TryGetValue(Get(a,"key"),out data)&&size>0&&offset+size<=data.Length,"车库共享表读取范围无效。");
                    return Convert.ToBase64String(data,offset,size);
                }
                case "garage.independentBegin":{
                    Require(groupDigest==null,"车辆资源传输已开始。");
                    groupSize=Number(a,"size",512L*1024*1024);
                    Require(groupSize>0,"车辆包为空。");
                    using(File.Open(GroupInput,FileMode.CreateNew,FileAccess.Write)){}
                    groupDigest=Get(a,"sha256");
                    return true;
                }
                case "garage.independentWrite":{
                    byte[] part=Convert.FromBase64String(Get(a,"bytes"));
                    using(var f=new FileStream(GroupInput,FileMode.Open,FileAccess.Write)){
                        Require(groupDigest!=null&&part.Length>0&&part.Length<=Block&&f.Length==Number(a,"offset",groupSize)
                            &&f.Length+part.Length<=groupSize,"车辆包传输中断，请重试。");
                        f.Position=f.Length;f.Write(part,0,part.Length);
                    }
                    return true;
                }
                case "garage.independentCommit":
                    Require(groupDigest!=null&&new FileInfo(GroupInput).Length==groupSize,"车辆包传输中断，请重试。");
                    try{
                        var installed=Profile.Independent.Install(home,plan,GroupInput,groupDigest);
                        Profile.SyncAfterChange(home,plan.Root);
                        return plan.Action==null?Profile.Independent.WithPreviewKeys(plan.Root,installed,plan.Id):installed;
                    }
                    finally{CloseGroup();}
                case "garage.independentCancel":CloseGroup();return true;
                default:throw new InvalidOperationException("未支持的工坊操作。");
            }
        }
        long expected;
        bool complete;
        public bool Dirty, Important;
        public Bridge(string folder,string[] args) {
            mcp=new McpHost(message=>{
                var target=McpMessages;
                if(target!=null)target.Report(message);
            });
            home=folder;
            Profile.Joint.Bind(home);
            Profile.Independent.Bind();
            work=Path.Combine(home,"Transfers",Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(work);
            input=Path.Combine(work,"in.viCAR");
            output=Path.Combine(work,"out.bin");
            initial="home";
            if(args.Length==1){
                if(args[0]=="--garage")initial="garage";
                else if(args[0]=="--open-garage")initial="open-garage";
                else if(args[0].EndsWith(".vicar",StringComparison.OrdinalIgnoreCase)){
                    var file=Path.GetFullPath(args[0]);
                    if(file.StartsWith(@"\\")||file.IndexOf(':',2)>=0)throw new IOException("请将车辆包保存到本机后打开。");
                    pending=file;initial="package";
                }
            }
        }
        static string Get(Dictionary<string,object> d,string key){
            object o;
            return d.TryGetValue(key,out o)?Convert.ToString(o):"";
        }
        static long Number(Dictionary<string,object> d,string key,long max){
            long value;
            if(!long.TryParse(Get(d,key),out value)||value<0||value>max)throw new IOException("传输范围无效。");
            return value;
        }
        static void Require(bool value,string why){if(!value)throw new InvalidOperationException(why);}
        public async Task<string> Reply(string request) {
            if(request==null||request.Length>Block*2)return null;
            // Network waits and MCP replies cannot take the resource-transfer
            // lock. They never operate on the pending file or the garage.
            var json=new JavaScriptSerializer{MaxJsonLength=24*1024*1024,RecursionLimit=36};
            bool exclusive=false;
            int id=0;
            try{
                var message=json.Deserialize<Dictionary<string,object>>(request);
                id=(int)Number(message,"id",int.MaxValue);
                var method=Get(message,"method");
                var args=(Dictionary<string,object>)message["args"];
                if(RestartPending)return null;
                if(method=="vehicle.preparePreviewDecoder"||method=="vehicle.previewAudio"){
                    var preview=await Task.Run(()=>method=="vehicle.preparePreviewDecoder"?
                        Profile.VehiclePreviewAudio.Prepare(home,GarageFile.Flag(args,"confirm")):
                        Profile.VehiclePreviewAudio.Preview(home,Get(args,"id")));
                    return json.Serialize(new{id,ok=true,value=preview});
                }
                if(method=="update.check"||method=="update.install"||method=="update.repair"){
                    const string busy="Please wait for the current operation to finish.";
                    Require(CheckUpdate!=null&&InstallUpdate!=null&&updates.Wait(0),Profile.LocalText("请等待当前操作完成。",busy));
                    try {
                        if(method=="update.check"){
                            var resultInfo=await CheckUpdate(Get(args,"manual")=="True");
                            return json.Serialize(new {id,ok=true,value=resultInfo});
                        }
                        if(method=="update.repair"){
                            // No path, URL, filename or replacement payload comes from the page.
                            Require(!Important&&!RestartPending,Profile.LocalText("请等待当前操作完成。",busy));
                            int count=await Task.Run(()=>OasisRepair.Restore());
                            return json.Serialize(new {id,ok=true,value=new {restored=count}});
                        }
                        // Serialize the hand-off with garage writes. Never discard an edit.
                        Require(!Important,Profile.LocalText("请等待车库操作完成。",busy));
                        await requests.WaitAsync();
                        exclusive=true;
                        Require(!Dirty&&groupPlan==null,Profile.LocalText("请保存作品并完成车库操作后再更新。","Save your project and finish garage operations before updating."));
                        Important=true;
                        await InstallUpdate(Get(args,"version"));
                        RestartPending=true;
                        return json.Serialize(new {id,ok=true,value=true});
                    } finally {updates.Release();}
                }
                if(method.StartsWith("mcp.",StringComparison.Ordinal)||method=="ai.chat"||method=="ai.cancel"){
                    object value;
                    switch(method){
                        case "ai.chat":value=await AiChat.Send(args);break;
                        case "ai.cancel":value=AiChat.Cancel();break;
                        case "mcp.info":value=new {command=McpLink.Command};break;
                        case "mcp.enable":value=mcp.Enable(args);break;
                        case "mcp.disable":mcp.Dispose();value=true;break;
                        case "mcp.result":value=mcp.Finish(args);break;
                        default:throw new InvalidOperationException("Unknown MCP operation.");
                    }
                    return json.Serialize(new {id,ok=true,value});
                }
                await requests.WaitAsync();
                exclusive=true;
                if(RestartPending)return null;
                Important=method=="profile.setupInstall"||method=="profile.setupDownload"||method.StartsWith("garage.")||method=="profile.isolate"||method=="profile.save"
                    ||method=="profile.mergePreferences"||method=="profile.launch"||method=="profile.openHost"||method=="profile.syncViseMenu"
                    ||method=="profile.hostCopy"||method=="profile.hostMerge"||method=="profile.hostMenuUpgrade";
                object result;
                if(method=="model.choose"){
                    Require(args.Count==0,"Unexpected model arguments.");
                    Important=true;
                    // Leave the WebView event stack before showing a modal
                    // dialog on the WinForms STA.
                    await Task.Yield();
                    result=model.Choose();
                }
                else if(method=="profile.chooseGame"||method=="profile.chooseRunner"||method=="profile.chooseVise"||method=="profile.chooseHost"||method=="profile.hostSource"||
                    method=="profile.chooseViseMenu"||method=="profile.resetViseMenu"||method=="profile.shortcuts"||method=="profile.associate")
                    result=Profile.Handle(method.Substring(8),home,args);
                else result=await Task.Run(()=>Dispatch(method,args));
                return json.Serialize(new {id=id,ok=true,value=result});
            }catch(Exception e){
                return json.Serialize(new {id=id,ok=false,error=e.Message});
            }finally{if(exclusive){Important=false;requests.Release();}}
        }
        object Dispatch(string method, Dictionary<string,object> a) {
#if TEST_BUILD
            if(method.StartsWith("profile.setup")||method=="profile.launch"||method=="profile.openHost"||method=="profile.isolate"
                ||method=="profile.mergePreferences"||method=="profile.syncViseMenu"||method=="profile.hostMenuUpgrade")throw new Exception("No external actions in a test build");
            if(method=="fixture.size")return new FileInfo(Smoke.Model).Length;
            if(method=="fixture.read")return Read(Smoke.Model,a);
#endif
            switch(method) {
                case "app.start":
                    UiReady=Get(a,"ready")=="True";
                    return new {mode=initial,updates=CheckUpdate!=null&&InstallUpdate!=null,
                        nativeGlb=true,elevated=GlbSelection.Elevated};
                case "model.read":
                    return model.Read(Get(a,"key"),Number(a,"offset",GlbSelection.Limit),(int)Number(a,"size",Block));
                case "model.finish":model.Finish(Get(a,"key"));return true;
                case "app.dirty": Dirty=Get(a,"dirty")=="True";return true;
                case "profile.setupLink":case "profile.setupDownload":case "profile.clearHost":case "profile.hostTrial":
                case "profile.current":case "profile.detect":case "profile.status":case "profile.trial":
                    return Profile.Handle(method.Substring(8),home,a);
                case "profile.setupInstall":case "profile.launch":case "profile.openHost":case "profile.save":case "profile.isolate":
                case "profile.mergePreferences":case "profile.syncViseMenu":case "profile.hostCopy":case "profile.hostMerge":case "profile.hostMenuUpgrade":
                    return Exclusive(()=>{
                        Func<object> run=()=>Profile.Handle(method.Substring(8),home,a);
                        if(method=="profile.launch"){
                            string runner=Profile.Runner(home);
                            Require(!Profile.IsDirectRoot(home,runner),"此模式只管理车辆。请用原来的方式启动游戏。");
                            return Profile.Independent.Around(runner,true,run);
                        }
                        return run();
                    });
                case "garage.independentPlan":case "garage.independentCommit":
                    return Exclusive(()=>GroupTransfer(method,a));
                case "garage.independentRead":case "garage.independentBegin":case "garage.independentWrite":case "garage.independentCancel":
                    return GroupTransfer(method,a);
                case "garage.independent":case "garage.independentEnable":case "garage.independentDisable":
                    return Exclusive(()=>{
                        var result=Profile.Independent.Handle(home,method);
                        if(method!="garage.independent")Profile.SyncAfterChange(home,Profile.Runner(home));
                        return Profile.Independent.WithPreviewKeys(Profile.Runner(home),result);
                    });
                case "garage.packagePreview":case "garage.independentAtlas":case "garage.independentPaint":
                    return Exclusive(()=>{
                        Require(groupPreview==null&&!File.Exists(output),"请先完成当前文件读取。");
                        var id=Get(a,"id");
                        groupPreview=method=="garage.packagePreview"?GaragePackage.CardPreview(Profile.Runner(home),home,id,Get(a,"previewKey"),Get(a,"kind")):
                            Profile.Independent.PreviewMaterial(Profile.Runner(home),id,Get(a,"previewKey"),method=="garage.independentPaint");
                        return groupPreview==null?0:groupPreview.Length;
                    });
                case "garage.independentPreview":
                    return Exclusive(()=>BeginGroupPreview(Profile.Runner(home),Get(a,"id"),Get(a,"previewKey"),Get(a,"detailKey")));
                case "resource.independentNames":{
                    var id=Get(a,"id");
                    GarageNames.CheckTarget(id,true);
                    return new {
                        vehicleinfo=GarageRegistration.Alias(id),
                        vehicleinfostr=GarageStartupNames.Resolve(id+"/vehicleinfostr"),
                        hullinfo=GarageStartupNames.Resolve(id+"/hullinfo"),
                        handlinginfo=GarageStartupNames.Resolve(id+"/handlinginfo")
                    };
                }
                case "resource.index":{
                    var sizes=new Dictionary<string,object>();
                    var previews=new Dictionary<string,object>();
                    foreach(var key in new[]{"levels","data","packs","ui"}){
                        var path=key=="ui"?"":Profile.Resource(home,key);
                        if(!String.IsNullOrEmpty(path)&&File.Exists(path))sizes.Add(key,new FileInfo(path).Length);
                        if(!a.ContainsKey("gallery")||(key!="ui"&&key!="levels"))continue;
                        if(String.IsNullOrEmpty(path))path=Profile.Resource(home,key,true);
                        if(!String.IsNullOrEmpty(path)&&File.Exists(path))
                            previews.Add(key,new {size=new FileInfo(path).Length,stamp=PreviewStamp(path)});
                    }
                    if(a.ContainsKey("gallery"))sizes.Add("gallery",previews);
                    return sizes;
                }
                case "resource.read":{
                    var key=Get(a,"key");
                    Require(key=="levels"||key=="data"||key=="packs"||key=="ui","未知游戏资源。");
                    var path=Profile.Resource(home,key,a.ContainsKey("stamp"));
                    Require(!String.IsNullOrEmpty(path),"游戏目录已更改，请重新选择。");
                    if(key=="ui"||a.ContainsKey("stamp"))
                        Require(Get(a,"stamp")==PreviewStamp(path),"游戏目录已更改，请重新选择。");
                    return Read(path,a);
                }
                case "transfer.pending":{
                    Require(pending!=null,"没有待导入的车辆。");
                    var source=new FileInfo(pending);
                    Require(source.Exists&&source.Length<=Limit&&(source.Attributes&FileAttributes.ReparsePoint)==0,"车辆包无效或过大。");
                    complete=false;
                    File.Copy(pending,input,true);
                    expected=new FileInfo(input).Length;
                    pending=null;
                    complete=true;
                    return true;
                }
                case "transfer.begin":
                    expected=Number(a,"size",Limit);
                    complete=false;
                    using(File.Create(input)){}
                    return Block;
                case "transfer.write":{
                    var part=Convert.FromBase64String(Get(a,"bytes"));
                    using(var f=new FileStream(input,FileMode.Open,FileAccess.Write)){
                        Require(!complete&&part.Length>0&&part.Length<=Block&&f.Length==Number(a,"offset",Limit)&&f.Length+part.Length<=expected,"车辆包传输中断，请重试。");
                        f.Position=f.Length;
                        f.Write(part,0,part.Length);
                        complete=f.Length==expected;
                    }
                    return complete;
                }
                case "transfer.read":{
                    if(groupPreview==null)return Read(output,a);
                    int offset=(int)Number(a,"offset",groupPreview.Length),size=(int)Number(a,"size",Block);
                    Require(size>0&&size<=groupPreview.Length-offset,"预览读取范围无效。");
                    return Convert.ToBase64String(groupPreview,offset,size);
                }
                case "transfer.preview":{
                    Require(groupPreview==null,"请先完成当前车辆预览。");
                    Require(complete,"请重新读取车辆包。");
                    var car=GaragePackage.Open(input,Get(a,"sha256"));
                    string slot=Get(a,"badge"),entry=car.Prefix+car.Id+"_hi.zft",digest=car.Hashes[car.Id+"_hi.zft"];
                    if(!String.IsNullOrEmpty(slot)) {
                        int i=slot=="color"?0:slot=="normal"?1:slot=="catalog"?2:-1;
                        Require(car.Art!=null && i>=0,"预览需要此车的原生图集。");
                        string name=car.ArtworkNames[i];
                        entry="badges/"+name;digest=car.Art[car.ArtTarget(name)];
                    }
                    File.Delete(output);
                    using(var zip=System.IO.Compression.ZipFile.OpenRead(input))
                    using(var source=zip.GetEntry(entry).Open())
                    using(var dest=new FileStream(output,FileMode.CreateNew,FileAccess.Write))source.CopyTo(dest);
                    Require(GarageFile.HashFile(output)==digest,"预览文件发生了变化。");
                    return new FileInfo(output).Length;
                }
                case "transfer.finish":
                    if(groupPreview!=null)groupPreview=null;
                    else File.Delete(output);
                    return true;
                case "transfer.clear":
                    complete=false;groupPreview=null;
                    File.Delete(input);File.Delete(output);return true;
                case "garage.list":case "garage.repairRegistration":case "garage.inspect":case "garage.install":case "garage.enable":
                case "garage.disable":case "garage.uninstall":case "garage.rollback":case "garage.restore":
                case "garage.export":case "garage.project":case "garage.history":case "garage.record":
                    return Exclusive(()=>{
                        string action=method.Substring(7);
#if TEST_BUILD
                        var runner=Smoke.Fixture(home);
#else
                        var runner=Profile.Runner(home);
#endif
                        Require(!String.IsNullOrEmpty(runner),"请先确认 VISE 目录或启动配置。");
                        if(action=="install"||action=="inspect")Require(complete,"请重新选择车辆包。");
                        bool file=action=="export"||action=="project";
                        if(file){
                            Require(groupPreview==null,"请先完成当前车辆预览。");
                            File.Delete(output);
                        }
                        Func<object> run=()=>Garage.Handle(action,runner,home,a,input,output);
                        bool write=action=="repairRegistration"||action=="install"||action=="enable"||action=="disable"||action=="uninstall"||action=="rollback"||action=="restore";
                        var result=write?Profile.Independent.Around(runner,false,()=>Profile.Joint.Change(runner,run)):run();
                        if(write)Profile.SyncAfterChange(home,runner);
                        if(file)return (object)new { size=new FileInfo(output).Length };
                        return result;
                    });
                default:throw new InvalidOperationException("未支持的工坊操作。");
            }
        }
        // Serialize operations across file association windows, including read-modify-write transactions.
        static object Exclusive(Func<object> action){
            using(var mutex=new Mutex(false,@"Local\VI.VehicleWorkshop.Garage.v1")){
                try{Require(mutex.WaitOne(3000),"其他工坊窗口正在工作，请稍后重试。");}
                catch(AbandonedMutexException){}
                try{return action();}finally{mutex.ReleaseMutex();}
            }
        }
        // Only publish a cache identity. The page never supplies a disk path.
        static string PreviewStamp(string path){
            var f=new FileInfo(path);
            return GarageFile.Hash(System.Text.Encoding.UTF8.GetBytes(f.FullName+"|"+f.Length+"|"+f.LastWriteTimeUtc.Ticks));
        }
        static string Read(string path,Dictionary<string,object> args){
            long pos=Number(args,"offset",1L<<40);
            byte[] data=new byte[(int)Number(args,"size",Block)];
            using(var f=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,4096,FileOptions.RandomAccess)){
                Require(pos+data.Length<=f.Length,"资源长度已改变，请重新选择游戏目录。");
                f.Position=pos;
                int n=0;
                while(n<data.Length){
                    int got=f.Read(data,n,data.Length-n);
                    if(got==0)throw new EndOfStreamException("资源读取中断。");
                    n+=got;
                }
            }
            return Convert.ToBase64String(data);
        }
        internal void DisconnectAi(){
            model.Dispose();
            mcp.Dispose();
            AiChat.Cancel();
        }
        public void Dispose(){
            groupPreview=null;
            McpMessages=null;
            DisconnectAi();
            try{
                CloseGroup();File.Delete(input);File.Delete(output);
                Directory.Delete(work,false);
            }catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
}
