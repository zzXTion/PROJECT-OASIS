using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;

namespace Workshop {
    internal static partial class Profile {
        // The page can request an item by key. Paths, URLs and pinned digests
        // are chosen only here. A download never executes or unpacks anything.
        static class Setup {
            internal const string MenuHash="E73C19CC96D9116A2673D99301C86DEE5EB795F7B268CA1FCBF5A2DC3306350F";
            internal const string PriorWorkshopMenu="B3EF234E4B024E6AE2AEAADB1112C099C4C126DA7BF40C2C82DDD3CEBE91237D";
            internal const string PreviousMenuHash="CA7B90E4D34759246CF60A9A798C35A4957CFCA6B873F6877E34D55168723807";
            internal const string HookHash="C9AE4E5CED8BFEDEE8FC0D67368F4AFB9C897617D7A53EB7AA0C94E45FBCF7EA";
            internal sealed class Package {
                internal readonly string Page,Url,Name,Hash;
                internal Package(){
                    Page="https://www.nuget.org/packages/Microsoft.Direct3D.D3D12/1.620.2";
                    Name="Microsoft.Direct3D.D3D12.1.620.2.nupkg";
                    Url="https://api.nuget.org/v3-flatcontainer/microsoft.direct3d.d3d12/1.620.2/"+Name.ToLowerInvariant();
                    Hash="70489669C2BBEAF318B62D72B0AC3E753D521387BFC848C9763791C4E920BFCC";
                }
                internal Package(string repo,string version,string file,string hash){
                    var root="https://github.com/"+repo+"/releases/";
                    Page=root+"tag/v"+version;
                    Url=root+"download/v"+version+"/"+file;
                    Name=version+"-"+file;Hash=hash;
                }
            }
            static readonly Dictionary<string,Package> Packages=new Dictionary<string,Package>{
                {"d3d",new Package()},
                {"vise",new Package("letilav0/VISE","0.9.0","VISE-Runner-Bundle-0.9.0-windows-x64.zip","267DC614118ADE7307A99246EAEE01C975920D6EBA5134F08EB2EFDDFF7BCE6D")},
                {"hook",new Package("0x000NULL/vicehook","0.9.1","ViceHook-0.9.1-windows-x64.zip","0B6C9C6C129CA954ED0A4E02F0C4E2CB16FC832214A157D0A21DC8A090C149A6")}
            };
            internal const string WebPage="https://developer.microsoft.com/microsoft-edge/webview2/#download-section";
            internal static object Open(string key){
                string url=key=="webview"?WebPage:
                    Packages.ContainsKey(key)?Packages[key].Page:"";
                Require(url!="","此组件没有可用的下载页。");
                using(Process.Start(new ProcessStartInfo(url){UseShellExecute=true})){}
                return new {message="已打开官方发布页。"};
            }
            internal static bool Valid(string path,string hash){
                try{
                    if(!IsFile(path))return false;
                    using(var file=File.OpenRead(path))
                    using(var sha=SHA256.Create())return Vice.SingleFile(file)&&file.Length>0&&file.Length<64*1024*1024 &&
                        BitConverter.ToString(sha.ComputeHash(file)).Replace("-","")==hash;
                }catch{return false;}
            }
            internal static string Fetch(string home,string key){
                Package p;
                Require(Packages.TryGetValue(key,out p),"不支持的下载项目。");
                string folder=Join(home,"Downloads"),target=Join(folder,p.Name);
                Folder(home,"Downloads");
                Require(Local(target)!=""&&!Directory.Exists(target),"下载位置不可用。");
                if(File.Exists(target)){
                    Require(Valid(target,p.Hash),"下载目录已有同名文件且校验不符，已保留。请先在下载目录核对 "+target);
                    return folder;
                }
                string tmp=Join(folder,Guid.NewGuid().ToString("N")+".part");
                try{
                    ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                    var url=new Uri(p.Url);
                    for(int i=0;i<=5;i++){
                        Require(url.Scheme=="https"&&url.IsDefaultPort&&url.UserInfo==""&&
                            (url.Host=="api.nuget.org"||url.Host=="github.com"||url.Host=="release-assets.githubusercontent.com"||url.Host=="objects.githubusercontent.com"),
                            "下载地址不在允许的发布站点中。");
                        var req=(HttpWebRequest)WebRequest.Create(url);
                        req.UserAgent="PROJECT-OASIS/"+BuildVersion;req.AllowAutoRedirect=false;
                        req.Timeout=30000;req.ReadWriteTimeout=30000;
                        using(var res=(HttpWebResponse)req.GetResponse()){
                            if((int)res.StatusCode>=300&&(int)res.StatusCode<400){
                                url=new Uri(url,res.Headers["Location"]);continue;
                            }
                            Require(res.StatusCode==HttpStatusCode.OK && res.ContentLength<64*1024*1024,"下载响应异常。");
                            using(var input=res.GetResponseStream())
                            using(var dest=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                                var b=new byte[131072];int n;
                                while((n=input.Read(b,0,b.Length))>0){
                                    Require(dest.Length+n<64*1024*1024,"下载文件超过大小限制。");
                                    dest.Write(b,0,n);
                                }
                                dest.Flush(true);
                            }
                            Require(Valid(tmp,p.Hash)&&Local(target)!="","下载校验失败，请到官网核对版本。");
                            File.Move(tmp,target);
                            return folder;
                        }
                    }
                    throw new IOException("下载重定向次数过多。");
                }catch(WebException ex){
                    string component=key=="d3d"?"Direct3D 12":key=="vise"?"VISE":"ViceHook";
                    throw new IOException(component+" · 下载失败，请检查网络，或使用官网链接。"+ex.Message);
                }
                finally{if(IsFile(tmp))File.Delete(tmp);}
            }
            internal static string PackagePath(string home,string key){
                return Join(Fetch(home,key),Packages[key].Name);
            }
            internal static object Download(string home,string key){
                string path=Fetch(home,key);
                using(Process.Start(new ProcessStartInfo(path){UseShellExecute=true})){}
                return new {message="已校验并打开下载目录。请按官方说明配置，完成后重新检测。"};
            }
            internal static bool CanPrepare(Report d){
                if(d==null || d.locked)return false;
                if(d.canBootstrap)return true;
                return ImportSource(d)&&(!d.ready||!d.portable||
                    !Has(d.pair.runner,@"plugins\vise-textures.asi")||!Has(d.pair.runner,@"D3D12\D3D12Core.dll"));
            }
            internal const string D3DCoreHash="70A6D47D335B4A15180544C01A35B84474522A369DC582D85FE057313A3AEAA0";
            internal const string D3DLicenseHash="C30B054818F141F016901BBB6260069BED3BDB0EE30BBAD52F389258EC1A50AF";
            internal static bool LocalD3D(string root) {
                // Runtime-only distributions include the binary license but
                // may omit the separate SDK source code notice.
                return Valid(Join(root,@"D3D12\D3D12Core.dll"),D3DCoreHash) &&
                    Valid(Join(root,@"D3D12\LICENSE.txt"),D3DLicenseHash);
            }
            internal static object Describe(string home,Report d,bool saved,bool busy){
                string root=d.pair.runner;
                var items=new List<object>();
                Action<string,string,string,string,bool,string> add=(key,label,status,detail,install,text)=>{
                    Package p;
                    bool pkg=Packages.TryGetValue(key,out p);
                    bool download=pkg&&status!="ready"&&status!="optional";
                    bool cached=download&&Valid(Join(home,@"Downloads\"+p.Name),p.Hash);
                    items.Add(new {key,label,status,detail,install,actionText=text,link=pkg||key=="webview"||key=="d3d",download,cached});
                };
                bool game=d.compatible,exe=d.launcherCompatible;
                add("game","游戏资源",game?"ready":d.hasGame?"blocked":"missing",game?"已匹配 1.0.2.1 和制作资源。":"选择已安装的 1.0.2.1 游戏目录，工坊不提供游戏本体。",false,"");
                add("runner",d.HostName==""?"启动器":d.HostName,exe&&d.matched?"ready":d.hasLauncher?"blocked":"missing",
                    !exe?(d.launcherIssue!=""?d.launcherIssue:"选择常用的启动器程序，自动查找对应的 VISE 和游戏目录。"):d.matched?"已关联游戏目录。"+d.launcherNote:
                    "请核对启动器设置，关闭启动器后重新检测。",false,"");
                bool d3d=Has(root,@"D3D12\D3D12Core.dll");
                add("d3d","Direct3D 12",d3d?"ready":"missing",d3d?"已检测到 Direct3D 12。":"独立试车需要 Microsoft Agility SDK 1.620.2。",false,"");
                bool textures=Has(root,@"plugins\vise-textures.asi");
                add("vise","VISE",d.hasVise&&textures&&d.streamIssue==""?"ready":d.hasVise?"blocked":"missing",
                    d.streamIssue!=""?d.streamIssue:d.hasVise&&textures?"流式加载与贴图组件已找到。":
                    "需要 0.9.0 的流式与贴图组件。使用启动器配置，勿直接覆盖已有模组。",false,"");
                var dir=Join(root,"mods");
                bool hook=Valid(Join(dir,Vice.Hook),HookHash),modern=Valid(Join(dir,Vice.Menu),MenuHash);
                bool eligible=saved&&d.ready&&d.isolated&&!d.locked;
                string reason="",inventory="",menuKey="F4";
                if(eligible)try{inventory=Vice.Inventory(d,Vice.Target(home,d),out menuKey);}
                    catch(Exception e){reason=e.Message;}
                bool usable=inventory=="installed"&&modern;
                bool canInstall=eligible&&!busy&&(inventory=="missing"||inventory=="installed"&&!modern);
                string info=usable?"按 F4 打开「新增载具」，列表随启用车辆更新。".Replace("F4",menuKey):
                    !eligible?"先确认游戏与启动器，再创建独立试车配置。":reason!=""?reason:
                    inventory=="disabled"?"请先在启动器中开启原生模组和菜单。":busy?Vice.Close:
                    hook?"升级后菜单默认跟随系统语言，保留个人设置。":"内置中英文菜单和已核验的 ViceHook，可离线安装。";
                add("hook","ViceHook",hook?"ready":"missing",hook?"0.9.1 已核验。":"工坊内置 0.9.1，随 F4 一起安装。官网下载包中的菜单不包含工坊扩展。",false,"");
                add("menu","F4 工坊菜单",usable?"ready":!eligible||reason!=""||inventory=="disabled"?"blocked":hook?"update":"missing",
                    info,canInstall,hook?"升级 F4 菜单":"安装 F4 菜单");
                add("webview","WebView2","ready","当前界面已使用 WebView2 加载。",false,"");
                bool fresh=!busy&&CanPrepare(d);
                return new {items,busy,fresh,menuKey};
            }
            internal static byte[] Embedded(string resource,string digest){
                using(var source=typeof(Profile).Assembly.GetManifestResourceStream(resource)){
                    Require(source!=null&&source.Length>0&&source.Length<=8*1024*1024,"此版本缺少内置菜单组件。");
                    using(var output=new MemoryStream()){
                        source.CopyTo(output);var bytes=output.ToArray();
                        Require(Vice.Digest(bytes)==digest,"内置组件校验失败。");return bytes;
                    }
                }
            }
            internal static Dictionary<string,byte[]> MenuFiles(){
                return new Dictionary<string,byte[]>(Same){
                    {Vice.SettingsFile,Utf8.GetBytes("[menu]\r\nlanguage=auto\r\ncheckUpdates=0\r\n\r\n[keys]\r\nopen=F4\r\n")},
                    {Vice.Menu,Embedded("VI.Menu.asi",MenuHash)},{Vice.Hook,Embedded("VI.Hook.dll",HookHash)}
                };
            }
            internal static object Install(string home,Report expected=null){
                Require(!TrialBusy(),Vice.Close);
                var d=Confirmed(home);
                if(expected!=null)Require(Unchanged(expected,d),"配置已更改，请重新检测。");
                string dir=Vice.Target(home,d),path=Join(dir,Vice.Menu),inventory=Vice.Inventory(d,dir);
                Action check=()=>{
                    Require(!TrialBusy(),Vice.Close);
                    var current=Confirmed(home);
                    Require(Unchanged(d,current)&&Same.Equals(dir,Vice.Target(home,current))&&Vice.Inventory(current,dir)==inventory,"配置已更改，请重新检测。");
                };
                // Preflight the active roster before installing or replacing
                // the plugin. SessionMenu checks again after publication.
                Action checkMenus=()=>Independent.EnsureSessionMenus(d.pair.runner,MenuContents(home,d.pair.runner));
                if(inventory=="missing"){
                    checkMenus();
                    Vice.Publish(dir,MenuFiles(),check);
                }else{
                    var menu=Embedded("VI.Menu.asi",MenuHash);
                    string previous=Valid(path,PriorWorkshopMenu)?PriorWorkshopMenu:Valid(path,PreviousMenuHash)?PreviousMenuHash:Vice.MenuHash;
                    Require(inventory=="installed"&&Valid(path,previous),"只能升级已核验的原版工坊菜单。其他版本会保留。");
                    checkMenus();
                    Folder(d.pair.runner,"WorkshopMenuBackup");
                    var backup=Join(d.pair.runner,@"WorkshopMenuBackup\"+Guid.NewGuid().ToString("N")+".bak");
                    var tmp=Join(dir,Guid.NewGuid().ToString("N")+".tmp");
                    try{
                        using(var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            output.Write(menu,0,menu.Length);output.Flush(true);
                        }
                        check();
                        Require(Valid(tmp,MenuHash)&&Valid(path,previous)&&Local(backup)!="","升级文件核验失败。");
                        File.Replace(tmp,path,backup);
                        if(!Valid(path,MenuHash)||!Valid(backup,previous)){
                            if(Valid(backup,previous)&&IsFile(path)&&!TrialBusy())File.Replace(backup,path,backup+".failed");
                            throw new IOException("升级回读失败，备份位于 "+backup);
                        }
                    }finally{if(IsFile(tmp))File.Delete(tmp);}
                }
                Require(Valid(path,MenuHash),"F4 菜单安装回读失败。");
                SessionMenu(home,d.pair.runner);
                return new {message="F4 工坊菜单已就绪。下次从车库启动后，按 F4 查看新增载具。"};
            }
        }
    }
}
