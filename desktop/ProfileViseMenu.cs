using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Workshop {
    internal static partial class Profile {
        // VISE 0.9.0 trainer.cpp reads the process environment. Never obtain
        // this path, the garage root or the requested rows from a web message.
        internal static string ViseMenuPath(string custom=""){
            string local=Local(custom==""?Environment.GetEnvironmentVariable("LOCALAPPDATA"):custom);
            if(custom!="" && !Directory.Exists(local))return "";
            return Join(local,@"VehicleForge\addons.tsv");
        }
        // Only the native picker supplies a folder. Never accept a menu path
        // from WebView messages. The output name always stays fixed.
        static string MenuRootFromFolder(string selected,string root){
            string p=Local(selected);
            Require(p!="" && Directory.Exists(p),ViseIndex.InvalidPath);
            if(Same.Equals(Path.GetFileName(p),"VehicleForge"))p=Local(Path.GetDirectoryName(p));
            string file=ViseMenuPath(p);
            Require(p!="" && file!="" && !Same.Equals(p,Join(root,"WorkshopSession")) &&
                !file.StartsWith(Join(root,"WorkshopVehicles")+"\\",StringComparison.OrdinalIgnoreCase) &&
                !file.StartsWith(Join(root,@"mods\stream")+"\\",StringComparison.OrdinalIgnoreCase),ViseIndex.InvalidPath);
            GarageFile.Safe(file);
            return Same.Equals(file,ViseMenuPath())?"":p;
        }

        // Manual sync or a change to a profile with saved consent for this
        // user's menu. Refreshing the garage never writes the index.
        internal static object SyncViseMenu(string home,string root,string rows,string menuRoot=""){
            var path=ViseMenuPath(menuRoot);
            if(menuRoot!="")Require(Same.Equals(menuRoot,MenuRootFromFolder(menuRoot,root)),ViseIndex.InvalidPath);
            root=Local(root);
            home=Local(home);
            Require(path!="" && home!="" && root!="" && Directory.Exists(root),ViseIndex.InvalidPath);
            var dir=Join(home,"vise-menu");
            GarageFile.Make(dir);
            var key=GarageFile.Hash(Utf8.GetBytes((path+"\n"+root).ToUpperInvariant()));
            string gate=Join(dir,"sync.lock");
            GarageFile.Safe(gate);
            using(var guard=new FileStream(gate,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
                return ViseIndex.Sync(path,Join(dir,key+".json"),rows);
            }
        }

        static class ViseIndex {
            internal const string InvalidPath="无法确认当前用户的 VISE 菜单目录。";
            const string Invalid="VISE 菜单应为无 BOM 的 UTF-8 文件，每行包含车型编号、校验值和显示名称。";
            const string Changed="已同步的车辆记录被修改或移除。请核对 VISE 菜单及备份后重试。";
            const string Conflict="VISE 菜单中的车型编号重复或与其他来源冲突，请先核对。";
            const string Limit="VISE 菜单合并后最多可包含 256 辆车。";
            const int MaxBytes=192*1024;

            // A receipt owns exactly these rows for one (index, runner) pair.
            // The two digests resolve an interrupted replacement on the next
            // explicit sync, without trusting a path recorded in the receipt.
            sealed class Receipt {
                public string Rows,Next,Before,After;
            }
            static string Stamp(string text){
                return text==null?"missing":GarageFile.Hash(GarageFile.Utf8.GetBytes(text));
            }
            static string Read(string path,int limit){
                GarageFile.Safe(path);
                Require(!Directory.Exists(path),InvalidPath);
                if(!File.Exists(path))return null;
                using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read))
                using(var input=new BinaryReader(file)){
                    Require(Vice.SingleFile(file)&&file.Length<=limit,Invalid);
                    int size=(int)file.Length;
                    var bytes=input.ReadBytes(size);
                    Require(bytes.Length==size,Changed);
                    try{return GarageFile.Utf8.GetString(bytes);}
                    catch(DecoderFallbackException){throw new InvalidOperationException(Invalid);}
                }
            }
            // Keep all unowned rows byte-for-byte, including their line endings.
            static Dictionary<string,string> Parse(string text){
                var result=new Dictionary<string,string>(StringComparer.Ordinal);
                Require(text!=null&&GarageFile.Utf8.GetByteCount(text)<=MaxBytes,Invalid);
                foreach(string line in text.Split('\n')){
                    string row=line.EndsWith("\r",StringComparison.Ordinal)?line.Substring(0,line.Length-1):line;
                    if(row.Length==0)continue;
                    var fields=row.Split('\t');
                    Require(fields.Length==3 && Regex.IsMatch(fields[0],@"\A[a-z0-9_]{1,48}\z")
                        && fields[1]==GarageNames.Model(fields[0]).ToString("x16")
                        && !String.IsNullOrWhiteSpace(fields[2]) && !fields[2].Any(Char.IsControl)
                        && GarageFile.Utf8.GetByteCount(fields[2])<=400,Invalid);
                    Require(!result.ContainsKey(fields[0]),Conflict);
                    result.Add(fields[0],row);
                    Require(result.Count<=256,Limit);
                }
                return result;
            }
            static string Previous(string receipt,string current,out bool recovering){
                recovering=false;
                string data=Read(receipt,512*1024);
                if(data==null)return "";
                Receipt saved;
                try{saved=GarageFile.Json.Deserialize<Receipt>(data);}
                catch(ArgumentException){throw new InvalidOperationException(Changed);}
                Require(saved!=null&&saved.Rows!=null,Changed);
                if(saved.Next==null)return saved.Rows;
                string actual=Stamp(current);
                recovering=true;
                if(actual==saved.After)return saved.Next;
                Require(actual==saved.Before,Changed);
                return saved.Rows;
            }
            static string Merge(string current,string owned,string requested){
                var existing=Parse(current);
                var old=Parse(owned);
                var wanted=Parse(requested);
                foreach(var pair in old){
                    string row;
                    Require(existing.TryGetValue(pair.Key,out row)&&row==pair.Value,Changed);
                    existing.Remove(pair.Key);
                }
                Require(!wanted.Keys.Any(existing.ContainsKey),Conflict);
                Require(wanted.Count+existing.Count<=256,Limit);
                if(owned==requested)return current;
                var result=new StringBuilder(requested);
                for(int i=0;i<current.Length;){
                    int end=current.IndexOf('\n',i);
                    end=end<0?current.Length:end+1;
                    string line=current.Substring(i,end-i);
                    int tab=line.IndexOf('\t');
                    if(tab<0 || !old.ContainsKey(line.Substring(0,tab)))result.Append(line);
                    i=end;
                }
                string next=result.ToString();
                Require(GarageFile.Utf8.GetByteCount(next)<=MaxBytes,Invalid);
                return next;
            }
            internal static object Sync(string path,string receipt,string rows){
                var wanted=Parse(rows);
                string requested=String.Concat(wanted.Values.Select(s=>s+"\n"));
                string current=Read(path,MaxBytes);
                bool recovering;
                string owned=Previous(receipt,current,out recovering);
                Require(current!=null||owned=="",Changed);
                // A missing current index falls back to VehicleSDKStudio.
                // An existing empty current index deliberately suppresses it.
                var local=Path.GetDirectoryName(Path.GetDirectoryName(path));
                string fallback=Join(local,@"VehicleSDKStudio\addons.tsv");
                string legacy=current==null?Read(fallback,MaxBytes):null;
                string source=current??legacy??"";
                string next=Merge(source,owned,requested);
                if(next==source){
                    if(recovering)GarageFile.Save(receipt,GarageFile.Json.Serialize(new Receipt{Rows=owned}));
                    return new{message="VISE 菜单已与当前车库一致。",count=wanted.Count};
                }
                GarageFile.Make(Path.GetDirectoryName(path));
                string token=Guid.NewGuid().ToString("N");
                string temp=path+"."+token+".tmp",backup=path+".oasis-"+token+".bak";
                bool staged=false;
                try{
                    GarageFile.Safe(temp);
                    using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        staged=true;
                        byte[] bytes=GarageFile.Utf8.GetBytes(next);
                        file.Write(bytes,0,bytes.Length);
                        file.Flush(true);
                    }
                    GarageFile.Save(receipt,GarageFile.Json.Serialize(new Receipt{
                        Rows=owned,Next=requested,Before=Stamp(current),After=Stamp(next)}));
                    Require(Read(path,MaxBytes)==current && (current!=null||Read(fallback,MaxBytes)==legacy),Changed);
                    if(current==null)File.Move(temp,path);
                    else File.Replace(temp,path,backup);
                    staged=false;
                    Require(Read(path,MaxBytes)==next,Changed);
                    GarageFile.Save(receipt,GarageFile.Json.Serialize(new Receipt{Rows=requested}));
                }finally{
                    if(staged&&File.Exists(temp))File.Delete(temp);
                }
                string message=legacy==null?"已同步 VISE 菜单。":"已合并旧版 VISE 菜单，保留了原文件。";
                return new{message=message+"其他来源的条目已保留，请在游戏中检查注册状态。",count=wanted.Count};
            }
        }
    }
}
