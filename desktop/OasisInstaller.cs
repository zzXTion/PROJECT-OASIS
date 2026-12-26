using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.IO.Pipes;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

namespace Workshop {
    // The application hands a verified package to a private copy of its *current*
    // executable. The command line accepts no paths, versions, URLs or commands.
    internal static class OasisInstaller {
        const string App="PROJECT OASIS.exe", Helper="OasisUpdate.exe", Flag="--oasis-install";
        const string Prefix=".oasis-update-", ChildToken="OASIS_UPDATE_STARTUP";
        static readonly string[] Files={
            "00-START-HERE.txt","README.md","README-en.md","ViceHook-LICENSE.txt","ViceHook-NOTICE.md",
            "VISE-SDK-LICENSE.txt","WebView2-LICENSE.txt","WebView2-NOTICE.txt",
            "Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2Loader.dll",App
        };
        internal static IEnumerable<string> CompanionFiles {
            get { foreach(var file in Files)if(file!=App)yield return file; }
        }
        internal static bool UpdateStartup {get{return ready!=null;}}
        static readonly string Self=Assembly.GetExecutingAssembly().Location;
        static readonly string Here=Path.GetDirectoryName(Self);
        static EventWaitHandle ready;
        static string cleanup;
        [DllImport("kernel32.dll")]
        static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe,out int id);
        [DllImport("kernel32.dll")]
        static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out int id);

        static string Text(string zh,string en){return Profile.LocalText(zh,en);}
        static void Require(bool ok){
            if(!ok)throw new InvalidDataException(Text("更新包、安装路径或程序身份不符合要求。","Unexpected package, installation path or application identity."));
        }
        static bool Same(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
        static string Hash(string path){
            using(var s=File.OpenRead(path))using(var sha=SHA256.Create())return Convert.ToBase64String(sha.ComputeHash(s));
        }
        internal static string Gate(string root){
            using(var sha=SHA256.Create())return @"Local\OasisInstall-"+BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(root.ToUpperInvariant())));
        }
        internal static void CheckFolder(string root){
            Require(root.Length>3&&root[1]==':'&&root[2]=='\\'&&root.IndexOf(':',2)<0);
            var drive=new DriveInfo(root.Substring(0,3));
            Require(drive.DriveType==DriveType.Fixed||drive.DriveType==DriveType.Removable);
            for(var d=new DirectoryInfo(root);d!=null;d=d.Parent)
                Require(d.Exists&&(d.Attributes&FileAttributes.ReparsePoint)==0);
        }
        internal static bool Regular(string path){
            try {
                Require((File.GetAttributes(path)&(FileAttributes.Directory|FileAttributes.ReparsePoint))==0);
                return true;
            }catch(FileNotFoundException){return false;}
        }
        static void CheckIdle(string root,int except){
            CheckFolder(root);
            foreach(var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(App)))using(process){
                if(process.Id==except)continue;
                try{
                    if(!Same(process.MainModule.FileName,Path.Combine(root,App)))continue;
                }catch(InvalidOperationException){continue;}
                throw new IOException(Text("请先关闭此目录中的其他 OASIS 窗口和 MCP 客户端。","Close other OASIS windows and MCP clients using this installation."));
            }
        }
        static string ReadLine(StreamReader reader){
            var line=reader.ReadLineAsync();
            if(!line.Wait(15000))throw new TimeoutException(Text("更新助手响应超时。","Update helper timed out."));
            Require(line.Result!=null);
            return line.Result;
        }
        static string Pipe(string token){return "OasisInstall-"+token;}
        static string Signal(string token){return @"Local\OasisReady-"+token;}
        static ProcessStartInfo Launch(string file){
            return new ProcessStartInfo(file){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(file)};
        }
        // Return only after the helper has authenticated, checked the archive and
        // reserved the installation. The caller may then close the main window.
        internal static void Start(string zipPath,string sha256,string version){
            Require(Same(Path.GetFileName(Self),App));
            using(var process=Process.GetCurrentProcess())CheckIdle(Here,process.Id);
            var token=Guid.NewGuid().ToString("N");
            var work=Path.Combine(Here,Prefix+token);
            Require(!Directory.Exists(work));
            Directory.CreateDirectory(work);
            var helper=Path.Combine(work,Helper);
            bool committed=false;
            try {
                CheckFolder(work);
                var zip=Path.Combine(work,"package.zip");
                File.Copy(zipPath,zip);
                File.Copy(zipPath+".json",zip+".json");
                File.Copy(Self,helper);
                var info=Launch(helper);
                info.Arguments=Flag;
                using(var server=new NamedPipeServerStream(Pipe(token),PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous))
                using(var child=Process.Start(info)){
                    var connection=server.BeginWaitForConnection(null,null);
                    if(!connection.AsyncWaitHandle.WaitOne(10000))throw new TimeoutException(Text("无法启动更新助手。","Could not start the update helper."));
                    server.EndWaitForConnection(connection);
                    int peer;
                    Require(GetNamedPipeClientProcessId(server.SafePipeHandle,out peer)&&child.Id==peer);
                    using(var writer=new StreamWriter(server){AutoFlush=true})
                    using(var reader=new StreamReader(server,Encoding.UTF8,true,1024,true)){
                        writer.WriteLine(sha256);
                        writer.WriteLine(version);
                        string response=ReadLine(reader);
                        if(response!="ready")throw new IOException(response);
                        writer.WriteLine("commit");
                        committed=true;
                    }
                }
            }finally{
                if(!committed){Tidy(work);QueueCleanup(work);}
            }
        }

        static Dictionary<string,string> Extract(string work,string sha256,string version){
            var zip=Path.Combine(work,"package.zip");
            var incoming=Path.Combine(work,"new");
            var hashes=new Dictionary<string,string>(StringComparer.Ordinal);
            // Keep the same file locked for reading throughout verification and extraction.
            Require(Regular(zip)&&Regular(zip+".json"));
            using(var input=File.OpenRead(zip)){
                OasisUpdates.VerifyDownload(zip,sha256,version);
                Require(!Directory.Exists(incoming));
                Directory.CreateDirectory(incoming);
                CheckFolder(incoming);
                using(var archive=new ZipArchive(input,ZipArchiveMode.Read)){
                    Require(archive.Entries.Count==Files.Length);
                    long total=0;
                    foreach(var name in Files){
                        var item=archive.GetEntry(name);
                        Require(item!=null&&item.FullName==name&&item.Length>0&&item.Length<=256L*1024*1024);
                        total+=item.Length;
                        Require(total<=384L*1024*1024);
                        var dest=Path.Combine(incoming,name);
                        using(var src=item.Open())using(var dst=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            var buffer=new byte[81920];
                            int read;
                            while((read=src.Read(buffer,0,buffer.Length))!=0){
                                Require(dst.Position+read<=item.Length);
                                dst.Write(buffer,0,read);
                            }
                            Require(dst.Position==item.Length);
                            dst.Flush(true);
                        }
                        hashes.Add(name,Hash(dest));
                    }
                }
            }
            var assembly=AssemblyName.GetAssemblyName(Path.Combine(incoming,App));
            Require(assembly.Name==Path.GetFileNameWithoutExtension(App)&&assembly.Version.ToString(3)==version&&
                    assembly.Version.Revision==0&&assembly.Version>Assembly.GetExecutingAssembly().GetName().Version);
            return hashes;
        }
        // Apply one flat, fixed release only. Each replacement saves the previous
        // file atomically on the same volume. Keep the originals until UI readiness.
        static void Apply(string root,string work,Dictionary<string,string> hashes,Action confirm){
            var incoming=Path.Combine(work,"new");
            var backup=Path.Combine(work,"old");
            CheckFolder(incoming);
            Require(!Directory.Exists(backup));
            Directory.CreateDirectory(backup);
            CheckFolder(backup);
            var done=new List<string>();
            try{
                foreach(var name in Files){
                    var tmp=Path.Combine(incoming,name);
                    var live=Path.Combine(root,name);
                    Require(Regular(tmp)&&Hash(tmp)==hashes[name]);
                    if(Regular(live))File.Replace(tmp,live,Path.Combine(backup,name));
                    else File.Move(tmp,live);
                    done.Add(name);
                }
                confirm();
            }catch(Exception ex){
                bool restored=true;
                done.Reverse();
                foreach(var name in done)try{
                    CheckFolder(backup);
                    var old=Path.Combine(backup,name);
                    var live=Path.Combine(root,name);
                    Require(Regular(live)&&Hash(live)==hashes[name]);
                    if(Regular(old))File.Replace(old,live,null);
                    else File.Delete(live);
                }catch{restored=false;}
                if(!restored)throw new RecoveryRequired(ex);
                throw;
            }
        }
        sealed class RecoveryRequired : IOException {
            internal RecoveryRequired(Exception reason):base(reason.Message,reason){}
        }
        static void Restart(string root,string token,bool verify){
            var info=Launch(Path.Combine(root,App));
            info.EnvironmentVariables[ChildToken]=token;
            using(var signal=new EventWaitHandle(false,EventResetMode.ManualReset,Signal(token)))
            using(var child=Process.Start(info)){
                int limit=verify?90:20;
                for(int i=0;i<limit*5&&!child.HasExited;i++)if(signal.WaitOne(200))return;
                if(!verify)return;
                if(!child.HasExited){
                    // Only request a normal close of the just-launched copy. Never
                    // kill a user process or roll files back underneath a live app.
                    child.CloseMainWindow();
                    if(!child.WaitForExit(10000)){
                        Notice(Text("启动未确认。关闭新版 OASIS 后将恢复原版。","Close the unresponsive new OASIS to restore the previous version."));
                        child.WaitForExit();
                    }
                }
                throw new IOException(Text("新版未能正常启动。","The new version did not finish starting."));
            }
        }
        static void Notice(string message){
            MessageBox.Show(message,"PROJECT OASIS",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
        static void Install(){
            var name=Path.GetFileName(Here);
            Guid id;
            Require(Same(Path.GetFileName(Self),Helper)&&name.StartsWith(Prefix,StringComparison.Ordinal)&&
                    Guid.TryParseExact(name.Substring(Prefix.Length),"N",out id));
            var token=name.Substring(Prefix.Length);
            var root=Path.GetDirectoryName(Here);
            CheckFolder(Here);
            bool locked;
            using(var guard=new EventWaitHandle(false,EventResetMode.ManualReset,Gate(root),out locked))
            using(var pipe=new NamedPipeClientStream(".",Pipe(token),PipeDirection.InOut,PipeOptions.Asynchronous)){
                pipe.Connect(5000);
                int parent;
                Require(GetNamedPipeServerProcessId(pipe.SafePipeHandle,out parent));
                using(var owner=Process.GetProcessById(parent)){
                    var app=Path.Combine(root,App);
                    Require(Same(owner.MainModule.FileName,app)&&Regular(app)&&Hash(app)==Hash(Self));
                    Dictionary<string,string> hashes;
                    using(var writer=new StreamWriter(pipe){AutoFlush=true})
                    using(var reader=new StreamReader(pipe,Encoding.UTF8,true,1024,true)){
                        try{
                            Require(locked);
                            CheckIdle(root,parent);
                            foreach(var file in Files)Regular(Path.Combine(root,file));
                            hashes=Extract(Here,ReadLine(reader),ReadLine(reader));
                        }catch(Exception ex){writer.WriteLine(ex.Message);return;}
                        writer.WriteLine("ready");
                        Require(ReadLine(reader)=="commit");
                    }
                    if(!owner.WaitForExit(45000)){
                        Tidy(Here);
                        Notice(Text("OASIS 仍在运行，已取消更新。","OASIS is still running. Update cancelled."));
                        return;
                    }
                    try{
                        CheckIdle(root,-1);
                        Apply(root,Here,hashes,()=>Restart(root,token,true));
                        Tidy(Here);
                    }catch(RecoveryRequired ex){
                        Notice(Text("未能完整恢复。旧文件保留在 ","Could not fully restore. Previous files remain in ")+Path.Combine(Here,"old")+"\n"+ex.Message);
                    }catch(Exception ex){
                        Tidy(Here);
                        Notice(Text("更新失败，已保留原版。\n","Update failed. The previous version was retained.\n")+ex.Message);
                        Restart(root,token,false);
                    }
                }
            }
        }
        static void Tidy(string work){
            // Never recursively remove a directory or follow redirected entries.
            try{
                CheckFolder(work);
                foreach(var part in new[]{"new","old"}){
                    var folder=Path.Combine(work,part);
                    if(!Directory.Exists(folder))continue;
                    CheckFolder(folder);
                    foreach(var file in Files){
                        var path=Path.Combine(folder,file);
                        if(Regular(path))File.Delete(path);
                    }
                    Directory.Delete(folder,false);
                }
                foreach(var file in new[]{"package.zip","package.zip.json"}){
                    var path=Path.Combine(work,file);
                    if(Regular(path))File.Delete(path);
                }
            }catch{}
        }
        static void QueueCleanup(string work){
            ThreadPool.QueueUserWorkItem(delegate{
                for(int i=0;i<100;i++)try{
                    CheckFolder(work);
                    string helper=Path.Combine(work,Helper);
                    if(Regular(helper))File.Delete(helper);
                    Directory.Delete(work,false);
                    return;
                }catch(IOException){Thread.Sleep(200);}catch(UnauthorizedAccessException){Thread.Sleep(200);}catch{return;}
            });
        }
        internal static bool TryRun(string[] args){
            if(Same(Path.GetFileName(Self),Helper)||(args.Length>0&&args[0]==Flag)){
                try{if(args.Length==1&&args[0]==Flag)Install();}
                catch{Environment.ExitCode=1;}
                return true;
            }
            var token=Environment.GetEnvironmentVariable(ChildToken);
            Environment.SetEnvironmentVariable(ChildToken,null);
            EventWaitHandle gate;
            if(!EventWaitHandle.TryOpenExisting(Gate(Here),out gate))return false;
            using(gate){
                Guid id;
                if(Guid.TryParseExact(token,"N",out id)&&EventWaitHandle.TryOpenExisting(Signal(token),out ready)){
                    cleanup=Path.Combine(Here,Prefix+token);
                    return false;
                }
                Environment.ExitCode=1;
                if(args.Length==0)Notice(Text("OASIS 正在更新，请稍候。","OASIS is updating. Please wait."));
                return true;
            }
        }
        internal static void Ready(){
            var signal=Interlocked.Exchange(ref ready,null);
            if(signal==null)return;
            using(signal)signal.Set();
            QueueCleanup(cleanup);
        }
    }
}
