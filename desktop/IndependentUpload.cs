using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;

namespace Workshop {
    // Private, data-only handoff from the embedded independent compiler. No ZIP
    // path is extracted. The profile checks the base snapshot before committing.
    internal static class IndependentUpload {
        const int MB=1024*1024, Limit=512*MB;
        const string Content="vehiclecontent.zmt", Handling="vehiclehandling.zmt";
        const uint DictionaryRoot=0xd25ffb01, GeometryRoot=0xec238d86;
        static readonly string[] Classes={"compact","sedan","suv","coupe","muscle","sport-classic","sport","super"};
        static string Category(string name){return "vehicles_cars_"+name+".zmt";}
        static string Definition(string alias){return "addon/"+alias+".zmt";}
        static void Check(bool value){
            GarageNames.Require(value,"车辆资源结构或内部身份不符合当前游戏版本，请重新编译。");
        }
        static Dictionary<string,byte[]> Unpack(string path,string sha256,Dictionary<string,int> limits,
            string[] badges) {
            GarageFile.Safe(path);
            var files=new Dictionary<string,byte[]>(StringComparer.Ordinal);
            using(var stream=File.OpenRead(path)){
                Check(stream.Length>=22 && stream.Length<=Limit);
                GarageNames.Require(String.Equals(GarageFile.Hash(stream),sha256,StringComparison.OrdinalIgnoreCase),
                    "车辆包在确认后已变化，请重新检查。");
                // Removing the last car has no catalogue to upload. Only the
                // 22-byte, comment-free EOCD is valid, and only for this case.
                if(limits.Count==0){
                    stream.Position=0;
                    using(var r=new BinaryReader(stream,GarageFile.Utf8,true))
                        Check(stream.Length==22 && r.ReadUInt32()==0x06054b50 &&
                            r.ReadUInt64()==0 && r.ReadUInt64()==0 && r.ReadUInt16()==0);
                    return files;
                }
                GaragePackage.CheckEnvelope(stream,false,limits.Count);
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read,false,GarageFile.Utf8)){
                    var names=new HashSet<string>(StringComparer.Ordinal);
                    long total=0;
                    foreach(var e in zip.Entries){
                        int max;
                        Check(limits.TryGetValue(e.FullName,out max) && names.Add(e.FullName) &&
                            e.Length>0 && e.Length<=max && e.CompressedLength>0);
                        total+=e.Length;
                    }
                    int textures=badges.Count(names.Contains);
                    Check(total<=Limit && (textures==0 || textures==3));
                    var required=new HashSet<string>(limits.Keys,StringComparer.Ordinal);
                    required.ExceptWith(badges);
                    foreach(var prefix in new[]{"","active/"}){
                        if(!limits.ContainsKey(prefix+Content))continue;
                        var optional=Classes.Select(c=>prefix+Category(c));
                        Check(optional.Any(names.Contains));
                        required.ExceptWith(optional);
                    }
                    Check(required.IsSubsetOf(names));
                    foreach(var e in zip.Entries){
                        var b=new byte[(int)e.Length];
                        using(var raw=e.Open()){
                            for(int p=0;p<b.Length;){
                                int n=raw.Read(b,p,b.Length-p);
                                Check(n>0);p+=n;
                            }
                            Check(raw.ReadByte()==-1);
                        }
                        files.Add(e.FullName,b);
                    }
                }
            }
            return files;
        }
        static int W(byte[] b,int p){return BitConverter.ToUInt16(b,p);}
        static uint U(byte[] b,int p){return BitConverter.ToUInt32(b,p);}
        static ulong Q(byte[] b,int p){return BitConverter.ToUInt64(b,p);}
        static uint Big(byte[] b,int p){return ((uint)b[p]<<24)|((uint)b[p+1]<<16)|((uint)b[p+2]<<8)|b[p+3];}
        static ulong Pair(int n){return (ulong)n*0x100000001UL;}

        // A shared strip uses the normal brake action on the tail joints.
        // It replaces the dedicated brake profile in the same slot, so the
        // original eight-profile bound and the existing mix still apply.
        internal static bool CheckLightProfiles(uint[] groups,uint[] mix,uint[] actions){
            const uint shared=0x2c8e4080,brake=0x75a1f609;
            bool combinedBrake=groups.Contains(shared),tails=groups.Contains(0x2e0e0ec9u);
            uint[] profiles={0xd5f3c569,0xae7de710,0x251c2940,0x2e0e0ec9,
                combinedBrake?shared:brake,0x9b80dbf4,0xf7ba7320,0x09e9d67c};
            Check(groups.Length>0 && groups.All(profiles.Contains) && actions.Length>0 &&
                tails==groups.Contains(0x09e9d67cu) &&
                (tails?mix.SequenceEqual(new uint[]{0xcd04e3e6,0xd597f29d}):mix.Length==0));
            if(combinedBrake)Check(tails && actions.Contains(0xc1bdcf61u) && actions.Contains(0xe181fe9bu) &&
                profiles.Where(groups.Contains).SequenceEqual(groups));
            return combinedBrake;
        }
        // Only a newly uploaded shared-brake definition opts into this
        // cross-check. Existing vehicles retain their original lamp layout.
        sealed class SharedBrake {
            internal string Id;
            internal int Tails;
        }
        internal static void CheckSharedBrakeBank(byte[] data,int start,int points,uint entries,int tails){
            var keys=new HashSet<uint>();
            for(int bank=0;bank<2;bank++){
                int header=start+272*bank;
                for(int i=0;i<16;i++){
                    int row=header+16+16*i;
                    uint key=U(data,row);
                    if(key==0){Check(data[header+i]==128);continue;}
                    int first=W(data,row+8),count=W(data,row+10);
                    Check(keys.Add(key) && ((key>>7)&1)==bank && data[header+i]==(key&127) &&
                        count>0 && count<=2048 && first+count<=points);
                }
            }
            Check(keys.Count==entries && !keys.Contains(GarageNames.Meta("brakelight_l")) &&
                !keys.Contains(GarageNames.Meta("brakelight_r")) && tails>0 &&
                new[]{"taillight_l","taillight_r"}.Count(k=>keys.Contains(GarageNames.Meta(k)))==tails);
        }

        // PRD and PSIN use different directories. References within the payload
        // use a one-based block number and a byte offset in both formats.
        sealed class Blocks {
            internal readonly byte[] Data;
            sealed class Block {internal int Slot,Start,Size;}
            readonly Dictionary<uint,Block> index=new Dictionary<uint,Block>();
            void Add(uint tag,int start,uint size,int end){
                Check(!index.ContainsKey(tag) && size>0 && size<=end-start);
                index.Add(tag,new Block{Slot=index.Count+1,Start=start,Size=(int)size});
            }
            Block Get(uint tag){
                Block block;
                Check(index.TryGetValue(tag,out block));
                return block;
            }
            internal int Rows(uint tag,int stride){
                int size=Get(tag).Size;
                Check(size%stride==0);
                return size/stride;
            }
            internal int At(uint tag,int size){
                var block=Get(tag);
                Check(size<=block.Size);
                return block.Start;
            }
            internal int Resolve(int at,uint tag,int size){
                var block=Get(tag);
                ulong address=Q(Data,at),offset=address>>20;
                Check((address&0xfffff)==(ulong)block.Slot && size<=block.Size && offset<=(ulong)(block.Size-size));
                return block.Start+(int)offset;
            }
            // Unreferenced records are invisible to the game even if their
            // owner fields are valid. Follow the same links as the loader.
            internal void CheckRecords(params uint[] tags){
                int root=At(DictionaryRoot,184);
                Check(Q(Data,root+40)==Pair(tags.Length) && Rows(7,8)==tags.Length);
                int refs=Resolve(root+48,7,tags.Length*8);
                for(int i=0;i<tags.Length;i++)Check(Resolve(refs+i*8,tags[i],1)==At(tags[i],1));
            }
            // A streamed lamp point is not sufficient. Walk the private
            // chassis reference, three lists of shared light keys and the
            // source cache, in addition to checking directory membership.
            uint[] LightKeys(int p,int max){
                uint count=U(Data,p);
                Check(count<=max && Q(Data,p)==Pair((int)count));
                if(count==0){Check(Q(Data,p+8)==0);return new uint[0];}
                int at=Resolve(p+8,0x4a,(int)count*4);
                var result=new uint[count];
                for(int j=0;j<count;j++)result[j]=U(Data,at+4*j);
                Check(!result.Contains(0u) && result.Distinct().Count()==count);
                return result;
            }
            internal SharedBrake CheckVehicleRecords(string id){
                const uint lights=0xda592d57,source=0x689f5ca3,part=0x0caef606,spec=0x78814510;
                uint[] baseRecords={part,0x77f2b89e,0x51019114,0xfc1c7000,spec,0xe59aa857};
                int chassis=At(part,72),cache=At(spec,208)+192;
                uint[] keys=LightKeys(chassis+48,1);
                if(!index.ContainsKey(lights)){
                    CheckRecords(baseRecords);
                    Check(keys.Length==0 && Q(Data,cache)==0 && Q(Data,cache+8)==0 && !index.ContainsKey(source));
                    return null;
                }
                CheckRecords(new[]{lights}.Concat(baseRecords).ToArray());
                int set=At(lights,80);
                Check(Rows(lights,80)==1 && keys.Length==1 && keys[0]==GarageNames.Meta(id+"_lights") &&
                    U(Data,set+8)==keys[0]);
                uint[] groups=LightKeys(set+16,8),mix=LightKeys(set+32,2),actions=LightKeys(set+48,16);
                bool combinedBrake=CheckLightProfiles(groups,mix,actions);
                bool tails=groups.Contains(0x2e0e0ec9u),plate=groups.Contains(0xf7ba7320u);
                int n=(int)U(Data,cache);
                Check(n>=0 && n<=7 && Q(Data,cache)==Pair(n));
                if(n==0){Check(!index.ContainsKey(source) && !plate && !tails && Q(Data,cache+8)==0);return null;}
                int p=Resolve(cache+8,source,n*64);
                Check(Rows(source,64)==n);
                int heads=0,rear=0,shared=0,plates=0;
                for(int j=0;j<n;j++,p+=64){
                    ulong kind=Q(Data,p+48);
                    uint preset=U(Data,p+56);
                    if(kind==0x2c9f9d6292f4c1acUL && preset==0x8857e9a0)heads++;
                    else if(kind==0x4a467c56b1cfc52bUL && preset==0x31491b42)rear++;
                    else if(kind==0xbcff8442b5719b70UL && preset==0x81cd25a3)shared++;
                    else if(kind==0x7b5e14be7f549727UL && preset==0xf5bf305b)plates++;
                    else Check(false);
                    double f=0,g=0,dot=0;
                    for(int k=0;k<12;k+=4){
                        float x=BitConverter.ToSingle(Data,p+k),y=BitConverter.ToSingle(Data,p+16+k),
                            z=BitConverter.ToSingle(Data,p+32+k);
                        Check(Math.Abs(x)<4.2);
                        f+=y*y;g+=z*z;dot+=y*z;
                    }
                    Check(U(Data,p+60)==0 && Math.Abs(f-1)<.0001 && Math.Abs(g-1)<.0001 && Math.Abs(dot)<.0001);
                    for(int k=0;k<48;k+=16)Check(U(Data,p+k)==U(Data,p+k+12));
                }
                Check(heads<=2 && (heads==0 || groups.Contains(0xd5f3c569u)) && rear==shared &&
                    rear<=2 && (rear>0)==tails && plates==(plate?1:0));
                return combinedBrake?new SharedBrake{Id=id,Tails=rear}:null;
            }
            internal void CheckBrakeControls(int variant,int tails){
                int points=(int)U(Data,variant+112);
                Check(points>0 && points<=16384 && Q(Data,variant+112)==Pair(points) && U(Data,variant+160)==2);
                Resolve(variant+120,0x34,16*points);
                CheckSharedBrakeBank(Data,Resolve(variant+168,0x101,544),points,U(Data,variant+164),tails);
            }
            internal Blocks(byte[] b,uint root=0){
                Data=b;
                if(root==0)ReadTable();else ReadDefinition(root);
            }
            void ReadDefinition(uint root){
                var b=Data;
                const ulong cpu=0x50000000;
                Check(b.Length>=144 && b.Length%16==0 && U(b,0)==0x38435352 && U(b,4)==0x1f03 &&
                    U(b,8)==b.Length-16 && U(b,12)==3 && U(b,32)==0x50524430 && U(b,36)==122 && Q(b,72)==cpu+128);
                int count=W(b,92),end=144+count*16;
                Check(count>=3 && count<=64 && end<=b.Length);
                for(int p=144;p<144+count*16;p+=16){
                    ulong ptr=Q(b,p+8);
                    Check(ptr>=cpu+(ulong)(end-16) && ptr<=cpu+(ulong)(b.Length-16) && ptr%16==0);
                    int start=16+(int)(ptr-cpu);
                    Add(U(b,p),start,U(b,p+4),b.Length);
                    end=start+(int)U(b,p+4);
                }
                Check(U(b,48)==Get(root).Slot);
            }
            void ReadTable(){
                var b=Data;
                int p=0;
                foreach(string section in new[]{"PSIN","LSCH","LENM","LSNS","LGID","LRSC","CHKS"}){
                    Check(p<=b.Length-8 && Encoding.ASCII.GetString(b,p,4)==section);
                    uint size=Big(b,p+4);
                    Check(size>=8 && size<=b.Length-p && (section!="CHKS" || size==20));
                    p+=(int)size;
                }
                Check(p==b.Length && Encoding.ASCII.GetString(b,p-4,4)=="zppp" &&
                    Big(b,p-12)==b.Length && Big(b,p-8)==GarageCatalog.Checksum(b));
                int end=(int)Big(b,4),dir=8;
                while(dir<=end-16 && Q(b,dir+8)==0xaaaaaaaaaaaaaaaaUL){
                    Check(dir<8+16*120);dir+=16;
                }
                p=(dir+15)&~15;
                for(int row=8;row<dir;row+=16){
                    Add(U(b,row),p,U(b,row+4),end);
                    p=(p+(int)U(b,row+4)+15)&~15;
                }
                Check(p==end);
            }
        }

        static int CarAddress(byte[] bytes,string id){
            var main=new Blocks(bytes,DictionaryRoot);
            int car=main.At(0xe59aa857,1152);
            Check(U(bytes,car+172)==GarageNames.Meta(id) && U(bytes,car+176)==GarageNames.Meta(id));
            return car;
        }
        internal static uint ObservationLayout(byte[] bytes,string id){
            return U(bytes,CarAddress(bytes,id)+256);
        }
        internal static uint AudioChoice(byte[] bytes,string id){
            return U(bytes,CarAddress(bytes,id)+252);
        }
        static int Definitions(Dictionary<string,byte[]> files,string id,string[] aliases,string geometry,bool textures,
            out SharedBrake shared){
            uint key=GarageNames.Meta(id);
            ulong owner=GarageNames.Model(id);
            var main=new Blocks(files[Definition(aliases[3])],DictionaryRoot);
            shared=main.CheckVehicleRecords(id);
            var b=main.Data;
            int car=main.At(0xe59aa857,1152);
            Check(U(b,car+172)==key && U(b,car+176)==key && U(b,car+568)<Classes.Length);
            int chars=main.Resolve(car+8,0x10,id.Length+2);
            Check(Encoding.ASCII.GetString(b,chars,id.Length+2)==id+"\0\0" &&
                Q(b,main.At(0x77f2b89e,48)+32)==owner && Q(b,main.At(0x78814510,208)+24)==owner &&
                Q(b,main.At(0xfc1c7000,240)+24)==owner);
            var stream=new Blocks(files[Definition(aliases[0])],DictionaryRoot);
            var hull=new Blocks(files[Definition(aliases[1])],DictionaryRoot);
            var handling=new Blocks(files[Definition(aliases[2])],DictionaryRoot);
            stream.CheckRecords(0xf14244fd);
            hull.CheckRecords(0x9db7742e);
            handling.CheckRecords(0xb027d799);
            Check(Q(stream.Data,stream.At(0xf14244fd,192)+8)==owner &&
                Q(hull.Data,hull.At(0x9db7742e,80)+8)==owner && Q(handling.Data,handling.At(0xb027d799,32)+8)==owner);
            Check((U(stream.Data,stream.At(0xf5908771,9216)+120*36)==0x9ff7793e)==textures);
            int slot=handling.At(0x101,1056)+((key&128)==0?0:528);
            Check(handling.Data[slot]==(key&127) && U(handling.Data,slot+16)==key);
            var mesh=new Blocks(files[Definition(geometry)],GeometryRoot);
            Check(mesh.Resolve(mesh.At(GeometryRoot,48)+32,0x2a27943c,128)==mesh.At(0x2a27943c,128));
            int points=mesh.Rows(0x33,16),indices=mesh.Rows(0xd4d0a753,6)*3;
            int faces=mesh.At(0xd4d0a753,indices*2);
            for(int i=0;i<indices;i++)Check(W(mesh.Data,faces+i*2)<points);
            return (int)U(b,car+568);
        }
        static HashSet<string> StartupNames(byte[] b){
            var table=new Blocks(b);
            int root=table.At(0x3021e8c0,144),count=(int)U(b,root+128);
            Check(count>=6 && count<=table.Rows(0x44,16) && Q(b,root+128)==Pair(count));
            int start=table.Resolve(root+136,0x44,count*16);
            var present=new HashSet<string>(StringComparer.Ordinal);
            for(int i=2;i<count;i++){
                int p=start+i*16,n=b[p+15]-128;
                Check(n>0 && n<=14 && present.Add(Encoding.ASCII.GetString(b,p,n)));
            }
            return present;
        }
        static void CheckHandling(byte[] b,string[] ids,HashSet<uint> known,Dictionary<uint,uint> parents=null){
            const int stockRows=1097;
            var table=new Blocks(b);
            int root=table.At(0xc182020b,16),count=W(b,root+8);
            Check(count>stockRows && count<=stockRows+32 && W(b,root+10)==count &&
                table.Rows(0x90779a14,72)==count);
            int links=table.Resolve(root,7,count*8),start=table.At(0x90779a14,count*72);
            var expected=new HashSet<uint>(ids.Select(GarageNames.Meta));
            uint single=known==null?GarageNames.Meta(ids[0]):0;
            uint manual=GarageNames.Meta("car");
            var original=new Dictionary<uint,int>();
            // Read() only knows the incoming ID. The roster path also knows
            // every former ID and can account for the entire appended tail.
            if(known!=null)Check(count==stockRows+ids.Length);
            for(int i=0;i<count;i++){
                int p=start+i*72;
                uint key=U(b,p+8);
                if(i<stockRows){
                    Check(known==null?key!=single:!known.Contains(key));
                    original[key]=original.ContainsKey(key)?-1:i;
                    continue;
                }
                uint parent=U(b,p+12);
                if(known!=null || key==single)Check(expected.Remove(key));
                else if(parent==manual)continue;
                Check(!original.ContainsKey(key) && table.Resolve(links+i*8,0x90779a14,72)==p);
                if(parent!=manual){
                    // An inherited profile is an empty child of exactly one
                    // registered stock row. Never follow another added car.
                    int index;
                    Check(StockPowerRoots.Contains(parent) && original.TryGetValue(parent,out index) &&
                        index>=0 && table.Resolve(links+index*8,0x90779a14,72)==start+72*index);
                    for(int j=16;j<72;j+=8)Check(Q(b,p+j)==0);
                }
                if(parents!=null){
                    // The active projection must retain each saved powertrain.
                    uint saved;
                    Check(!parents.TryGetValue(key,out saved) || saved==parent);
                    parents[key]=parent;
                }
            }
            Check(expected.Count==0);
        }
        static string Geometry(string id){return "vg"+GarageNames.Meta(id).ToString("x8");}
        static string[] Aliases(string id){
            var names=GarageRegistration.Bundles(id);
            return new[]{names[0],names[1],GarageStartupNames.Resolve(id+"/handlinginfo"),names[2]};
        }
        static List<string> CategoryCars(byte[] b,Dictionary<ulong,string> owners,HashSet<uint> geometries,
            HashSet<ulong> excluded,SharedBrake shared){
            var table=new Blocks(b);
            int root=table.At(0x70a06c31,56),count=table.Rows(0x06b510a2,56);
            int refs=table.Rows(7,8);
            Check(refs>=count*2 && Q(b,root+40)==Pair(refs));
            int links=table.Resolve(root+48,7,refs*8),start=table.At(0x06b510a2,56);
            var result=new List<string>();
            for(int i=0;i<count;i++){
                int p=start+i*56;
                ulong owner=Q(b,p+8);
                Check(excluded==null || !excluded.Contains(owner));
                string id;
                if(!owners.TryGetValue(owner,out id)){
                    Check(geometries==null || !geometries.Contains(U(b,p+52)));
                    continue;
                }
                Check(U(b,p+52)==GarageNames.Meta(Geometry(id)) && table.Resolve(links+i*16,0x06b510a2,56)==p);
                int variant=table.Resolve(links+i*16+8,0x35113883,176);
                int model=table.Resolve(variant+24,0xa73568b2,24);
                int lod=table.Resolve(model+16,0x4f,24);
                Check(Q(b,variant+8)==owner && Q(b,lod)==GarageNames.Model(id+"_hi") &&
                    Q(b,lod+8)==GarageNames.Model(id+"_mid") && Q(b,lod+16)==owner);
                if(shared!=null && shared.Id==id)table.CheckBrakeControls(variant,shared.Tails);
                result.Add(id);
            }
            // A deleted car may also leave an orphaned variant or an LOD in
            // the shared pools even after its component head has disappeared.
            if(excluded!=null && excluded.Count>0){
                int variants=table.Rows(0x35113883,176),models=table.Rows(0x4f,8);
                int first=table.At(0x35113883,176),lods=table.At(0x4f,8);
                for(int i=0;i<variants;i++)Check(!excluded.Contains(Q(b,first+i*176+8)));
                for(int i=0;i<models;i++)Check(!excluded.Contains(Q(b,lods+i*8)));
            }
            return result;
        }
        static IEnumerable<ulong> Models(string id){
            return new[]{id,id+"_mid",id+"_hi"}.Select(GarageNames.Model);
        }
        sealed class Roster {
            internal readonly string[] All,Active;
            internal bool Split {get{return Active.Length>0 && Active.Length<All.Length;}}
            readonly Dictionary<string,string[]> names=new Dictionary<string,string[]>(StringComparer.Ordinal);
            readonly Dictionary<ulong,string> owners=new Dictionary<ulong,string>();
            readonly HashSet<uint> handling=new HashSet<uint>(),geometries=new HashSet<uint>();
            readonly Dictionary<uint,uint> handlingParents=new Dictionary<uint,uint>();
            internal Roster(string incoming,string[] all,string[] active,string[] prior){
                foreach(var list in new[]{all,active,prior})
                    Check(list!=null && list.Length<=32 && list.Distinct(StringComparer.Ordinal).Count()==list.Length);
                Check(!active.Except(all).Any() && (incoming==null || all.Contains(incoming)));
                All=all;Active=active;
                var models=new HashSet<ulong>();
                var aliases=new HashSet<string>(StringComparer.Ordinal);
                foreach(var id in all.Union(prior)){
                    GarageNames.CheckTarget(id,true);
                    Check(handling.Add(GarageNames.Meta(id)) && geometries.Add(GarageNames.Meta(Geometry(id))) &&
                        Models(id).All(models.Add));
                    owners.Add(GarageNames.Model(id),id);
                    var keys=Aliases(id);
                    Check(keys.All(aliases.Add));
                    names.Add(id,keys);
                }
            }
            Dictionary<string,string> Tables(Dictionary<string,byte[]> files,string prefix,string[] ids,SharedBrake shared){
                // The host separately compares GarageCatalog.Append against
                // its base snapshot. Leave legitimate compatibility aliases
                // and category rows intact while checking every managed ID.
                var expected=new HashSet<string>(ids,StringComparer.Ordinal);
                var present=StartupNames(files[prefix+Content]);
                foreach(var pair in names)
                    foreach(var key in pair.Value)Check(present.Contains(key)==expected.Contains(pair.Key));
                CheckHandling(files[prefix+Handling],ids,handling,handlingParents);
                var excluded=new HashSet<ulong>(names.Keys.Except(ids).SelectMany(Models));
                var found=new Dictionary<string,string>(StringComparer.Ordinal);
                foreach(var name in Classes){
                    byte[] data;
                    if(!files.TryGetValue(prefix+Category(name),out data))continue;
                    var rows=CategoryCars(data,owners,geometries,excluded,shared);
                    Check(rows.Count>0);
                    foreach(var id in rows){
                        Check(expected.Remove(id));
                        found.Add(id,name);
                    }
                }
                Check(expected.Count==0);
                return found;
            }
            internal void Verify(Dictionary<string,byte[]> files,string incoming,int kind,SharedBrake shared=null){
                if(All.Length==0){Check(files.Count==0);return;}
                var complete=Tables(files,"",All,shared);
                if(incoming!=null)Check(complete[incoming]==Classes[kind]);
                if(Split)foreach(var pair in Tables(files,"active/",Active,shared))
                    Check(complete[pair.Key]==pair.Value);
            }
        }
        internal static Dictionary<string,byte[]> ReadRoster(string path,string sha256,string incomingId,
            string[] allIds,string[] activeIds,string[] priorIds){
            return ReadCore(path,sha256,incomingId,new Roster(incomingId,allIds,activeIds,priorIds));
        }
        internal static Dictionary<string,byte[]> Read(string path,string sha256,string id){
            GarageNames.CheckTarget(id,true);
            return ReadCore(path,sha256,id,null);
        }
        static void TableLimits(Dictionary<string,int> limits,string prefix){
            limits.Add(prefix+Content,128*1024);
            limits.Add(prefix+Handling,8*MB);
            foreach(var name in Classes)limits.Add(prefix+Category(name),4*MB);
        }
        static Dictionary<string,byte[]> ReadCore(string path,string sha256,string id,Roster roster){
            var limits=new Dictionary<string,int>(StringComparer.Ordinal);
            if(roster==null || roster.All.Length>0)TableLimits(limits,"");
            if(roster!=null && roster.Split)TableLimits(limits,"active/");
            if(id==null){
                var tables=Unpack(path,sha256,limits,new string[0]);
                roster.Verify(tables,null,-1);
                return tables;
            }
            var aliases=Aliases(id);
            var geometry=Geometry(id);
            foreach(var alias in aliases.Concat(new[]{geometry}))limits.Add(Definition(alias),MB);
            string[] models={id+".zft",id+"_mid.zft",id+"_hi.zft"};
            foreach(string model in models)limits.Add("addon/"+model,192*MB);
            string[] badges={"badges/"+id+".color.dgtex","badges/"+id+".normal.dgtex","badges/"+id+".vibadge"};
            for(int i=0;i<3;i++)limits.Add(badges[i],i==2?4096:16777728);
            var files=Unpack(path,sha256,limits,badges);
            bool textures=files.ContainsKey(badges[2]);
            SharedBrake shared;
            int kind=Definitions(files,id,aliases,geometry,textures,out shared);
            if(roster!=null)roster.Verify(files,id,kind,shared);
            else{
                var present=StartupNames(files[Content]);
                Check(aliases.All(present.Contains));
                CheckHandling(files[Handling],new[]{id},null);
                Check(files.ContainsKey(Category(Classes[kind])));
                var owner=new Dictionary<ulong,string>{{GarageNames.Model(id),id}};
                foreach(var name in Classes){
                    byte[] data;
                    if(files.TryGetValue(Category(name),out data))
                        Check(CategoryCars(data,owner,null,null,shared).Count==(name==Classes[kind]?1:0));
                }
            }
            var lod=models.ToDictionary(n=>n,n=>files["addon/"+n]);
            Check(models.Select(n=>GarageResource.Verify(n,id,lod[n])).Distinct().Count()==1);
            if(textures){
                string[] keys=GarageBadgeCheck.Verify(id,lod,files[badges[0]],files[badges[1]],files[badges[2]]);
                for(int i=0;i<2;i++){
                    files.Add("badges/"+keys[i]+".dgtex",files[badges[i]]);
                    files.Remove(badges[i]);
                }
            }
            return files;
        }
    }
}
