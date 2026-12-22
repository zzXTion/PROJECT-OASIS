using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    // A single local user request. No credentials in project data, settings,
    // URLs, logs or error responses. The model can return text only.
    internal static class AiChat {
        const int TimeoutMs=120000, Limit=2*1024*1024;
        static readonly object Gate=new object();
        static Session active;

        internal static async Task<object> Send(Map args) {
            var job=new Session(args);
            lock(Gate) {
                if(active!=null)throw job.Fail("请等待当前回复或先停止生成","Wait for the current reply or cancel it.");
                active=job;
            }
            try {
                return await Task.Run(()=>job.Run(args)).ConfigureAwait(false);
            } finally {
                lock(Gate)active=null;
                job.Stop.Dispose();
            }
        }
        internal static object Cancel() {
            lock(Gate) {
                if(active==null)return false;
                active.Cancelled=true;
                active.Stop.Cancel();
                return true;
            }
        }

        static string Read(Map map,string name) {
            object value;
            return map!=null&&map.TryGetValue(name,out value)?(value as string??""):"";
        }
        static IList List(Map map,string name) {
            object value;
            return map!=null&&map.TryGetValue(name,out value)?value as IList:null;
        }
        static Map Child(Map map,string name) {
            object value;
            return map!=null&&map.TryGetValue(name,out value)?value as Map:null;
        }
        static Map First(Map map,string name) {
            var list=List(map,name);
            return list!=null&&list.Count>0?list[0] as Map:null;
        }
        sealed class ChatError : Exception {
            internal ChatError(string message):base(message){}
        }
        internal sealed class Session {
            internal readonly CancellationTokenSource Stop=new CancellationTokenSource();
            internal volatile bool Cancelled;
            readonly bool zh;
            readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=Limit,RecursionLimit=40};
            internal Session(Map args) {
                string language=Read(args,"language");
                if(language=="")language=CultureInfo.CurrentUICulture.Name;
                zh=language.StartsWith("zh",StringComparison.OrdinalIgnoreCase);
            }
            internal Exception Fail(string cn,string en) {
                return new ChatError(zh?cn+"。":en);
            }
            Exception Status(int status) {
                if(status>=300&&status<400)return Fail("接口要求重定向，请直接填写最终地址","Redirect refused. Enter the final endpoint.");
                if(status==401||status==403)return Fail("请检查该服务的密钥和模型权限","Check the API key and model access.");
                if(status==429||status==402)return Fail("请检查可用额度或稍后重试","Check your quota or try again later.");
                if(status==400||status==404||status==422)return Fail("请检查模型名称、接口和对话长度","Check the model ID, endpoint and conversation length.");
                return Fail("服务请求失败，状态码 "+status,"AI request failed (HTTP "+status+").");
            }
            static bool Local(Uri uri) {
                IPAddress address;
                return uri.Host=="localhost"||IPAddress.TryParse(uri.DnsSafeHost,out address)&&IPAddress.IsLoopback(address);
            }
            internal Uri Address(string provider,string endpoint,string model) {
                // Never redirect the key from a selected preset to a custom host.
                if(provider!="compatible"&&endpoint!="")throw Fail("请清空预设服务的自定义地址","Clear the custom endpoint when using a preset.");
                switch(provider) {
                    case "openai":return new Uri("https://api.openai.com/v1/responses");
                    case "xai":return new Uri("https://api.grok.com/v1/responses");
                    case "deepseek":return new Uri("https://api.deepseek.com/chat/completions");
                    case "anthropic":return new Uri("https://api.anthropic.com/v1/messages");
                    case "gemini":
                        if(!System.Text.RegularExpressions.Regex.IsMatch(model,@"\A[A-Za-z0-9][A-Za-z0-9_.-]*\z"))
                            throw Fail("请填写有效的模型名称","Enter a valid model ID.");
                        return new Uri("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent");
                    case "compatible":
                        Uri uri;
                        if(endpoint.Length>2048||!Uri.TryCreate(endpoint,UriKind.Absolute,out uri)||
                            !(uri.Scheme=="https"||uri.Scheme=="http"&&Local(uri))||uri.UserInfo!=""||
                            uri.Query!=""||uri.Fragment!=""||endpoint.IndexOf('\\')>=0)
                            throw Fail("请输入完整的 HTTPS 接口地址，只有本机可使用 HTTP。地址中不能包含凭据、查询参数或片段","Enter an HTTPS endpoint without credentials, query or fragment. HTTP requires loopback.");
                        return uri;
                    default:throw Fail("请选择支持的服务","Select a supported provider.");
                }
            }
            // Accept only the one-shot PNG produced by viewer.thumbnail().
            // A model-supplied URL must never cause another network request.
            string Thumbnail(string image) {
                const string prefix="data:image/png;base64,";
                if(image.Length<=640000&&image.StartsWith(prefix,StringComparison.Ordinal)) {
                    string data=image.Substring(prefix.Length);
                    try {
                        var png=Convert.FromBase64String(data);
                        // PNG signature, IHDR with 480 x 270 dimensions, then IEND.
                        if(png.Length>=57&&Convert.ToBase64String(png,0,24)=="iVBORw0KGgoAAAANSUhEUgAAAeAAAAEO"&&
                           Convert.ToBase64String(png,png.Length-12,12)=="AAAAAElFTkSuQmCC"&&
                           Convert.ToBase64String(png)==data)return data;
                    } catch(FormatException){}
                }
                throw Fail("请重新获取当前视图或取消附图","Refresh the current view or turn off the image attachment.");
            }
            object VisualTurn(string provider,string text,string image) {
                string png=Thumbnail(image);
                switch(provider) {
                    case "gemini":
                        return new {role="user",parts=new object[]{new {inlineData=new {mimeType="image/png",data=png}},new {text}}};
                    case "anthropic":
                        return new {role="user",content=new object[]{
                            new {type="image",source=new {type="base64",media_type="image/png",data=png}},new {type="text",text}}};
                    case "openai":
                    case "xai":
                        return new {role="user",content=new object[]{new {type="input_image",image_url=image},new {type="input_text",text}}};
                    default:
                        return new {role="user",content=new object[]{new {type="image_url",image_url=new {url=image}},new {type="text",text}}};
                }
            }
            internal byte[] Body(string provider,string model,string system,IList messages,string image="") {
                if(messages==null||messages.Count<1||messages.Count>100||Read(messages[messages.Count-1] as Map,"role")!="user")
                    throw Fail("请检查对话记录","Check the conversation history.");
                var turns=new List<object>();
                if(provider!="anthropic"&&provider!="gemini"&&system!="")
                    turns.Add(new {role="system",content=system});
                for(int i=0;i<messages.Count;i++) {
                    var message=messages[i] as Map;
                    string role=Read(message,"role"),content=Read(message,"content");
                    if((role!="user"&&role!="assistant")||String.IsNullOrWhiteSpace(content))
                        throw Fail("请检查对话记录","Check the conversation history.");
                    if(i==messages.Count-1&&image!="")turns.Add(VisualTurn(provider,content,image));
                    else if(provider=="gemini")turns.Add(new {role=role=="assistant"?"model":"user",parts=new[]{new {text=content}}});
                    else turns.Add(new {role,content});
                }
                object payload;
                switch(provider) {
                    case "anthropic":payload=new {model,system,max_tokens=8192,messages=turns};break;
                    case "openai":
                    case "xai":payload=new {model,input=turns,store=false,max_output_tokens=8192};break;
                    case "gemini":
                        payload=new {systemInstruction=new {parts=new[]{new {text=system}}},contents=turns,
                            generationConfig=new {maxOutputTokens=8192}};
                        break;
                    default:payload=new {model,messages=turns,stream=false};break;
                }
                byte[] data=Encoding.UTF8.GetBytes(json.Serialize(payload));
                if(data.Length>Limit)throw Fail("对话过长，请新建对话","Conversation too long. Start a new chat.");
                return data;
            }
            internal static void Authenticate(HttpWebRequest req,string provider,string key) {
                if(provider=="anthropic") {
                    req.Headers["anthropic-version"]="2026-10-21";
                    req.Headers["x-api-key"]=key;
                } else if(provider=="gemini")req.Headers["x-goog-api-key"]=key;
                else if(key!="")req.Headers["Authorization"]="Bearer "+key;
            }

            // Ignore reasoning blocks, tool calls and alternate candidates.
            static void Append(StringBuilder text,IList parts,string type) {
                if(parts==null)return;
                foreach(object raw in parts) {
                    var part=raw as Map;
                    object thought;
                    if(part==null||Read(part,"type")!=type||
                        (part.TryGetValue("thought",out thought)&&Object.Equals(thought,true)))continue;
                    text.Append(Read(part,"text"));
                }
            }
            internal string Extract(string provider,string raw) {
                Map result;
                try {result=json.DeserializeObject(raw) as Map;}
                catch(Exception){throw Fail("接口未返回有效的 JSON","The endpoint did not return valid JSON.");}
                var text=new StringBuilder();
                bool truncated=false;
                switch(provider) {
                    case "openai":
                    case "xai":
                        string state=Read(result,"status");
                        truncated=state!=""&&state!="completed";
                        var output=List(result,"output");
                        if(output!=null)foreach(object item in output) {
                            var message=item as Map;
                            if(Read(message,"type")=="message"&&Read(message,"role")=="assistant")
                                Append(text,List(message,"content"),"output_text");
                        }
                        break;
                    case "anthropic":
                        truncated=Read(result,"stop_reason")=="max_tokens";
                        Append(text,List(result,"content"),"text");
                        break;
                    case "gemini":
                        var candidate=First(result,"candidates");
                        string reason=Read(candidate,"finishReason");
                        truncated=reason!=""&&reason!="STOP";
                        Append(text,List(Child(candidate,"content"),"parts"),"");
                        break;
                    default:
                        var choice=First(result,"choices");
                        truncated=Read(choice,"finish_reason")=="length";
                        text.Append(Read(Child(choice,"message"),"content"));
                        break;
                }
                if(truncated||text.Length>131072)
                    throw Fail("回复过长或生成中断，请缩小任务范围","The reply was incomplete or too large. Try a smaller request.");
                string answer=text.ToString().Trim();
                if(answer=="")throw Fail("未收到可显示的回复，请检查模型和接口","No text reply. Check the model and endpoint.");
                return answer;
            }
            static string ReadReply(HttpWebResponse response) {
                using(var stream=response.GetResponseStream())
                using(var buffer=new MemoryStream()) {
                    var chunk=new byte[16384];
                    int n;
                    while((n=stream.Read(chunk,0,chunk.Length))>0) {
                        if(buffer.Length+n>Limit)throw new InvalidDataException();
                        buffer.Write(chunk,0,n);
                    }
                    return Encoding.UTF8.GetString(buffer.GetBuffer(),0,(int)buffer.Length);
                }
            }
            object Query(Map args) {
                string provider=Read(args,"provider"),model=Read(args,"model").Trim();
                if(model.Length==0||model.Length>200)throw Fail("请填写有效的模型名称","Enter a valid model ID.");
                Uri uri=Address(provider,Read(args,"endpoint").Trim(),model);
                string key=Read(args,"key").Trim();
                if((key==""&&!Local(uri))||key.Length>4096||Array.Exists(key.ToCharArray(),c=>c<'!'||c>'~'))
                    throw Fail("请填写当前服务的有效密钥","Enter a valid API key for this provider.");
                byte[] body=Body(provider,model,Read(args,"system"),List(args,"messages"),Read(args,"image"));
                // Old Framework entry points can select legacy TLS by default.
                if(uri.Scheme=="https"&&(int)ServicePointManager.SecurityProtocol!=0&&
                    (ServicePointManager.SecurityProtocol&SecurityProtocolType.Tls12)==0)
                    ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                var req=WebRequest.CreateHttp(uri);
                req.Method="POST";req.ContentType="application/json; charset=utf-8";req.Accept="application/json";
                req.Proxy=null;req.UseDefaultCredentials=false;req.AllowAutoRedirect=false;
                req.CachePolicy=new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
                req.Timeout=TimeoutMs;req.ReadWriteTimeout=TimeoutMs;req.ContentLength=body.Length;
                Authenticate(req,provider,key);
                Stop.CancelAfter(TimeoutMs);
                using(Stop.Token.Register(req.Abort)) {
                    Stop.Token.ThrowIfCancellationRequested();
                    using(var stream=req.GetRequestStream())stream.Write(body,0,body.Length);
                    using(var res=(HttpWebResponse)req.GetResponse()) {
                        if((int)res.StatusCode<200||(int)res.StatusCode>=300)throw Status((int)res.StatusCode);
                        string text=Extract(provider,ReadReply(res));
                        Stop.Token.ThrowIfCancellationRequested();
                        if(key.Length>=8&&text.Contains(key))
                            throw Fail("回复包含密钥，已拦截","The reply included the API key and was blocked.");
                        return new {text};
                    }
                }
            }
            internal object Run(Map args) {
                try {return Query(args);}
                catch(ChatError){throw;}
                catch(Exception e) {
                    // A server error body, redirect or lower-level exception may
                    // echo headers or chat contents. Emit only controlled errors.
                    var web=e as WebException;
                    using(var res=web==null?null:web.Response as HttpWebResponse) {
                        if(Cancelled)throw Fail("已停止生成","Generation cancelled.");
                        if(Stop.IsCancellationRequested||web!=null&&web.Status==WebExceptionStatus.Timeout)
                            throw Fail("等待回复超时，请重试","Timed out waiting for a reply. Try again.");
                        if(res!=null)throw Status((int)res.StatusCode);
                        if(e is InvalidDataException)throw Fail("回复过长或生成中断，请缩小任务范围","The reply was incomplete or too large. Try a smaller request.");
                        throw Fail("无法连接模型服务，请检查网络和接口","Could not reach the model. Check the network and endpoint.");
                    }
                }
            }
        }
    }
}
