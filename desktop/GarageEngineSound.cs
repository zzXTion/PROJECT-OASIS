using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Workshop {
    // 1.0.2.1 stores a 32-bit audioNameHash on each CAR. Zero is the
    // implicit default on all 327 records. An explicit selection uses the
    // game's model-name metadata key, not the 64-bit geometry resource ID.
    internal static class GarageEngineSound {
        internal const string Group="workshop_engine_sound";
        internal const string Table="lights_and_vehicleinfo.zmt";
        const string TableSha="717a52e0b179bbf69d17e1f9d8a330000bc6868a20069e616e0f0629a556d83b";
        const int Cars=327,Stride=1152,Audio=252;
        const uint Car=0xe59aa857;
        internal static void Validate(string id){
            GarageNames.Require(GarageNames.StockVehicle(id),"声浪来源不在原车目录中。");
        }
        static void Need(bool ok){
            GarageNames.Require(ok,"原车声浪绑定核对失败，请检查游戏版本和车包。");
        }
        static int Pointer(byte[] raw,int at,int size){
            ulong p=BitConverter.ToUInt64(raw,at);
            Need(size>0 && size<=raw.Length && p>=0x50000060UL && p<=0x50000000UL+(ulong)(raw.Length-size));
            return (int)(p-0x50000000UL);
        }
        // Verify the field tag, offset and storage type against the embedded
        // schema before modifying either a private CAR or the shared table.
        static int CarBlock(byte[] raw,int count){
            int n=BitConverter.ToUInt16(raw,72),schema=Pointer(raw,40,32*n),found=0;
            for(int i=0;i<n;i++){
                int row=schema+i*32;
                if(BitConverter.ToUInt32(raw,row)!=Car)continue;
                Need(BitConverter.ToInt32(raw,row+24)==Stride);
                int fields=BitConverter.ToUInt16(raw,row+30);
                int start=Pointer(raw,row+16,fields*16);
                for(int j=0;j<fields;j++){
                    int f=start+j*16;
                    if(BitConverter.ToUInt32(raw,f)!=0x3511b309)continue; // audioNameHash
                    Need(BitConverter.ToInt32(raw,f+4)==Audio &&
                        BitConverter.ToUInt32(raw,f+8)==0x4a && BitConverter.ToUInt32(raw,f+12)==0);
                    found++;
                }
            }
            Need(found==1);
            int blocks=BitConverter.ToUInt16(raw,76),dir=Pointer(raw,56,16*blocks),first=0;
            for(int i=0;i<blocks;i++){
                int b=dir+16*i;
                if(BitConverter.ToUInt32(raw,b)!=Car)continue;
                Need(first==0 && BitConverter.ToInt32(raw,b+4)==Stride*count);
                first=Pointer(raw,b+8,Stride*count);
            }
            Need(first!=0);
            return first;
        }
        static void Assign(byte[] raw,int at,string source){
            Validate(source);
            uint key=GarageNames.Meta(source);
            Need(key!=0 && BitConverter.ToUInt32(raw,at+Audio)==0);
            BitConverter.GetBytes(key).CopyTo(raw,at+Audio);
        }
        internal static void Bind(byte[] raw,int address,string source){
            Need(CarBlock(raw,1)==address);
            Assign(raw,address,source);
        }
        internal static void ReadBack(byte[] raw,int address,string source){
            Need(BitConverter.ToUInt32(raw,address+Audio)==GarageNames.Meta(source));
        }

        // For replacements the startup catalog reads a single aggregate.
        // Always start at the original verified page and coalesce every
        // enabled replacement into a single reversible stream override.
        static byte[] Original(string game){
            string path=Path.Combine(game,"packs.rpf");
            GarageFile.Safe(path);
            const int packed=9105758;
            byte[] raw=new byte[26083328];
            using(var input=File.OpenRead(path)){
                Need(input.Length==4798213264L);
                input.Position=177422352;
                byte[] chunk=new BinaryReader(input).ReadBytes(packed);
                Need(chunk.Length==packed);
                using(var source=new MemoryStream(chunk,2,packed-6,false))
                using(var zip=new DeflateStream(source,CompressionMode.Decompress)){
                    for(int at=0;at<raw.Length;){
                        int n=zip.Read(raw,at,raw.Length-at);
                        Need(n>0);at+=n;
                    }
                    Need(zip.ReadByte()==-1);
                }
            }
            Need(GarageFile.Hash(raw)==TableSha);
            return raw;
        }
        static string Name(byte[] raw,int row){
            ulong name=BitConverter.ToUInt64(raw,row+8);
            int block=(int)(name&0xfffff)-1;
            int count=BitConverter.ToUInt16(raw,76);
            Need(block>=0 && block<count);
            int at=Pointer(raw,56,16*count)+block*16, size=BitConverter.ToInt32(raw,at+4);
            Need(BitConverter.ToUInt32(raw,at)==0x10);
            int start=Pointer(raw,at+8,size),offset=checked((int)(name>>20));
            Need(offset>=0&&offset<size);
            int end=Array.IndexOf(raw,(byte)0,start+offset,size-offset);
            Need(end>start+offset&&end<=start+offset+48);
            string id=Encoding.ASCII.GetString(raw,start+offset,end-start-offset).ToLowerInvariant();
            Validate(id);
            return id;
        }
        internal static byte[] Build(string game,Dictionary<string,string> targets,
            Dictionary<string,GarageBeams.Reader> projectors=null){
            byte[] raw=Original(game);
            int first=CarBlock(raw,Cars);
            var seen=new HashSet<string>();
            int matched=0;
            for(int i=0;i<Cars;i++){
                int row=first+i*Stride;
                string id=Name(raw,row),source;
                Need(seen.Add(id)&&BitConverter.ToUInt32(raw,row+Audio)==0);
                if(!targets.TryGetValue(id,out source))continue;
                Assign(raw,row,source);
                matched++;
            }
            Need((matched>0||projectors!=null&&projectors.Count>0)&&matched==targets.Count);
            for(int i=0;i<Cars;i++){
                int row=first+i*Stride;
                string source;
                if(targets.TryGetValue(Name(raw,row),out source))ReadBack(raw,row,source);
                else Need(BitConverter.ToUInt32(raw,row+Audio)==0);
            }
            byte[] result=new byte[raw.Length+16];
            BitConverter.GetBytes(0x38435352).CopyTo(result,0);
            BitConverter.GetBytes(0x1f03).CopyTo(result,4);
            BitConverter.GetBytes(raw.Length).CopyTo(result,8);
            BitConverter.GetBytes(3).CopyTo(result,12);
            raw.CopyTo(result,16);
            if(projectors!=null)foreach(var entry in projectors)entry.Value.ApplyShared(entry.Key,result);
            return result;
        }
        static Dictionary<string,string> Targets(GarageBook book){
            return book.Cars.Where(c=>c.Enabled&&c.Route=="replace"&&c.Current.EngineSound!=null)
                .ToDictionary(c=>c.Id,c=>c.Current.EngineSound);
        }
        static Dictionary<string,string> BeamTargets(GarageBook book){
            return book.Cars.Where(c=>c.Enabled&&c.Route=="replace"&&c.Current.SharedBeams)
                .ToDictionary(c=>c.Id,c=>c.Current.Sha);
        }
        static bool UsesTable(GarageBook book){
            return book.Cars.Any(c=>c.Enabled&&c.Route=="replace"&&c.Current.UsesMainTable());
        }
        internal static void CheckTable(GarageVersion version){
            Need(!version.IsSet && version.Files!=null && version.Files.Count==1 && version.Files.ContainsKey(Table) &&
                Regex.IsMatch(version.Files[Table]??"",@"\A[0-9a-f]{64}\z"));
        }
        internal static void CheckState(GarageBook book){
            Need((book.EngineTable!=null)==UsesTable(book));
        }
        static GarageVersion Version(string hash){
            return new GarageVersion{Files=new Dictionary<string,string>{{Table,hash}}};
        }
        internal static string Preflight(string runner,string home,GarageStream vfs,GarageBook before,GarageBook after){
            if(!UsesTable(after))return "";
            try{
                GarageRegistration.Game(runner,home);
                return vfs.Conflict(Group,Version(""),before.EngineTable);
            }catch(Exception ex){return ex.Message;}
        }
        internal static byte[] Plan(string runner,string home,GarageBook before,GarageBook after,GaragePlan plan,Func<string,string> archive){
            var old=Targets(before);
            var current=Targets(after);
            var prior=BeamTargets(before);
            var beams=BeamTargets(after);
            if(old.Count==current.Count&&old.All(k=>current.ContainsKey(k.Key)&&current[k.Key]==k.Value)&&
                prior.Count==beams.Count&&prior.All(k=>beams.ContainsKey(k.Key)&&beams[k.Key]==k.Value))return null;
            byte[] raw=null;
            if(UsesTable(after)){
                var projectors=new Dictionary<string,GarageBeams.Reader>();
                foreach(var entry in beams){
                    // Never accept coordinates from the garage ledger. When
                    // re-enabling, read the fingerprinted package again.
                    var reader=after.Find(entry.Key).Current.Projectors;
                    if(reader==null){
                        var package=GaragePackage.Open(archive(entry.Value),entry.Value);
                        Need(package.Id==entry.Key&&package.Projectors!=null);
                        reader=package.Projectors;
                    }
                    projectors.Add(entry.Key,reader);
                }
                raw=Build(GarageRegistration.Game(runner,home),current,projectors);
                after.EngineTable=Version(GarageFile.Hash(raw));
                CheckTable(after.EngineTable);
            }else after.EngineTable=null;
            plan.Cars.Add(new GaragePlan.Change{Id=Group,Old=before.EngineTable,Next=after.EngineTable});
            return raw;
        }
    }
}
