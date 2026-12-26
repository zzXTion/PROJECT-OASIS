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

        // Each shared pair replaces its separate profile in the same slot.
        // Side indicators and front daytime lights each use one extra slot.
        const uint SeparateHeads=0xd5f3c569,SharedHeads=0x4fcd970c,SideTurns=0x57b2dfc6;
        const uint DayLights=0xf7da74a0,DaySwitch=0x83aab111;
        const uint LeftInterlock=0xad71238f,RightInterlock=0xe2535aaa;
        const uint LeftDayTurn=0x6e7d7998,RightDayTurn=0x35c1ea40;
        const uint FrontTurns=0xae7de710,RearTurns=0x251c2940;
        // Additional action groups verified against original 1.0.2.1
        // chassis registrations. Validate their logical slots and cache
        // presets separately. A preset is legal only with its own group.
        internal static uint OpticalSlot(uint id){
            switch(id){
            case 0x468a453e: case 0xcc41456d: case 0x1e8ea06a:
            case 0x8f20161a: case 0x60aac6de: return SeparateHeads;
            case 0xd736058e: case 0xc46244b3: case 0xf9d9cf8d: case 0x5aebf57a: return SharedHeads;
            case 0x54ff11ab: case 0xe43a5b78: return DayLights;
            case 0x93c5cfcd: case 0xd5a76d61: case 0x63ac267d:
            case 0x7ba9fe70: case 0xd98599ca: return 0x2e0e0ec9;
            case 0x83204734: case 0x1c9f6816: return FrontTurns;
            case 0xbdb01b77: case 0xab3d3396: case 0x870c2e0f: case 0x9d5ebd3a:
            case 0xbc4c9f31: case 0x6ff06648: case 0xa98dffab: return RearTurns;
            case 0x0db39fa1: case 0xf2e669b9: case 0x20816ac1: return 0x75a1f609;
            case 0xde96c561: case 0xbc809569: case 0xd347021b: case 0xd482efc2: return 0x2c8e4080;
            case 0x370f2290: case 0xc8e4b5d0: return 0x9b80dbf4;
            default: return id;
            }
        }
        internal static uint OpticalPreset(uint id){
            switch(id){
            case SeparateHeads: case SharedHeads: return 0x8857e9a0;
            case 0x468a453e: case 0xf9d9cf8d: return 0x6a8b0c80;
            case 0xcc41456d: case 0xd736058e: return 0xd7629357;
            case 0x1e8ea06a: case 0xc46244b3: return 0x45bbfcbf;
            case 0x8f20161a: case 0x60aac6de: case 0x5aebf57a: return 0xc706971d;
            case DayLights: return 0x08acb399;
            case 0x54ff11ab: return 0x20f1cded;
            case 0xe43a5b78: return 0x875a01c9;
            case 0x2e0e0ec9: case 0x63ac267d: case 0xd98599ca: return 0x31491b42;
            case 0x93c5cfcd: case 0x7ba9fe70: return 0xb897ec18;
            case 0xd5a76d61: return 0x17eacd24;
            default: return 0;
            }
        }
        internal static bool OpticalDayFrame(uint id,float x,float y,float z,float u,float v,float w){
            if(id==DayLights)return DayFrame(x,y,z,u,v,w);
            bool left=x<0;
            if(id==0x54ff11ab)return Math.Abs(x-(left?-.497457818:.500000522))<1e-7 &&
                Math.Abs(y-(left?.867314452:.865984611))<1e-7 &&
                Math.Abs(z-(left?-.017359767:-.008374446))<1e-7 &&
                Math.Abs(u-(left?.006538306:-.000479837))<1e-7 &&
                Math.Abs(v-(left?.023759580:.009947000))<1e-7 &&
                Math.Abs(w-(left?.999696320:.999950412))<1e-7;
            if(id==0xe43a5b78)return Math.Abs(x-(left?-.499998165:.500000935))<1e-7 &&
                Math.Abs(y-(left?.866026463:.866024864))<1e-7 &&
                Math.Abs(z-(left?-.000005233:-.000010389))<1e-7 &&
                Math.Abs(u-(left?-.000000415:-.000001875))<1e-7 &&
                Math.Abs(v-(left?-.000006282:-.000010913))<1e-7 && w==-1;
            return false;
        }
        // Validate the two measured local directions and up axes as a pair.
        // Earlier bundles used symmetric 30-degree fan angles.
        internal static bool DayFrame(float x,float y,float z,float u,float v,float w){
            if(Math.Abs(x)==.5 && y==(float)Math.Sqrt(.75) && z==0 && u==0 && v==0 && w==1)return true;
            bool left=x<0;
            return Math.Abs(x-(left?-.500042081:.499955922))<1e-7 &&
                Math.Abs(y-(left?.866001070:.866050839))<1e-7 &&
                Math.Abs(z-(left?.000102951:.000118048))<1e-7 &&
                Math.Abs(u-(left?-.000054040:-.000055837))<1e-7 &&
                Math.Abs(v-(left?-.000150084:-.000104073))<1e-7 && w==1;
        }
        internal static bool CheckLightProfiles(uint[] groups,uint[] mix,uint[] actions){
            const uint shared=0x2c8e4080,brake=0x75a1f609;
            groups=groups.Select(OpticalSlot).ToArray();
            Check(groups.Distinct().Count()==groups.Length);
            bool combinedBrake=groups.Contains(shared),tails=groups.Contains(0x2e0e0ec9u);
            bool combinedHeads=groups.Contains(SharedHeads),sideTurns=groups.Contains(SideTurns);
            bool day=groups.Contains(DayLights);
            uint[] profiles={combinedHeads?SharedHeads:SeparateHeads,DayLights,FrontTurns,RearTurns,SideTurns,0x2e0e0ec9,
                combinedBrake?shared:brake,0x9b80dbf4,0xf7ba7320,0x09e9d67c};
            Check(groups.Length>0 && groups.All(profiles.Contains) && actions.Length>0 &&
                tails==groups.Contains(0x09e9d67cu) &&
                (tails?mix.SequenceEqual(new uint[]{0xcd04e3e6,0xd597f29d}):mix.Length==0));
            if(combinedBrake || combinedHeads || sideTurns || day)Check(profiles.Where(groups.Contains).SequenceEqual(groups));
            Check(actions.Contains(DaySwitch)==day && (!day || actions[0]==DaySwitch));
            bool left=actions.Contains(LeftInterlock),right=actions.Contains(RightInterlock);
            bool front=groups.Contains(FrontTurns),dayTurns=actions.Contains(LeftDayTurn);
            // The paired 0/7 actions turn the daytime groups amber. They
            // replace the ordinary signal switches and have no front bank.
            Check(dayTurns==actions.Contains(RightDayTurn));
            if(dayTurns)Check(day && !front && (combinedHeads || groups.Contains(SeparateHeads)));
            if(left || right)Check(day && front);
            // Only the new daytime layouts require this exact action sequence.
            // Earlier uploads used several reduced switch lists.
            if(day){
                bool separate=groups.Contains(SeparateHeads);
                // A daytime-only model can also react to the main-light
                // switch. Legacy bundles omitted both linked main actions.
                bool main=separate || combinedHeads || tails || left || right || groups.Contains(0xf7ba7320u) || actions.Contains(0xe181fe9bu);
                var expected=new List<uint>{DaySwitch};
                if(main)expected.Add(0xe181fe9b);
                if(separate || combinedHeads)expected.Add(separate?0x128a4bdau:0x434730c3u);
                if(dayTurns)expected.AddRange(new uint[]{LeftDayTurn,RightDayTurn});
                else if(front || groups.Contains(RearTurns))
                    expected.AddRange(new uint[]{left?LeftInterlock:0x5923cf00u,right?RightInterlock:0xe2a609c8u});
                if(tails || groups.Contains(brake))expected.Add(0xc1bdcf61);
                if(groups.Contains(0x9b80dbf4u))expected.Add(0x1aac4206);
                expected.AddRange(new uint[]{0x070ce552,0x3838f077});
                if(main)expected.Add(0xe6e3b7e7);
                expected.AddRange(new uint[]{0x0b745b2d,0x9479d7a1});
                Check(actions.SequenceEqual(expected) && (!combinedBrake || tails) &&
                    (!sideTurns || front || dayTurns));
                return combinedBrake;
            }
            if(combinedBrake)Check(tails && actions.Contains(0xc1bdcf61u) && actions.Contains(0xe181fe9bu));
            Check(actions.Contains(0x434730c3u)==combinedHeads);
            if(combinedHeads)Check(actions.Length>=2 && actions[0]==0xe181fe9bu && actions[1]==0x434730c3u &&
                !actions.Contains(0x128a4bdau));
            if(sideTurns)Check(front &&
                actions.Contains(0x5923cf00u) && actions.Contains(0xe2a609c8u));
            return combinedBrake;
        }
        internal static void CheckHeadlightCache(uint[] groups,int heads){
            groups=groups.Select(OpticalSlot).ToArray();
            Check(groups.Contains(SharedHeads)?heads==2:
                heads==0 || (heads>0 && heads<=2 && groups.Contains(SeparateHeads)));
        }
        // Cross-check the incoming definition in both the complete and active
        // tables. Leave other cars' existing control layouts intact.
        sealed class SharedLights {
            internal string Id;
            internal int Tails,DayMask,InterlockMask;
            internal float[][] DayPositions;
            internal byte[] DayBindings;
            internal bool CombinedHeads,SideIndicators,DayTurns,RearIndicators;
        }
        // A strip needs at least two stations. Older exports can have
        // multiple independent points in the same daytime slot.
        static bool DayControl(int flag,int count){
            return flag==0 || (flag==4 && count>1);
        }
        internal static void CheckSharedLightBank(byte[] data,int start,int points,uint entries,int tails,
            bool combinedHeads,bool sideTurns,int dayMask=0,float[][] daytime=null,int coords=-1,int interlockMask=0,
            bool dayTurns=false,bool rearTurns=false){
            var keys=new HashSet<uint>();
            int detected=0;
            for(int bank=0;bank<2;bank++){
                int header=start+272*bank;
                for(int i=0;i<16;i++){
                    int row=header+16+16*i;
                    uint key=U(data,row);
                    if(key==0){Check(data[header+i]==128);continue;}
                    int first=W(data,row+8),count=W(data,row+10);
                    Check(keys.Add(key) && ((key>>7)&1)==bank && data[header+i]==(key&127) &&
                        count>0 && count<=2048 && first+count<=points);
                    int side=key==GarageNames.Meta("drlight_lf")?0:key==GarageNames.Meta("drlight_rf")?1:-1;
                    if(side<0)continue;
                    detected|=1<<side;
                    Check(DayControl(W(data,row+14),count) && (dayMask&(1<<side))!=0);
                    if(daytime==null)continue;
                    Check(coords>=0 && daytime[side]!=null);
                    var mean=new double[3];
                    for(int j=0;j<count;j++){
                        int pos=coords+(first+j)*16;
                        for(int a=0;a<3;a++){
                            float value=BitConverter.ToSingle(data,pos+4*a);
                            Check(Math.Abs(value)<=4);
                            mean[a]+=value;
                        }
                        Check(BitConverter.ToSingle(data,pos+12)==(float)((j+.5)/count));
                    }
                    for(int a=0;a<3;a++)Check(Math.Abs(mean[a]/count-daytime[side][a])<.00001);
                }
            }
            Check(keys.Count==entries && detected==dayMask);
            Check((dayMask&interlockMask)==interlockMask);
            if((interlockMask&1)!=0)Check(keys.Contains(GarageNames.Meta("indicator_lf")));
            if((interlockMask&2)!=0)Check(keys.Contains(GarageNames.Meta("indicator_rf")));
            if(tails>0)Check(!keys.Contains(GarageNames.Meta("brakelight_l")) &&
                !keys.Contains(GarageNames.Meta("brakelight_r")) &&
                new[]{"taillight_l","taillight_r"}.Count(k=>keys.Contains(GarageNames.Meta(k)))==tails);
            if(combinedHeads)Check(keys.Contains(GarageNames.Meta("headlight_l")) &&
                keys.Contains(GarageNames.Meta("headlight_r")) &&
                !keys.Contains(GarageNames.Meta("headlight_hi_l")) &&
                !keys.Contains(GarageNames.Meta("headlight_hi_r")));
            if(dayTurns){
                Check(dayMask==3 && interlockMask==0 &&
                    !keys.Contains(GarageNames.Meta("indicator_lf")) && !keys.Contains(GarageNames.Meta("indicator_rf")));
                Check(keys.Contains(GarageNames.Meta("indicator_lm"))==sideTurns &&
                    keys.Contains(GarageNames.Meta("indicator_rm"))==sideTurns);
                Check((keys.Contains(GarageNames.Meta("indicator_lr")) ||
                    keys.Contains(GarageNames.Meta("indicator_rr")))==rearTurns);
            }else if(sideTurns)Check(new[]{"indicator_lf","indicator_rf","indicator_lm","indicator_rm"}
                .All(k=>keys.Contains(GarageNames.Meta(k))));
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
            internal SharedLights CheckVehicleRecords(string id){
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
                uint[] rawGroups=LightKeys(set+16,10),mix=LightKeys(set+32,2),actions=LightKeys(set+48,16);
                bool combinedBrake=CheckLightProfiles(rawGroups,mix,actions);
                uint[] groups=rawGroups.Select(OpticalSlot).ToArray();
                bool combinedHeads=groups.Contains(SharedHeads),sideTurns=groups.Contains(SideTurns);
                bool tails=groups.Contains(0x2e0e0ec9u),plate=groups.Contains(0xf7ba7320u);
                uint hGroup=rawGroups.FirstOrDefault(k=>OpticalSlot(k)==(combinedHeads?SharedHeads:SeparateHeads));
                uint tGroup=rawGroups.FirstOrDefault(k=>OpticalSlot(k)==0x2e0e0ec9u);
                uint dGroup=rawGroups.FirstOrDefault(k=>OpticalSlot(k)==DayLights);
                int n=(int)U(Data,cache);
                bool day=groups.Contains(DayLights),dayTurns=actions.Contains(LeftDayTurn);
                Check(n>=0 && n<=(day?9:7) && Q(Data,cache)==Pair(n));
                int p=0;
                if(n==0)Check(!index.ContainsKey(source) && Q(Data,cache+8)==0);
                else{
                    p=Resolve(cache+8,source,n*64);
                    Check(Rows(source,64)==n);
                }
                int heads=0,rear=0,shared=0,plates=0,dayMask=0;
                var dayPositions=new float[2][];
                for(int j=0;j<n;j++,p+=64){
                    ulong kind=Q(Data,p+48);
                    uint preset=U(Data,p+56);
                    if(kind==0x2c9f9d6292f4c1acUL && hGroup!=0 && preset==OpticalPreset(hGroup))heads++;
                    else if(kind==0x7c78402d084a80d6UL && dGroup!=0 && preset==OpticalPreset(dGroup)){
                        float dx=BitConverter.ToSingle(Data,p+16);
                        int side=dx<0?0:1;
                        Check(day && (dayMask&(1<<side))==0 &&
                            OpticalDayFrame(dGroup,dx,BitConverter.ToSingle(Data,p+20),BitConverter.ToSingle(Data,p+24),
                                BitConverter.ToSingle(Data,p+32),BitConverter.ToSingle(Data,p+36),BitConverter.ToSingle(Data,p+40)));
                        dayMask|=1<<side;
                        dayPositions[side]=new[]{BitConverter.ToSingle(Data,p),BitConverter.ToSingle(Data,p+4),
                            BitConverter.ToSingle(Data,p+8)};
                    }
                    else if(kind==0x4a467c56b1cfc52bUL && tGroup!=0 && preset==OpticalPreset(tGroup))rear++;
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
                CheckHeadlightCache(groups,heads);
                if(OpticalSlot(hGroup)!=hGroup)Check(heads==2);
                if(OpticalSlot(tGroup)!=tGroup)Check(rear==2);
                if(OpticalSlot(dGroup)!=dGroup)Check(dayMask==3);
                Check(rear==shared && rear<=2 && (rear>0)==tails && plates==(plate?1:0));
                Check(day==(dayMask!=0));
                if(dayTurns)Check(dayMask==3);
                if(!combinedBrake && !combinedHeads && !sideTurns && !day)return null;
                return new SharedLights{Id=id,Tails=combinedBrake?rear:0,DayMask=dayMask,DayPositions=dayPositions,
                    InterlockMask=(actions.Contains(LeftInterlock)?1:0)|(actions.Contains(RightInterlock)?2:0),
                    CombinedHeads=combinedHeads,SideIndicators=sideTurns,DayTurns=dayTurns,RearIndicators=groups.Contains(RearTurns)};
            }
            internal void CheckLightControls(int variant,SharedLights lights){
                int points=(int)U(Data,variant+112);
                Check(points>0 && points<=16384 && Q(Data,variant+112)==Pair(points) && U(Data,variant+160)==2);
                int coords=Resolve(variant+120,0x34,16*points);
                CheckSharedLightBank(Data,Resolve(variant+168,0x101,544),points,U(Data,variant+164),
                    lights.Tails,lights.CombinedHeads,lights.SideIndicators,lights.DayMask,lights.DayPositions,coords,lights.InterlockMask,
                    lights.DayTurns,lights.RearIndicators);
                // The definition gives the position of each group, but its
                // average cannot distinguish different station layouts or flags.
                if(lights.DayMask!=0){
                    var rows=Daylights(variant);
                    if(lights.DayBindings==null)lights.DayBindings=rows;
                    else Check(rows.SequenceEqual(lights.DayBindings));
                }
            }
            // The class pools move when another car is disabled or replaced.
            // Compare only the resident DRL slots and their addressed point bytes.
            internal byte[] Daylights(int variant){
                if(Q(Data,variant+168)==0)return new byte[0];
                int start=Resolve(variant+168,0x101,544),mask=0;
                uint left=GarageNames.Meta("drlight_lf"),right=GarageNames.Meta("drlight_rf");
                using(var rows=new MemoryStream()){
                    for(int i=0;i<32;i++){
                        int header=start+(i/16)*272,slot=i%16,row=header+16+16*slot;
                        uint key=U(Data,row);
                        if(key!=left && key!=right)continue;
                        int bit=key==left?1:2;
                        int first=W(Data,row+8),n=W(Data,row+10),flag=W(Data,row+14),points=(int)U(Data,variant+112);
                        Check((mask&bit)==0 && ((key>>7)&1)==i/16 && Data[header+slot]==(key&127) &&
                            n>0 && n<=2048 && first+n<=points && points<=16384 && Q(Data,variant+112)==Pair(points) &&
                            U(Data,variant+160)==2 && DayControl(flag,n));
                        mask|=bit;
                        rows.WriteByte((byte)i);
                        rows.Write(Data,row,16);
                        rows.Write(Data,Resolve(variant+120,0x34,16*points)+16*first,16*n);
                    }
                    return rows.ToArray();
                }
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
            out SharedLights shared){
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
            HashSet<ulong> excluded,SharedLights shared,Dictionary<string,byte[]> retained=null){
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
                if(shared!=null && shared.Id==id)table.CheckLightControls(variant,shared);
                else{
                    byte[] prior;
                    var current=table.Daylights(variant);
                    Check(retained!=null && retained.TryGetValue(id,out prior)?current.SequenceEqual(prior):current.Length==0);
                }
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
            readonly Dictionary<string,byte[]> retained=new Dictionary<string,byte[]>(StringComparer.Ordinal);
            internal Roster(string incoming,string[] all,string[] active,string[] prior,Dictionary<string,byte[]> snapshot){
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
                // Never inherit the previous ID's flags on an in-place rebuild.
                if(snapshot!=null)foreach(var name in Classes){
                    byte[] data;
                    if(!snapshot.TryGetValue("class/"+Category(name),out data))continue;
                    var table=new Blocks(data);
                    int count=table.Rows(0x35113883,176),start=table.At(0x35113883,176);
                    for(int i=0;i<count;i++){
                        int variant=start+176*i;
                        string id;
                        if(!owners.TryGetValue(Q(data,variant+8),out id) || id==incoming ||
                            !prior.Contains(id) || !all.Contains(id))continue;
                        var days=table.Daylights(variant);
                        if(days.Length>0){Check(!retained.ContainsKey(id));retained.Add(id,days);}
                    }
                }
            }
            Dictionary<string,string> Tables(Dictionary<string,byte[]> files,string prefix,string[] ids,SharedLights shared){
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
                    var rows=CategoryCars(data,owners,geometries,excluded,shared,retained);
                    Check(rows.Count>0);
                    foreach(var id in rows){
                        Check(expected.Remove(id));
                        found.Add(id,name);
                    }
                }
                Check(expected.Count==0);
                return found;
            }
            internal void Verify(Dictionary<string,byte[]> files,string incoming,int kind,SharedLights shared=null){
                if(All.Length==0){Check(files.Count==0);return;}
                var complete=Tables(files,"",All,shared);
                if(incoming!=null)Check(complete[incoming]==Classes[kind]);
                if(Split)foreach(var pair in Tables(files,"active/",Active,shared))
                    Check(complete[pair.Key]==pair.Value);
            }
        }
        internal static Dictionary<string,byte[]> ReadRoster(string path,string sha256,string incomingId,
            string[] allIds,string[] activeIds,string[] priorIds,Dictionary<string,byte[]> snapshot=null){
            return ReadCore(path,sha256,incomingId,new Roster(incomingId,allIds,activeIds,priorIds,snapshot));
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
            SharedLights shared;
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
