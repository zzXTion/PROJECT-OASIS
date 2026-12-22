using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace Workshop {
    // Only signed metadata can authorize a download. The WebView never supplies
    // a URL, a filename, a hash or a key. The installer checks the copy again.
    internal sealed class OasisUpdates {
        const string PublicKey="BgIAAACkAABSU0ExAAwAAAEAAQBBYxSibRUY+7Nid7bvnOo5XybWP80zWsudK913N+MzbELYtgIPR3mlvk8iMksRLP4H03oSb93DQ+bgWnAGpgp37vm+iuo2gnXE5HqqR0W01Ajl0hNLzR4HHE5AlwoyuUkYvg+GoYiN/EIzh/V3cKcNN+UlcY8K1hyuW6sNAOgHm1kEna26UZvIr3AWoE0eHTo3q1lHnyqluP1fD8kXCsO/0S4EHZfy0J/Ih2qiwfBDnxDepNfFRNP+l9mMm4iFnQNjtLLtBVx1yCZpHpsDRak1ep7RJaDoNuHt5qD+tpmZ5GIkl32vjNFbyPbkN77Lvn0tgaQtJpU7V7RNLHbFCmsK9QeYEwjbfWGrb6YGHAFRlbEhpl6Pp9rdUnGTJfa6kL6JDyouBQNYbFUdztHbO/lZNkjN4y6gEw9y3YGJ2grJObI8s4wIS7ayq/nVAcVKxI9EGW5+qVj6Qj4LnGZgnac8gSnkBwFl+eWV42Ebf9xQW+7X+W85JeT/NYaLb1WGe90=";
        const string Root="https://github.com/zzXTion/PROJECT-OASIS/releases/";
        const string Manifest=Root+"latest/download/oasis-update.json";
        const int MaxManifest=65536, MaxPackage=256*1024*1024;
        static readonly Version Installed=new Version(Assembly.GetExecutingAssembly().GetName().Version.ToString(3));
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
        readonly string folder;
        readonly object gate=new object();
        readonly Func<string,Stream,int,Action<int>,bool> fetch;
        internal string Sha256 { get; private set; }
        internal OasisUpdates(string home):this(home,Fetch){}
        internal OasisUpdates(string home,Func<string,Stream,int,Action<int>,bool> fetch){
            folder=Path.Combine(home,"Updates");this.fetch=fetch;
        }

        sealed class Release {
            internal string Version, Hash, Notes, NotesEn, Date;
            internal int Size;
            internal byte[] Certificate;
            internal bool Newer {get{return new Version(Version)>Installed;}}
            internal string Url {get{return Root+"download/v"+Version+"/PROJECT-OASIS-"+Version+"-Windows-x64.zip";}}
            internal object Info(){
                return new {state=Newer?"available":"current",version=Version,size=Size,notes=Notes,notesEn=NotesEn,date=Date};
            }
        }
        static InvalidDataException Invalid(){
            return new InvalidDataException(Profile.LocalText("更新的签名、版本或文件校验未通过。","The update failed signature, version or file verification."));
        }
        static string Field(Dictionary<string,object> fields,string key){
            object value;
            if(!fields.TryGetValue(key,out value)||!(value is string))throw Invalid();
            return (string)value;
        }
        static Release Verify(byte[] bytes){
            if(bytes==null||bytes.Length==0||bytes.Length>MaxManifest)throw Invalid();
            try{
                var json=new JavaScriptSerializer{MaxJsonLength=MaxManifest,RecursionLimit=4};
                var envelope=json.Deserialize<Dictionary<string,object>>(Utf8.GetString(bytes));
                if(envelope.Count!=2)throw Invalid();
                var body=Convert.FromBase64String(Field(envelope,"payload"));
                var signature=Convert.FromBase64String(Field(envelope,"signature"));
                using(var rsa=new RSACryptoServiceProvider(new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})){
                    rsa.ImportCspBlob(Convert.FromBase64String(PublicKey));
                    if(!rsa.PublicOnly||rsa.KeySize!=3072||!rsa.VerifyData(body,"SHA256",signature))throw Invalid();
                }
                var fields=json.Deserialize<Dictionary<string,object>>(Utf8.GetString(body));
                if(Field(fields,"format")!="project-oasis/stable/windows-x64/1"||!(fields["size"] is int))throw Invalid();
                var r=new Release{Version=Field(fields,"version"),Hash=Field(fields,"sha256"),Size=(int)fields["size"],
                    Notes=Field(fields,"notes"),NotesEn=Field(fields,"notesEn"),Date=Field(fields,"date"),Certificate=bytes};
                DateTime date;
                if(r.Size<=0||r.Size>MaxPackage||!Regex.IsMatch(r.Hash,@"\A[A-F0-9]{64}\z")||
                   !Regex.IsMatch(r.Version,@"\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z")||
                   !DateTime.TryParseExact(r.Date,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out date)||
                   String.IsNullOrWhiteSpace(r.Notes)||String.IsNullOrWhiteSpace(r.NotesEn)||
                   r.Notes.Length>6000||r.NotesEn.Length>6000)throw Invalid();
                var v=new Version(r.Version);
                if(v.ToString(3)!=r.Version||v.Major>65534||v.Minor>65534||v.Build>65534)throw Invalid();
                return r;
            }catch(InvalidDataException){throw;}
            catch(Exception){throw Invalid();}
        }
        static byte[] ReadCertificate(string path){
            using(var source=File.OpenRead(path)){
                if(source.Length<=0||source.Length>MaxManifest)throw Invalid();
                using(var reader=new BinaryReader(source))return reader.ReadBytes((int)source.Length);
            }
        }
        static void VerifyFile(string path,Release r){
            using(var file=File.OpenRead(path))
            using(var sha=SHA256.Create()){
                if(file.Length!=r.Size||BitConverter.ToString(sha.ComputeHash(file)).Replace("-","")!=r.Hash)throw Invalid();
            }
        }
        internal static void VerifyDownload(string zipPath,string sha256,string version){
            var r=Verify(ReadCertificate(zipPath+".json"));
            if(!r.Newer||r.Version!=version||r.Hash!=sha256)throw Invalid();
            VerifyFile(zipPath,r);
        }
        internal static bool Allowed(Uri url){
            return url.IsAbsoluteUri&&url.Scheme=="https"&&url.IsDefaultPort&&url.UserInfo==""&&url.Fragment==""&&
                (url.AbsoluteUri.StartsWith(Root,StringComparison.Ordinal)||
                 url.Host=="release-assets.githubusercontent.com"||url.Host=="objects.githubusercontent.com");
        }
        // Bound each request as well as the entire redirect chain. The manifest
        // can be absent until the first release with the required asset exists.
        static bool Fetch(string address,Stream output,int limit,Action<int> progress){
            if((int)ServicePointManager.SecurityProtocol!=0&&(ServicePointManager.SecurityProtocol&SecurityProtocolType.Tls12)==0)
                ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            bool manifest=address==Manifest;
            var url=new Uri(address);
            var elapsed=System.Diagnostics.Stopwatch.StartNew();
            for(int hop=0;hop<=4;hop++){
                if(!Allowed(url))throw Invalid();
                int remaining=(manifest?18000:300000)-(int)elapsed.ElapsedMilliseconds;
                if(remaining<=0)throw new TimeoutException();
                var req=(HttpWebRequest)WebRequest.Create(url);
                req.UserAgent="PROJECT-OASIS/"+Installed;
                req.AllowAutoRedirect=false;
                req.Timeout=req.ReadWriteTimeout=Math.Min(remaining,30000);
                req.CachePolicy=new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
                using(var timer=new Timer(_=>req.Abort(),null,remaining,Timeout.Infinite)){
                    HttpWebResponse res;
                    try{res=(HttpWebResponse)req.GetResponse();}
                    catch(WebException ex){
                        using(var err=ex.Response as HttpWebResponse){
                            if(manifest&&err!=null&&err.StatusCode==HttpStatusCode.NotFound&&url.Host=="github.com")return false;
                            throw;
                        }
                    }
                    using(res){
                        int code=(int)res.StatusCode;
                        if(code==301||code==302||code==303||code==307||code==308){
                            url=new Uri(url,res.Headers["Location"]);continue;
                        }
                        if(code!=200||res.ContentLength>limit)throw Invalid();
                        using(var input=res.GetResponseStream()){
                            byte[] buffer=new byte[65536];
                            int n,total=0,last=0;
                            while((n=input.Read(buffer,0,buffer.Length))>0){
                                total+=n;if(total>limit)throw Invalid();
                                output.Write(buffer,0,n);
                                int percent=(int)(99L*total/limit);
                                if(progress!=null&&percent>last){last=percent;progress(percent);}
                            }
                            if(!manifest&&total!=limit)throw Invalid();
                            return true;
                        }
                    }
                }
            }
            throw Invalid();
        }
        void EnsureFolder(){
            Directory.CreateDirectory(folder);
            if((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)throw Invalid();
        }
        string Cache {get{return Path.Combine(folder,"latest.json");}}
        string State {get{return Path.Combine(folder,"last-check.txt");}}
        void Save(string path,byte[] data){
            var tmp=Path.Combine(folder,Guid.NewGuid().ToString("N")+".tmp");
            try{
                using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))stream.Write(data,0,data.Length);
                if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
            }finally{if(File.Exists(tmp))File.Delete(tmp);}
        }
        Release Latest(){
            using(var ms=new MemoryStream()){
                if(!fetch(Manifest,ms,MaxManifest,null))return null;
                var next=Verify(ms.ToArray());
                Release old=null;
                try{if(File.Exists(Cache))old=Verify(ReadCertificate(Cache));}catch(InvalidDataException){}
                if(old!=null&&(new Version(next.Version)<new Version(old.Version)||
                    (next.Version==old.Version&&next.Hash!=old.Hash)))throw Invalid();
                Save(Cache,next.Certificate);
                return next;
            }
        }
        internal object Check(bool manual){
            lock(gate){
                try{
                    EnsureFolder();
                    var age=DateTime.UtcNow-File.GetLastWriteTimeUtc(State);
                    if(!manual&&age>=TimeSpan.Zero&&age<TimeSpan.FromHours(24)&&new FileInfo(State).Length<=16){
                        string status=File.ReadAllText(State);
                        if(status=="ok")return Verify(ReadCertificate(Cache)).Info();
                        if(status=="empty"||status=="unavailable")return new {state=status};
                    }
                    var next=Latest();
                    Save(State,Utf8.GetBytes(next==null?"empty":"ok"));
                    if(next==null)return new {state="empty"};
                    return next.Info();
                }catch(Exception){
                    try{EnsureFolder();Save(State,Utf8.GetBytes("unavailable"));}catch{}
                    return new {state="unavailable"};
                }
            }
        }
        internal string Download(string version,Action<int> progress){
            lock(gate){
                Sha256=null;
                var path=Path.Combine(folder,Guid.NewGuid().ToString("N")+".zip");
                try{
                    EnsureFolder();
                    // A cached card cannot authorize a removed or superseded build.
                    var next=Latest();
                    if(next==null||!next.Newer||next.Version!=version)
                        throw new InvalidDataException(Profile.LocalText("可用版本已改变，请重新检查更新。","The available release changed. Check for updates again."));
                    using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        if(!fetch(next.Url,stream,next.Size,progress))throw Invalid();
                        stream.Flush(true);
                    }
                    VerifyFile(path,next);
                    using(var stream=new FileStream(path+".json",FileMode.CreateNew,FileAccess.Write,FileShare.None))
                        stream.Write(next.Certificate,0,next.Certificate.Length);
                    if(progress!=null)progress(100);
                    Sha256=next.Hash;
                    return path;
                }catch(Exception ex){
                    try{File.Delete(path);File.Delete(path+".json");}catch{}
                    if(ex is InvalidDataException)throw;
                    throw new IOException(Profile.LocalText("下载更新失败，请检查网络和可用空间后重试。","Update download failed. Check your connection and free space, then retry."));
                }
            }
        }
    }
}
