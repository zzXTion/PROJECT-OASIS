using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    // MCP stdio has one UTF-8 JSON-RPC object per line. This process never
    // loads a WebView or chooses, opens or writes a vehicle on its own.
    internal sealed class McpStdio {
        const string Latest="2025-11-25";
        readonly object gate=new object();
        readonly ManualResetEvent connected=new ManualResetEvent(false);
        readonly StreamWriter output;
        McpLink channel;
        bool initialized,ready,closed,listed,subscribed;
        object[] tools=new object[0];
        object pending;
        string current;
        Timer timeout;
        McpStdio(StreamWriter writer){output=writer;}
        internal static void Run(){
            try{
                using(var input=Console.OpenStandardInput())
                using(var writer=new StreamWriter(Console.OpenStandardOutput(),McpLink.Utf8,8192){AutoFlush=true,NewLine="\n"}){
                    var rpc=new McpStdio(writer);
                    try{rpc.Pump(input);}
                    finally{
                        lock(rpc.gate){
                            rpc.closed=true;
                            rpc.Cancel();
                            if(rpc.channel!=null)rpc.channel.Dispose();
                        }
                    }
                }
            }catch(Exception){Environment.ExitCode=1;}
        }
        void Pump(Stream input){
            // Discard oversized lines as a unit while preserving the next frame.
            var bytes=new byte[8192];
            var line=new byte[McpLink.MaxInput];
            int n=0,got;
            while((got=input.Read(bytes,0,bytes.Length))!=0){
                for(int i=0;i<got;i++){
                    if(bytes[i]!=10){
                        if(n<line.Length)line[n++]=bytes[i];
                        else n=line.Length+1;
                        continue;
                    }
                    if(n>line.Length){lock(gate)Error(null,-32600,"Request exceeds 256 KiB");}
                    else if(n>0)Handle(line,n);
                    n=0;
                }
            }
        }
        void Send(object message){
            if(!closed)output.WriteLine(McpLink.Json().Serialize(message));
        }
        void Result(object id,object result){Send(new {jsonrpc="2.0",id,result});}
        void Error(object id,int code,string message){Send(new {jsonrpc="2.0",id,error=new {code,message}});}
        void ToolError(object id,string text){Result(id,new {content=new[]{new {type="text",text}},isError=true});}
        static bool RequestId(object id){
            return id is int||id is long||id is string;
        }
        void Handle(byte[] bytes,int count){
            Map request;
            try{request=McpLink.Json().DeserializeObject(McpLink.Utf8.GetString(bytes,0,count)) as Map;}
            catch(Exception){lock(gate)Error(null,-32700,"Parse error");return;}
            var id=McpLink.Get(request,"id");
            var method=McpLink.Get(request,"method") as string;
            var fields=McpLink.Get(request,"params") as Map;
            // A client often lists tools immediately on startup. Allow the
            // parallel pipe handshake to finish without holding the RPC lock.
            if(method=="tools/list"&&ready)connected.WaitOne(500);
            lock(gate){
                if(request==null||McpLink.Get(request,"jsonrpc") as string!="2.0"||String.IsNullOrEmpty(method)||
                   (request.ContainsKey("id")&&!RequestId(id))){
                    Error(null,-32600,"Invalid request");return;
                }
                if(id==null){
                    if(method=="notifications/initialized"&&initialized)ready=true;
                    if(method=="notifications/cancelled"&&pending!=null&&pending.Equals(McpLink.Get(fields,"requestId")))Cancel();
                    return;
                }
                if(id.Equals(pending)){Error(null,-32600,"Request ID is already active");return;}
                if(request.ContainsKey("params")&&fields==null){Error(id,-32602,"Expected object params");return;}
                if(method=="ping"){Result(id,new {});return;}
                if(method=="initialize"){
                    if(initialized){Error(id,-32600,"Already initialized");return;}
                    string version=McpLink.Get(fields,"protocolVersion") as string;
                    if(String.IsNullOrEmpty(version)){Error(id,-32602,"Expected protocolVersion");return;}
                    if(version!="2024-11-05"&&version!="2025-03-26"&&version!="2025-06-18")version=Latest;
                    initialized=true;
                    Result(id,new {
                        protocolVersion=version,capabilities=new {tools=new {listChanged=true}},
                        serverInfo=new {name="project-vishva",title="PROJECT OASIS",version=Assembly.GetExecutingAssembly().GetName().Version.ToString(3)},
                        instructions="Use the desktop editor from the same executable. Open a project and enable MCP there. Read the current project before editing. Run one tool at a time. The user controls installation."
                    });
                    Task.Run((Func<Task>)MonitorEditor);
                    return;
                }
                if(!ready){Error(id,-32002,"Initialize the MCP session first");return;}
                if(method=="tools/list"){
                    if(McpLink.Get(fields,"cursor")!=null){Error(id,-32602,"Invalid cursor");return;}
                    subscribed=true;
                    listed=channel!=null;
                    Result(id,new {tools});return;
                }
                if(method!="tools/call"){Error(id,-32601,"Method not found");return;}
                if(channel==null){ToolError(id,"No editor connected. Open PROJECT OASIS and enable MCP for this project.");return;}
                if(!listed){ToolError(id,"The editor session changed. Refresh tools/list and inspect the current project first.");return;}
                var name=McpLink.Get(fields,"name") as string;
                if(name==null||!Array.Exists(tools,t=>String.Equals(McpLink.Get(t as Map,"name") as string,name,StringComparison.Ordinal))){
                    Error(id,-32602,"Unknown tool");return;
                }
                var arguments=fields.ContainsKey("arguments")?fields["arguments"] as Map:new Map();
                if(arguments==null){Error(id,-32602,"Tool arguments must be an object");return;}
                if(pending!=null){ToolError(id,"Another tool is active. Wait for it to finish.");return;}
                var token=Guid.NewGuid().ToString("N");
                var message=McpLink.Json().Serialize(new {id=token,name,arguments});
                if(McpLink.Utf8.GetByteCount(message)>2*McpLink.MaxInput){Error(id,-32602,"Tool arguments too large");return;}
                if(!channel.Send(message)){ToolError(id,"Connection lost. Check the project before retrying.");return;}
                current=token;
                pending=id;
                timeout=new Timer(_=>{
                    lock(gate){
                        if(token!=current||closed)return;
                        Cancel();
                        try{ToolError(id,"Editor timed out. Check the project before retrying.");}catch(IOException){}
                    }
                },null,180000,Timeout.Infinite);
            }
        }
        void Clear(){
            if(timeout!=null)timeout.Dispose();
            timeout=null;pending=null;current=null;
        }
        void Cancel(){
            if(channel!=null&&current!=null)channel.Send(McpLink.Json().Serialize(new {cancel=current}));
            Clear();
        }
        void Catalog(object[] next){
            tools=next;
            listed=false;
            if(ready&&subscribed)Send(new {jsonrpc="2.0",method="notifications/tools/list_changed"});
        }
        async Task MonitorEditor(){
            while(true){
                lock(gate){if(closed)return;}
                try{
                    using(var pipe=McpLink.Client()){
                        pipe.Connect(0);
                        using(var link=new McpLink(pipe)){
                            while(true){
                                var packet=await link.Receive(McpLink.MaxMessage).ConfigureAwait(false);
                                lock(gate){
                                    if(closed)return;
                                    var next=McpLink.Get(packet,"tools") as object[];
                                    if(next!=null){
                                        channel=link;
                                        Catalog(next);
                                        connected.Set();
                                    }else if(pending!=null&&McpLink.Get(packet,"id") as string==current){
                                        var id=pending;
                                        Clear();
                                        Result(id,new {content=packet["content"],isError=packet["isError"]});
                                    }
                                }
                            }
                        }
                    }
                }catch(Exception e){
                    if(e is OutOfMemoryException)throw;
                    // An editor may be closed and reopened without restarting
                    // the AI. Never replay an outstanding edit on reconnect.
                }
                lock(gate){
                    if(closed)return;
                    if(channel!=null){
                        channel=null;
                        connected.Reset();
                        try{
                            if(pending!=null)ToolError(pending,"Disconnected. Inspect the project before retrying.");
                            Clear();
                            Catalog(new object[0]);
                        }catch(IOException){return;}
                    }
                }
                await Task.Delay(350).ConfigureAwait(false);
            }
        }
    }
}
