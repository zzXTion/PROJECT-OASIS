using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Workshop {
    using Map=Dictionary<string,object>;
    internal static class GarageFile {
        internal static readonly Encoding Utf8=new UTF8Encoding(false,true);
        internal static JavaScriptSerializer Json {get{return new JavaScriptSerializer{MaxJsonLength=48*1024*1024,RecursionLimit=48};}}
        internal static string Hash(Stream stream) {
            using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
        }
        internal static string Hash(byte[] bytes){using(var s=new MemoryStream(bytes,false))return Hash(s);}
        internal static string HashFile(string path){Safe(path);using(var f=File.OpenRead(path))return Hash(f);}
        internal static string Get(Map d,string key) {
            object o;return d!=null && d.TryGetValue(key,out o) && o is string ?(string)o:"";
        }
        internal static bool Flag(Map d,string key) {
            object o;return d!=null && d.TryGetValue(key,out o) && o is bool && (bool)o;
        }
        internal static string Text(string value,int size) {
            GarageNames.Require(value!=null && !value.Any(Char.IsControl) && Utf8.GetByteCount(value)<=size,
                "名称或作者信息格式不正确。");
            return value.Trim();
        }
        // Every managed directory, including existing parents, must be an ordinary local path.
        internal static void Safe(string path) {
            string full=Path.GetFullPath(path);
            GarageNames.Require(!full.StartsWith(@"\\",StringComparison.Ordinal) && !full.Substring(2).Contains(":"),
                "车库仅支持本机目录。");
            for(string p=full;p!=null;p=Path.GetDirectoryName(p)) {
                try {
                    if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)
                        throw new InvalidOperationException("车库不会读写链接或重定向目录。\n"+p);
                } catch(DirectoryNotFoundException){} catch(FileNotFoundException){}
            }
        }
        internal static void Make(string path) {Safe(path);Directory.CreateDirectory(path);Safe(path);}
        internal static void Save(string path,string text) {
            Safe(path); string temp=path+"."+Guid.NewGuid().ToString("N");
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                byte[] data=Utf8.GetBytes(text); f.Write(data,0,data.Length);f.Flush(true);
            }
            if(File.Exists(path)) File.Replace(temp,path,null); else File.Move(temp,path);
        }
        internal static string Read(string path,int maxBytes) {
            Safe(path);GarageNames.Require(new FileInfo(path).Length<=maxBytes,"配置文件超过预期大小。");
            return File.ReadAllText(path,Utf8);
        }
    }

    // All package names are matched as complete, ordinal paths. Never use ExtractToDirectory.
    internal sealed class GaragePackage {
        const int MB=1024*1024;
        public string EngineSound;
        internal GarageBeams.Reader Projectors;
        public int[] Transport;
        public string Id,Route,DisplayName,Author,Preview="",Sha,Index="",ResourceIndex="",Donor;
        public bool HasProject,SourceExhaust,StaleDamage;
        internal byte[] LampBytes;
        internal byte[] SoundBytes;
        internal int SoundVolume;
        const string LampPath="bindings/lamps.zmt";
        const string LampError="新增车型灯点绑定已损坏，请重新制作。";
        public Dictionary<string,string> Hashes=new Dictionary<string,string>();
        public Dictionary<string,string> Art;
        public string[] ArtworkNames {get{return new[]{Id+".color.dgtex",Id+".normal.dgtex",Id+".vibadge"};}}
        internal string ArtTarget(string file){
            if(file==Id+".vibadge")return file;
            return Art.Single(p=>p.Value==artHashes[file]).Key;
        }
        readonly Dictionary<string,string> artHashes=new Dictionary<string,string>();
        public bool Addon {get{return Route=="addon";}}
        internal string Prefix {get{return Addon?"resources/":"mods/stream/"+Id+"/";}}
        static void Require(bool ok,string reason){GarageNames.Require(ok,reason);}
        static string Get(Map d,string key){return GarageFile.Get(d,key);}
        static Dictionary<string,ZipArchiveEntry> Entries(ZipArchive zip,int count,int size,bool project) {
            var unique=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var entries=new Dictionary<string,ZipArchiveEntry>(StringComparer.Ordinal);
            long sum=0;
            foreach(var e in zip.Entries) {
                string n=e.FullName;
                Require(entries.Count<count && n.Length<=150 && unique.Add(n) && e.Length>0 &&
                    e.Length<=size && e.Length<=size-sum && e.CompressedLength>0 &&
                    (!project || e.CompressedLength==e.Length),
                    "车辆包存在重复、空白、压缩格式不符或体积异常的项目。");
                sum+=e.Length;entries.Add(n,e);
            }
            return entries;
        }
        static ZipArchiveEntry Find(Dictionary<string,ZipArchiveEntry> entries,string path) {
            ZipArchiveEntry result;
            Require(entries.TryGetValue(path,out result),"车辆包缺少 "+path+"。");
            return result;
        }
        static byte[] Read(ZipArchiveEntry entry,int max) {
            Require(entry.Length<=max,"车辆包文件超出大小限制。");
            byte[] data=new byte[(int)entry.Length];
            using(var input=entry.Open()) {
                int pos=0,r;
                while(pos<data.Length && (r=input.Read(data,pos,data.Length-pos))>0) pos+=r;
                Require(pos==data.Length && input.ReadByte()==-1,"压缩包声明的文件大小不正确。");
            }
            return data;
        }
        static string Text(ZipArchiveEntry e,int max){return GarageFile.Utf8.GetString(Read(e,max));}
        static Map Object(string json){
            var obj=GarageFile.Json.DeserializeObject(json) as Map;
            Require(obj!=null,"车辆清单格式不正确。");
            return obj;
        }
        // The workshop emits plain UTF-8 ZIPs. Bound the directory before .NET enumerates it,
        // and reject hidden bytes, mismatching local headers and ambiguous overlapping entries.
        internal static void CheckEnvelope(Stream data,bool project,int maxEntries=16) {
            const string reason="只接受工坊导出的普通数据包，不支持嵌套安装程序、加密或拼接文件。";
            Require(data.Length>=22,reason);
            using(var r=new BinaryReader(data,GarageFile.Utf8,true)) {
                data.Position=data.Length-22;
                Require(r.ReadUInt32()==0x06054b50 && r.ReadUInt32()==0,reason);
                int count=r.ReadUInt16();
                Require(count>0 && count<=(project?40:maxEntries) && r.ReadUInt16()==count,reason);
                long bytes=r.ReadUInt32(),offset=r.ReadUInt32();
                Require(bytes<=32768 && offset+bytes==data.Length-22 && r.ReadUInt16()==0,reason);
                long next=0;
                for(int i=0;i<count;i++) {
                    data.Position=offset;
                    Require(r.ReadUInt32()==0x02014b50,reason);
                    data.Position+=4;
                    int flags=r.ReadUInt16(),method=r.ReadUInt16();
                    Require((flags&~0x806)==0 && (method==0 || !project && method==8),reason);
                    data.Position+=4;
                    uint crc=r.ReadUInt32(),packed=r.ReadUInt32(),plain=r.ReadUInt32();
                    int n=r.ReadUInt16(),extra=r.ReadUInt16(),comment=r.ReadUInt16();
                    Require(n>0 && n<=240 && extra==0 && comment==0 && (method!=0 || packed==plain),reason);
                    data.Position+=8;
                    Require(r.ReadUInt32()==next,reason);
                    byte[] name=r.ReadBytes(n);
                    offset=data.Position;
                    data.Position=next;
                    Require(r.ReadUInt32()==0x04034b50,reason);
                    data.Position+=2;
                    Require(r.ReadUInt16()==flags && r.ReadUInt16()==method,reason);
                    data.Position+=4;
                    Require(r.ReadUInt32()==crc && r.ReadUInt32()==packed && r.ReadUInt32()==plain &&
                        r.ReadUInt16()==n && r.ReadUInt16()==0 && r.ReadBytes(n).SequenceEqual(name),reason);
                    next=data.Position+packed;
                }
                Require(offset==data.Length-22 && next==offset-bytes,reason);
                data.Position=0;
            }
        }
        static string PreviewData(ZipArchiveEntry e) {
            byte[] bytes=Read(e,512*1024);
            Require(bytes.Length>=33 && BitConverter.ToUInt64(bytes,0)==0x0a1a0a0d474e5089UL &&
                Encoding.ASCII.GetString(bytes,12,4)=="IHDR" && bytes[16]==0 && bytes[17]==0 && bytes[20]==0 &&
                bytes[21]==0 && bytes[18]<16 && bytes[22]<16,"缩略图必须是小于 4096 像素的 PNG。");
            // Re-encode the first frame. Never put package-supplied markup into the document.
            using(var m=new MemoryStream(bytes,false))
            using(var image=System.Drawing.Image.FromStream(m,true,true))
            using(var clean=new MemoryStream()){
                Require(image.Width<=2048 && image.Height<=2048,"请将车辆缩略图缩小至 2048 像素以内。");
                double scale=Math.Min(1.0,216.0/Math.Max(image.Height,image.Width));
                using(var compact=new System.Drawing.Bitmap(image,Math.Max(1,(int)(image.Width*scale)),
                       Math.Max(1,(int)(image.Height*scale))))compact.Save(clean,System.Drawing.Imaging.ImageFormat.Png);
                return "data:image/png;base64,"+Convert.ToBase64String(clean.ToArray());
            }
        }
        void CheckProject(ZipArchiveEntry project) {
            using(var m=new MemoryStream(Read(project,420*MB),false)) {
            CheckEnvelope(m,true);
            using(var inner=new ZipArchive(m,ZipArchiveMode.Read,false,GarageFile.Utf8)){
                var entries=Entries(inner,40,410*MB,true);
                var root=Object(Text(Find(entries,"project.json"),8*MB));
                var data=root["project"] as Map; var hashes=root["hashes"] as Map;
                Require(Get(root,"format")=="VI-Workshop" && Get(data,"id")==Id && Get(data,"route")==Route &&
                    hashes!=null && hashes.Count==entries.Count-1,"工程与车辆包身份不一致。");
                GarageSound.CheckProject(data,EngineSound,SoundBytes,SoundVolume);
                foreach(var pair in entries) {
                    var n=pair.Key;
                    if(n=="project.json") continue;
                      if(Addon && (n=="assets/addons.tsv" || n=="assets/resources.tsv")){
                          var raw=Read(pair.Value,2048);
                          Require(GarageFile.Hash(raw)==Get(hashes,n),"工程索引摘要错误。");
                          var lines=GarageFile.Utf8.GetString(raw).Replace("\r\n","\n").TrimEnd('\n').Split('\n');
                          string canonical=String.Join("\n",lines.OrderBy(x=>x,StringComparer.Ordinal))+"\n";
                          Require(canonical==(n=="assets/addons.tsv"?Index:ResourceIndex),"工程与车辆包的新增索引不一致。");
                          continue;
                      }
                    if(Art!=null && n.StartsWith("assets/",StringComparison.Ordinal) && artHashes.ContainsKey(n.Substring(7))){
                        var hash=GarageFile.Hash(Read(pair.Value,17*MB));
                        Require(hash==Get(hashes,n)&&hash==artHashes[n.Substring(7)],"工程车标与成品不一致。");
                        continue;
                    }
                    bool glb=n=="source.glb";
                    string lamp=GarageLamps.FileName(Addon?Donor:Id);
                    if(lamp!=null && n=="assets/"+lamp){
                        string hash=GarageFile.Hash(Read(pair.Value,2*MB));
                        Require(hash==Get(hashes,n)&&(Addon?LampBytes!=null&&hash==GarageFile.Hash(LampBytes):
                            Hashes.ContainsKey(lamp)&&hash==Hashes[lamp]),
                            "工程灯点表与成品不一致。");
                        continue;
                    }
                    Require(glb || Regex.IsMatch(n,@"\Aassets/[a-zA-Z0-9_-]{1,95}\.(zft|zmt)\z"),
                            "工程中包含非车辆文件。");
                    var bytes=Read(pair.Value,410*MB);
                    Require(bytes.Length>=12 && BitConverter.ToUInt32(bytes,0)==(glb?0x46546c67u:0x38435352u) &&
                        GarageFile.Hash(bytes)==Get(hashes,n),"工程素材类型或摘要错误。");
                }
            }}
        }
        void AddonRows(Dictionary<string,ZipArchiveEntry> entries) {
            string[] fields=Text(Find(entries,"index/addons.tsv"),1024).TrimEnd('\n','\r').Split('\t');
            Require(fields.Length==3 && fields[0]==Id && fields[1]==GarageNames.Model(Id).ToString("x16") &&
                GarageFile.Text(fields[2],400).Length>0,"新增车辆的菜单身份与模型定义不一致。");
            if(DisplayName=="")DisplayName=fields[2];
            Index=fields[0]+"\t"+fields[1]+"\t"+DisplayName+"\n";
            var expected=Hashes.Keys.Select(GarageNames.ResourceRow).OrderBy(n=>n,StringComparer.Ordinal).ToArray();
            var actual=Text(Find(entries,"index/resources.tsv"),2048).Replace("\r\n","\n").TrimEnd('\n').Split('\n');
            Require(actual.OrderBy(n=>n,StringComparer.Ordinal).SequenceEqual(expected),"新增资源清单不完整或编号错误。");
            ResourceIndex=String.Join("\n",expected)+"\n";
        }
        void Validate(ZipArchive zip) {
            var entries=Entries(zip,16,768*MB,false);
            var doc=Object(Text(Find(entries,"workshop.json"),64*1024));
            Require(doc.ContainsKey("version") && System.Object.Equals(doc["version"],1),"仅支持第 1 版车辆包。");
            Id=Get(doc,"id");Route=Get(doc,"route");
            Require(Route=="replace" || Addon,"车辆包制作方式无效。");
            GarageNames.CheckTarget(Id,Addon);
            if(GarageFile.Flag(doc,"sharedBeams")){
                Require(!Addon&&GarageBeams.Supports(Id),"此车型没有通过核对的远景灯组。");
                Projectors=new GarageBeams.Reader();
            }
            Transport=GarageTransport.Parse(doc,Addon);
            if(doc.ContainsKey("engineSound")&&doc["engineSound"]!=null){
                EngineSound=Get(doc,"engineSound");
                GarageEngineSound.Validate(EngineSound);
            }
            DisplayName=GarageFile.Text(Get(doc,"displayName"),400);
            Author=GarageFile.Text(Get(doc,"author"),240);
            var expected=new List<string>{Id+".zft",Id+"_mid.zft",Id+"_hi.zft"};
            string lamp=Addon?null:GarageLamps.FileName(Id);
            if(lamp!=null&&entries.ContainsKey(Prefix+lamp))expected.Add(lamp);
            var known=new HashSet<string>{"workshop.json","说明.txt","preview.png","project.viwork"};
            bool lights=Addon&&entries.ContainsKey(LampPath);
            if(lights)known.Add(LampPath);
            bool recording=entries.ContainsKey(GarageSound.Entry);
            if(recording)known.Add(GarageSound.Entry);
            SourceExhaust=Addon&&GarageFile.Flag(doc,"sourceExhaust");
            if(Addon) {
                expected.Add(Id+"_vehicleinfostr.zmt");
                if(entries.ContainsKey(Prefix+Id+"_handlinginfo.zmt"))expected.Add(Id+"_handlinginfo.zmt");
                known.Add("index/addons.tsv");known.Add("index/resources.tsv");
            }
            foreach(string n in expected) known.Add(Prefix+n);
            bool badges=entries.Keys.Any(k=>k.StartsWith("badges/",StringComparison.Ordinal));
            if(badges)foreach(var file in ArtworkNames)known.Add("badges/"+file);
            Require(entries.Keys.All(known.Contains),"仅能导入标准车辆数据，包内含未列出的文件或可疑路径。");
            var hashes=doc["hashes"] as Map;
            Require(hashes!=null && hashes.Count==expected.Count+(badges?3:0)+(lights?1:0)+(recording?1:0),"资源摘要清单不完整。");
            if(recording){
                Require(String.IsNullOrEmpty(EngineSound),GarageSound.Error);
                SoundVolume=GarageSound.Volume(doc,"soundVolume");
                SoundBytes=Read(entries[GarageSound.Entry],GarageSound.MaxBytes);
                GarageSound.Verify(SoundBytes,Get(hashes,GarageSound.Entry));
            }else Require(!doc.ContainsKey("soundVolume")||System.Object.Equals(doc["soundVolume"],0),GarageSound.Error);
            var models=new Dictionary<string,byte[]>();
            string skeleton=null;
            foreach(string file in expected) {
                string key=Prefix+file;
                byte[] raw=Read(Find(entries,key),file==lamp?2*MB:192*MB);
                string actual=GarageFile.Hash(raw);
                Require(actual==Get(hashes,key),"资源摘要校验未通过 "+file+"。");
                if(file==lamp){
                    GarageLamps.Verify(Id,file,raw);
                    Hashes.Add(file,actual);
                    continue;
                }
                if(Addon && file==Id+"_vehicleinfostr.zmt"){
                    Donor=GarageRegistration.Identify(raw,Id,skeleton);
                    Hashes.Add(file,actual);
                    continue;
                }
                string identity=GarageResource.Verify(file,Id,raw);
                if(file==Id+".zft")StaleDamage=GarageResource.StaleDamageCopy(raw);
                if(Projectors!=null&&file.EndsWith(".zft",StringComparison.Ordinal))Projectors.Observe(raw);
                if(identity!=null) {
                    Require(skeleton==null || skeleton==identity,"不同精度模型的骨架不一致。");
                    skeleton=identity;
                }
                Hashes.Add(file,actual);
                if(badges && file.EndsWith(".zft",StringComparison.Ordinal))models.Add(file,raw);
            }
            if(badges) {
                var data=new List<byte[]>();
                foreach(string n in ArtworkNames) {
                    var bytes=Read(Find(entries,"badges/"+n),n.EndsWith(".vibadge",StringComparison.Ordinal)?4096:16777728);
                    string hash=GarageFile.Hash(bytes);
                    Require(hash==Get(hashes,"badges/"+n),"车标文件摘要不符。");
                    artHashes.Add(n,hash);data.Add(bytes);
                }
                string[] keys=GarageBadgeCheck.Verify(Id,models,data[0],data[1],data[2]);
                Art=new Dictionary<string,string>();
                for(int i=0;i<3;i++)Art.Add(i==2?Id+".vibadge":keys[i]+".dgtex",artHashes[ArtworkNames[i]]);
            }
            if(lights){
                LampBytes=Read(entries[LampPath],2*MB);
                Require(GarageFile.Hash(LampBytes)==Get(hashes,LampPath),LampError);
                GarageLamps.Verify(Donor,GarageLamps.FileName(Donor),LampBytes);
            }
            if(Addon)AddonRows(entries);
            if(DisplayName=="")DisplayName=Id;
            if(entries.ContainsKey("说明.txt")) {
                string note=Text(entries["说明.txt"],65536);
                Require(!note.Contains("\0"),"车辆包说明含无效字符。");
            }
            if(entries.ContainsKey("preview.png"))Preview=PreviewData(entries["preview.png"]);
            HasProject=entries.ContainsKey("project.viwork");
            if(HasProject)CheckProject(entries["project.viwork"]);
        }
        // Private PSIN evidence stays in the checked package. It is never
        // extracted into the game's loose stream or serialized in the ledger.
        internal static void LoadLamps(string runner,string home,IEnumerable<GarageCar> cars) {
            string key=GarageFile.Hash(GarageFile.Utf8.GetBytes(Path.GetFullPath(runner).TrimEnd('\\').ToLowerInvariant())).Substring(0,20);
            foreach(var car in cars.Where(c=>c.Enabled&&c.Route=="addon"&&c.Current.LampHash!=null)){
                var v=car.Current;
                if(v.LampBytes==null){
                    Require(Regex.IsMatch(v.Sha??"",@"\A[0-9a-f]{64}\z"),LampError);
                    string path=Path.Combine(home,"Garage",key,"packages",v.Sha+".viCAR");
                    GarageFile.Safe(path);
                    using(var f=File.OpenRead(path)){
                        Require(f.Length<=768L*MB,LampError);
                        CheckEnvelope(f,false);
                        using(var zip=new ZipArchive(f,ZipArchiveMode.Read,true,GarageFile.Utf8))
                            v.LampBytes=Read(Find(Entries(zip,16,768*MB,false),LampPath),2*MB);
                    }
                }
                Require(GarageFile.Hash(v.LampBytes)==v.LampHash,LampError);
            }
        }
        // GarageStorage may recover an interrupted installation on open. A
        // card must never do that, nor depend on mounted files or an enabled
        // car. Read only the current ledger and its immutable package copy.
        internal static byte[] CardPreview(string runner,string home,string id,string previewKey,string kind){
            const string stale="车库中的车辆包已变化，请刷新车库。";
            bool atlas=kind=="atlas";
            Require((atlas || kind=="model") && !String.IsNullOrEmpty(runner) && Directory.Exists(runner),stale);
            GarageNames.Valid(id);
            GarageFile.Safe(runner);
            string root=Path.GetFullPath(runner).TrimEnd('\\').ToLowerInvariant();
            string key=GarageFile.Hash(GarageFile.Utf8.GetBytes(root)).Substring(0,20);
            string folder=Path.Combine(Path.GetFullPath(home),"Garage",key);
            string state=Path.Combine(folder,"vehicles.json"),pending=Path.Combine(folder,"pending.json");
            GarageFile.Safe(pending);
            Require(!File.Exists(pending),stale);
            var book=GarageFile.Json.Deserialize<GarageBook>(GarageFile.Read(state,48*MB));
            Require(book!=null && book.Cars!=null,stale);
            book.Validate();
            var car=book.Find(id);
            Require(car!=null && car.Current.Sha==previewKey,stale);
            var version=car.Current;
            if(atlas && version.Art==null)return null;
            string path=Path.Combine(folder,"packages",version.Sha+".viCAR");
            GarageFile.Safe(path);
            using(var stream=File.OpenRead(path)){
                Require(stream.Length>=24 && stream.Length<=768L*MB && GarageFile.Hash(stream)==version.Sha,stale);
                CheckEnvelope(stream,false);
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read,true,GarageFile.Utf8)){
                    var entries=Entries(zip,16,768*MB,false);
                    var doc=Object(Text(Find(entries,"workshop.json"),64*1024));
                    Require(Get(doc,"id")==id && Get(doc,"route")==car.Route,stale);
                    string name=id+"_mid.zft";
                    string entry=atlas?"badges/"+id+".color.dgtex":
                        (car.Route=="addon"?"resources/":"mods/stream/"+id+"/")+name;
                    byte[] data=Read(Find(entries,entry),atlas?16777728:192*MB);
                    string sha=GarageFile.Hash(data);
                    Require(sha==Get(doc["hashes"] as Map,entry),stale);
                    if(atlas){
                        Require(data.Length==16777728 && BitConverter.ToUInt32(data,0)==0x58544744u &&
                            BitConverter.ToUInt32(data,28)==0x2000e9u,stale);
                        string texture=BitConverter.ToUInt64(data,16).ToString("x16")+".dgtex";
                        string recorded;
                        Require(version.Art.TryGetValue(texture,out recorded) && recorded==sha,stale);
                    }else{
                        Require(sha==version.Files[name],stale);
                        GarageResource.Verify(name,id,data);
                    }
                    return data;
                }
            }
        }
        internal static byte[] ObservationRig(string path,GarageCar car) {
            string name=car.Id+".zft",key=(car.Route=="addon"?"resources/":"mods/stream/"+car.Id+"/")+name;
            GarageFile.Safe(path);
            using(var f=File.OpenRead(path)){
                Require(f.Length<=768L*MB,"车辆包大小无效。");
                CheckEnvelope(f,false);
                using(var zip=new ZipArchive(f,ZipArchiveMode.Read,true,GarageFile.Utf8)){
                    var data=Read(Find(Entries(zip,16,768*MB,false),key),192*MB);
                    Require(GarageFile.Hash(data)==car.Current.Files[name],"试车骨架与安装包不一致。");
                    GarageResource.Verify(name,car.Id,data);
                    return data;
                }
            }
        }
        internal static byte[] ReadSound(string path,string hash) {
            GarageFile.Safe(path);
            using(var f=File.OpenRead(path)){
                Require(f.Length<=768L*MB,GarageSound.Error);
                CheckEnvelope(f,false);
                using(var zip=new ZipArchive(f,ZipArchiveMode.Read,true,GarageFile.Utf8)){
                    var audio=Read(Find(Entries(zip,16,768*MB,false),GarageSound.Entry),GarageSound.MaxBytes);
                    GarageSound.Verify(audio,hash);
                    return audio;
                }
            }
        }
        internal static GaragePackage Open(string path,string expected) {
            GarageFile.Safe(path);
            var p=new GaragePackage();
            using(var f=File.OpenRead(path)){
                Require(f.Length>=24 && f.Length<=768L*MB && f.ReadByte()==80 && f.ReadByte()==75 &&
                    f.ReadByte()==3 && f.ReadByte()==4,"请提供有效的 .viCAR 数据包或工坊替换包。");
                f.Position=0;p.Sha=GarageFile.Hash(f);
                Require(expected==null || expected==p.Sha,"车辆包在确认后已变化，请重新检查。");
                CheckEnvelope(f,false);
                using(var zip=new ZipArchive(f,ZipArchiveMode.Read,true,GarageFile.Utf8))p.Validate(zip);
            }
            return p;
        }
        // Rebuild the shareable archive here. Editable files, notes, unknown manifest fields
        // and any original archive metadata must not reach the export stream.
        internal void Share(string source,string output) {
            GarageFile.Safe(source);GarageFile.Safe(output);
            using(var f=File.OpenRead(source)) {
                Require(GarageFile.Hash(f)==Sha,"车辆文件已改变，请重新打开车库。");
                f.Position=0;
                using(var original=new ZipArchive(f,ZipArchiveMode.Read,true,GarageFile.Utf8))
                using(var dest=ZipFile.Open(output,ZipArchiveMode.Create,GarageFile.Utf8)) {
                    var hashes=new Map();
                    foreach(var item in Hashes.Concat(artHashes)) {
                        string name=(artHashes.ContainsKey(item.Key)?"badges/":Prefix)+item.Key;
                        hashes[name]=item.Value;
                        using(var stream=dest.CreateEntry(name,CompressionLevel.NoCompression).Open())
                        using(var from=original.GetEntry(name).Open())from.CopyTo(stream);
                    }
                    if(Addon) {
                        if(LampBytes!=null){
                            hashes[LampPath]=GarageFile.Hash(LampBytes);
                            Write(dest,LampPath,LampBytes);
                        }
                        Write(dest,"index/addons.tsv",GarageFile.Utf8.GetBytes(Index));
                        Write(dest,"index/resources.tsv",GarageFile.Utf8.GetBytes(ResourceIndex));
                    }
                    if(SoundBytes!=null){
                        hashes[GarageSound.Entry]=GarageFile.Hash(SoundBytes);
                        Write(dest,GarageSound.Entry,SoundBytes);
                    }
                    if(Preview!="")Write(dest,"preview.png",Convert.FromBase64String(Preview.Substring(Preview.IndexOf(',')+1)));
                    Write(dest,"workshop.json",GarageFile.Utf8.GetBytes(GarageFile.Json.Serialize(new {
                        soundVolume=SoundVolume,
                        transport=Transport,
                        engineSound=EngineSound,
                        sharedBeams=Projectors!=null,
                        version=1,route=Route,id=Id,displayName=DisplayName,author=Author,hashes=hashes,sourceExhaust=SourceExhaust
                    })));
                }
            }
            var shared=Open(output,null);
            Require(shared.SoundVolume==SoundVolume && (SoundBytes==null?shared.SoundBytes==null:
                shared.SoundBytes!=null&&shared.SoundBytes.SequenceEqual(SoundBytes)),GarageSound.Error);
            Require(shared.EngineSound==EngineSound && (shared.Projectors==null)==(Projectors==null)&&
                GarageTransport.Same(shared.Transport,Transport),"导出文件回读失败。");
            Require(!shared.HasProject && shared.Id==Id && shared.Route==Route && shared.SourceExhaust==SourceExhaust &&
                (LampBytes==null?shared.LampBytes==null:shared.LampBytes!=null&&shared.LampBytes.SequenceEqual(LampBytes)),"导出文件回读失败。");
        }
        static void Write(ZipArchive zip,string name,byte[] data) {
            using(var stream=zip.CreateEntry(name,CompressionLevel.NoCompression).Open())stream.Write(data,0,data.Length);
        }
        internal void Extract(string source,string dir,bool projectOnly) {
            GarageFile.Safe(source);GarageFile.Safe(dir);
            using(var f=File.OpenRead(source)) {
                Require(GarageFile.Hash(f)==Sha,"车库中的资源包发生变化，请重新导入。");
                f.Position=0;
                using(var zip=new ZipArchive(f,ZipArchiveMode.Read,true,GarageFile.Utf8)){
                    if(projectOnly) {
                        Require(HasProject,"车辆包没有可编辑的源工程。");
                        using(var output=new FileStream(dir,FileMode.CreateNew,FileAccess.Write))
                        using(var input=zip.GetEntry("project.viwork").Open()) input.CopyTo(output);
                        return;
                    }
                    foreach(var pair in Hashes) {
                        string file=Path.Combine(dir,pair.Key);
                        using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write))
                        using(var input=zip.GetEntry(Prefix+pair.Key).Open()) input.CopyTo(output);
                        Require(GarageFile.HashFile(file)==pair.Value,"车库写入后验证失败。");
                    }
                }
            }
        }
    }
}
