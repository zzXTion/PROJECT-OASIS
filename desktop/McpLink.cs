using System;
using System.IO;
using System.IO.Pipes;
using System.Diagnostics;
using System.Collections;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    // Only the separate --mcp process speaks to the external client. The embedded
    // page receives a typed tool request, never an RPC method, script or path.
    internal sealed class McpLink : IDisposable {
        internal const int MaxInput=256*1024,MaxMessage=4*1024*1024;
        internal static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
        internal static readonly string Command=Process.GetCurrentProcess().MainModule.FileName;
        static readonly SecurityIdentifier Sid=WindowsIdentity.GetCurrent().User;
        static readonly string Name=Endpoint();
        static string Endpoint(){
            using(var sha=SHA256.Create()){
                var seed=Sid.Value+"#"+Process.GetCurrentProcess().SessionId+"#"+Command.ToUpperInvariant();
                return "Vishva.MCP.v1."+BitConverter.ToString(sha.ComputeHash(Utf8.GetBytes(seed))).Replace("-","");
            }
        }
        internal static JavaScriptSerializer Json(){
            return new JavaScriptSerializer{MaxJsonLength=MaxMessage,RecursionLimit=36};
        }
        internal static object Get(Map data,string key){
            object value;
            return data!=null&&data.TryGetValue(key,out value)?value:null;
        }
        internal static NamedPipeServerStream Listen(){
            var acl=new PipeSecurity();
            acl.SetAccessRuleProtection(true,false);
            acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),
                PipeAccessRights.FullControl,AccessControlType.Deny));
            acl.AddAccessRule(new PipeAccessRule(Sid,PipeAccessRights.FullControl,AccessControlType.Allow));
            return new NamedPipeServerStream(Name,PipeDirection.InOut,1,PipeTransmissionMode.Message,
                PipeOptions.Asynchronous,65536,65536,acl);
        }
        internal static NamedPipeClientStream Client(){
            return new NamedPipeClientStream(".",Name,PipeDirection.InOut,
                PipeOptions.Asynchronous,TokenImpersonationLevel.Identification);
        }
        [DllImport("kernel32.dll")] static extern bool GetNamedPipeClientProcessId(SafePipeHandle h,out int id);
        [DllImport("kernel32.dll")] static extern bool GetNamedPipeServerProcessId(SafePipeHandle h,out int id);
        internal static void VerifyPeer(PipeStream pipe){
            int id;
            if(!(pipe is NamedPipeServerStream?GetNamedPipeClientProcessId(pipe.SafePipeHandle,out id)
                :GetNamedPipeServerProcessId(pipe.SafePipeHandle,out id)))throw new IOException("Missing MCP peer");
            using(var process=Process.GetProcessById(id)){
                if(!String.Equals(Command,process.MainModule.FileName,StringComparison.OrdinalIgnoreCase))
                    throw new IOException("MCP client and editor must use the same executable");
            }
        }

        // The single writer keeps message boundaries and ordering. A stopped
        // reader cannot stall the UI, consume unlimited memory or queue edits.
        readonly PipeStream pipe;
        readonly BlockingCollection<string> queue=new BlockingCollection<string>(6);
        internal McpLink(PipeStream connection){
            pipe=connection;
            VerifyPeer(pipe);
            pipe.ReadMode=PipeTransmissionMode.Message;
            Task.Run((Func<Task>)WriteLoop);
        }
        async Task WriteLoop(){
            try{
                foreach(string value in queue.GetConsumingEnumerable()){
                    var data=Utf8.GetBytes(value);
                    if(data.Length>MaxMessage)break;
                    await pipe.WriteAsync(data,0,data.Length).ConfigureAwait(false);
                }
            }catch(IOException){}catch(InvalidOperationException){}
            finally{Dispose();}
        }
        internal bool Send(string json){
            try{if(queue.TryAdd(json))return true;}catch(InvalidOperationException){}
            Dispose();
            return false;
        }
        internal async Task<Map> Receive(int limit){
            byte[] buffer=new byte[8192];
            using(var value=new MemoryStream()){
                do{
                    int count=await pipe.ReadAsync(buffer,0,buffer.Length).ConfigureAwait(false);
                    if(count==0||value.Length+count>limit)throw new IOException("MCP connection closed or message too large");
                    value.Write(buffer,0,count);
                }while(!pipe.IsMessageComplete);
                return Json().DeserializeObject(Utf8.GetString(value.GetBuffer(),0,(int)value.Length)) as Map;
            }
        }
        public void Dispose(){
            if(!queue.IsAddingCompleted)queue.CompleteAdding();
            pipe.Dispose();
        }
    }

    // Delivery is marshalled to the WebView UI thread. Disconnect may arrive
    // first while the user is switching editors or a large build is running.
    internal sealed class McpFrame {
        internal readonly string Json;
        internal volatile bool Revoked;
        internal McpFrame(object packet){Json=McpLink.Json().Serialize(packet);}
    }
    internal sealed class McpHost : IDisposable {
        readonly object gate=new object();
        readonly Action<McpFrame> post;
        McpFrame queued;
        NamedPipeServerStream listener;
        McpLink channel;
        string catalog,pending;
        HashSet<string> names;
        internal McpHost(Action<McpFrame> toPage){post=toPage;}
        internal object Enable(Map args){
            var tools=McpLink.Get(args,"tools") as IList;
            var next=new HashSet<string>(StringComparer.Ordinal);
            if(tools==null||tools.Count==0||tools.Count>256)throw new InvalidOperationException("Invalid MCP tool list.");
            foreach(var item in tools){
                var tool=item as Map;
                var name=McpLink.Get(tool,"name") as string;
                var input=McpLink.Get(tool,"inputSchema") as Map;
                if(String.IsNullOrEmpty(name)||!System.Text.RegularExpressions.Regex.IsMatch(name,@"\A[A-Za-z0-9_.-]{1,128}\z")
                    ||!next.Add(name)||McpLink.Get(input,"type") as string!="object")
                    throw new InvalidOperationException("Invalid MCP tool definition.");
            }
            var raw=McpLink.Json().Serialize(new {tools});
            if(McpLink.Utf8.GetByteCount(raw)>McpLink.MaxMessage)throw new InvalidOperationException("MCP tool list is too large.");
            lock(gate){
                if(listener==null){
                    try{listener=McpLink.Listen();}
                    catch(IOException){throw new InvalidOperationException("MCP is already enabled in another PROJECT OASIS window.");}
                    var first=listener;
                    Task.Run(()=>Listen(first));
                }
                names=next;
                if(catalog!=raw&&channel!=null)channel.Send(raw);
                catalog=raw;
            }
            return new {command=McpLink.Command};
        }
        async Task Listen(NamedPipeServerStream pipe){
            while(true){
                try{
                    await pipe.WaitForConnectionAsync().ConfigureAwait(false);
                    var current=new McpLink(pipe);
                    lock(gate){
                        if(pipe!=listener){current.Dispose();return;}
                        channel=current;
                        current.Send(catalog);
                    }
                    while(true){
                        var request=await current.Receive(McpLink.MaxInput*2).ConfigureAwait(false);
                        lock(gate){
                            if(channel!=current)return;
                            var cancel=McpLink.Get(request,"cancel") as string;
                            if(cancel!=null){
                                if(cancel==pending)Cancel();
                                continue;
                            }
                            var id=McpLink.Get(request,"id") as string;
                            var name=McpLink.Get(request,"name") as string;
                            var arguments=McpLink.Get(request,"arguments") as Map;
                            if(id==null||id.Length!=32||pending!=null||!names.Contains(name)||arguments==null)
                                throw new IOException("Invalid MCP request.");
                            pending=id;
                            queued=new McpFrame(new {mcp=new {id,name,arguments}});
                            post(queued);
                        }
                    }
                }catch(Exception e){
                    if(e is OutOfMemoryException)throw;
                    // Disconnects, WebView teardown and failed peer checks must
                    // never deliver a pending edit to a different connection.
                }
                lock(gate){
                    if(pipe!=listener)return;
                    Reset();
                    try{listener=pipe=McpLink.Listen();}
                    catch(IOException){return;}
                }
            }
        }
        internal bool Finish(Map args){
            var id=McpLink.Get(args,"id") as string;
            lock(gate){
                if(channel==null||pending==null||pending!=id)return false;
                var content=McpLink.Get(args,"content") as IList;
                var error=true.Equals(McpLink.Get(args,"isError"));
                if(content==null)throw new InvalidOperationException("Missing MCP content.");
                var result=McpLink.Json().Serialize(new {id,content,isError=error});
                pending=null;queued=null;
                return channel.Send(result);
            }
        }
        void Cancel(){
            string id=pending;
            if(queued!=null)queued.Revoked=true;
            pending=null;queued=null;
            if(id!=null)post(new McpFrame(new {mcpCancel=new {id}}));
        }
        void Reset(){
            if(channel!=null)channel.Dispose();
            if(listener!=null)listener.Dispose();
            listener=null;channel=null;
            Cancel();
        }
        public void Dispose(){lock(gate){Reset();}}
    }
}
