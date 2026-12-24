using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            // Windows 1.0.2.1 game_common.dat581.rel. Only the metadata pages are read.
            // The input is always the local stock archive. Never rebase an unknown mod.
            // Format reference: github.com/Puyodead1/gta6-reverse-engineering/blob/main/docs/audio_rel_format.md
            internal sealed class AudioCatalog {
                internal const int Length=19947076;
                const int FirstDirectory=12620156,IndexCount=115183,AliasCount=16041;
                const string Digest="4be33648f35b01a16078319e5d39a129c1c868fe2d95bed22282d814a250b143";
                // DeflateStream can read ahead across aligned pages. Give each stream
                // its precise local range and cap the inflated page at 64 KiB.
                static readonly int[] PageLengths={
                    5053,4554,9743,7235,6010,5475,4697,5704,5883,5517,5120,5212,16382,14023,11414,11999,
                    10467,12484,12213,11792,11665,12066,12083,11103,10932,10605,12367,10719,11384,12690,12125,14034,
                    11700,11911,11528,12012,13296,13001,14098,12912,12225,11256,12055,13385,11503,10092,10481,10405,
                    10772,11392,12093,12431,10530,11390,11972,12001,10977,11147,11091,11949,11323,11425,11871,10240,
                    9296,10677,9515,7774,11674,7881,9789,10598,8963,11079,7982,12323,11152,12240,11963,12382,
                    12150,9959,12172,11043,11826,11800,12536,12447,12017,12645,10170,9705,11250,8378,9336,10381,
                    11896,11852,8691,13776,18617,16949,15861,18066,17863,9163,16091,15222,4741,11446,15691,16587,
                    16427,18222,21784,21140,18787,10665,9126,21021,17189,16503,14225,19254,22512,20986,7989,4380,
                    4082,3518,6947,6921,11797,4183,8131,9513,9744,6725,5773,7911,5777,4795,5604,6120,
                    5150,5806,4881,5830,5549,5214,6170,5477,5106,10273,12819,13048,14647,13140,30185,27565,
                    17857,13037,9402,8201,8855,12580,9024,11050,11902,11386,11558,11288,13388,10549,9803,11614,
                    9466,8137,8506,8508,8530,5656,9329,9284,9008,10078,8827,8932,35404,41325,41230,41210,
                    48083,61286,61360,60472,59411,59575,62678,62640,62233,60379,59418,60860,62547,62818,61134,60384,
                    59613,57148,57040,47711,39424,57409,57403,57482,57434,57433,57411,57384,57402,57421,57391,57400,
                    57395,57481,59184,61143,61107,61169,61163,61133,61122,61124,61094,61154,61128,61124,61148,61145,
                    61074,61061,61144,61133,61153,61168,61141,50276,25075,24998,24893,25076,24979,26135,24136,19749,
                    21448,20290,20362,20251,21471,23874,20699,36436,40400,40325,40294,39658,39782,39688,39181,40210,
                    40453,39321,39727,40209,38327,24162,23394,23766,23708,23366,23519,23354,23339,26524,23791,19972,
                    20684,20079,20146,20106,20111,20235,20339,20366,20646,21188,23183,22043,19772,20030,19999,17613,
                    6698
                };
                static string VersionError {get{return LocalText(
                    "无法核对 1.0.2.1 的车辆音频表。请检查游戏目录中的 audio.rpf，或将声浪改为未指定。",
                    "Cannot verify the 1.0.2.1 vehicle audio table. Check audio.rpf in your game folder or leave engine audio unspecified.");}}
                static void Check(bool ok){Require(ok,VersionError);}
                static byte[] ReadStock(string game){
                    string file=Path.Combine(game,"audio.rpf");
                    GarageFile.Safe(file);
                    Check(File.Exists(file));
                    byte[] raw=new byte[Length];
                    using(var stream=File.OpenRead(file)){
                        Check(stream.Length==28543454672L && Vice.ReadOnlyGameAsset(stream));
                        stream.Position=622592;
                        using(var input=new BinaryReader(stream)){
                            int start=0;
                            foreach(int length in PageLengths){
                                var packed=input.ReadBytes((length+15)&~15);
                                Check(packed.Length>=length);
                                using(var part=new MemoryStream(packed,2,length-6,false))
                                using(var zip=new DeflateStream(part,CompressionMode.Decompress)){
                                    int end=Math.Min(start+65536,raw.Length);
                                    while(start<end){
                                        int n=zip.Read(raw,start,end-start);Check(n>0);start+=n;
                                    }
                                    Check(zip.ReadByte()<0);
                                }
                            }
                            Check(stream.Position==7655552 && start==Length);
                        }
                    }
                    Check(GarageFile.Hash(raw)==Digest);
                    return raw;
                }
                static int I(byte[] b,int p){return BitConverter.ToInt32(b,p);}
                static uint U(byte[] b,int p){return BitConverter.ToUInt32(b,p);}
                static ulong Key(byte[] b,int p,int width){return width==8?U(b,p):BitConverter.ToUInt64(b,p);}
                static int Compare(ulong a,ulong b,bool global){
                    if(global && (a&255)!=(b&255))return (a&255).CompareTo(b&255);
                    return a.CompareTo(b);
                }
                // File-level indexes are bucketed by low byte. Type directories
                // are strictly numeric. Both store offsets relative to byte 8.
                static int Lookup(byte[] b,int table,int width,ulong key,bool global=true){
                    int lo=0,hi=I(b,table)-1;
                    while(lo<=hi){
                        int mid=(lo+hi)/2,pos=table+4+width*mid;
                        int cmp=Compare(Key(b,pos,width),key,global);
                        if(cmp==0)return 8+I(b,pos+width-4);
                        if(cmp<0)lo=mid+1;else hi=mid-1;
                    }
                    return -1;
                }
                readonly byte[] stock;
                readonly int n32,n64,d32,d64,external,refs;
                readonly Dictionary<uint,uint> targets=new Dictionary<uint,uint>();
                readonly Dictionary<uint,int> externalIndex=new Dictionary<uint,int>();
                static int Next(byte[] b,int table,int width){return table+4+I(b,table)*width;}
                internal AudioCatalog(string game){
                    stock=ReadStock(game);
                    Check(I(stock,0)==581);
                    n32=Next(stock,Next(stock,8+I(stock,4),1),1);
                    n64=Next(stock,n32,8);
                    external=Next(stock,Next(stock,Next(stock,Next(stock,n64,12),4),4),4);
                    refs=Next(stock,external,8);
                    Check(I(stock,n32)==IndexCount && I(stock,n64)==IndexCount && Next(stock,refs,4)==Length);
                    d32=Lookup(stock,n32,8,0x18f47622);
                    d64=Lookup(stock,n32,8,0x11120a65);
                    Check(d32>FirstDirectory && d64>d32 && I(stock,d32)==Int32.MaxValue && I(stock,d64)==Int32.MaxValue &&
                        I(stock,d32+4)==AliasCount && I(stock,d64+4)==AliasCount);
                    for(int i=0;i<I(stock,external);i++){
                        int p=external+4+8*i;
                        if(I(stock,p+4)==1)externalIndex[U(stock,p)]=i;
                    }
                    foreach(string source in GarageNames.StockVehicleIds.Concat(new[]{"default_car"})){
                        uint key=GarageNames.Meta(source),target=key;
                        int at=Lookup(stock,n32,8,key);
                        Check(at>0 && at==Lookup(stock,n64,12,GarageNames.Model(source)));
                        // Some original models are themselves aliases. Follow them
                        // to the native object, never publish a chain of aliases.
                        if(I(stock,at)==218){
                            int index=I(stock,at+4);
                            Check(index>=0 && index<I(stock,external));
                            int p=external+4+index*8;Check(I(stock,p+4)==1);
                            target=U(stock,p);at=Lookup(stock,n32,8,target);
                        }
                        Check(at>0 && new[]{9,14,21,66,72,73}.Contains(I(stock,at)));
                        targets.Add(key,target);
                    }
                }

                sealed class Row {
                    internal uint Name,Target;
                    internal ulong Model;
                    internal int Offset,Reference;
                    internal ulong Key(int width){return width==8?Name:Model;}
                }
                // 8 bytes in the alias body, two indexes of each width and a
                // reference-table offset. The external target is shared per root.
                static int Relocate(int old,int count,int first,int second){
                    return old<FirstDirectory?old:old+count*(8+(old>first?8:0)+(old>second?12:0));
                }
                void Merge(BinaryWriter w,int table,int width,Row[] rows,bool global){
                    var sorted=(Row[])rows.Clone();
                    Array.Sort(sorted,(x,y)=>Compare(x.Key(width),y.Key(width),global));
                    int count=I(stock,table),next=0;
                    w.Write(count+rows.Length);
                    for(int i=0;i<count||next<sorted.Length;){
                        int at=table+4+i*width;
                        if(next<sorted.Length && (i==count ||
                            Compare(sorted[next].Key(width),Key(stock,at,width),global)<0)){
                            var r=sorted[next++];
                            if(width==8)w.Write(r.Name);else w.Write(r.Model);
                            w.Write(r.Offset-8);
                        }else{
                            w.Write(stock,at,width-4);
                            int position=I(stock,at+width-4)+8;
                            w.Write((global?Relocate(position,rows.Length,d32,d64):position)-8);
                            i++;
                        }
                    }
                }
                internal byte[] Build(KeyValuePair<string,uint>[] selected){
                    Check(selected.Length>0 && selected.Length<=32);
                    var rows=new Row[selected.Length];
                    var bindings=new Dictionary<uint,int>();
                    var extra=new List<uint>();
                    for(int i=0;i<selected.Length;i++){
                        var pair=selected[i];
                        GarageNames.CheckTarget(pair.Key,true);
                        uint target;
                        Require(targets.TryGetValue(pair.Value,out target),LocalText(
                            "所选声浪不在当前游戏的原车音频目录中。","The selected engine audio is not in this game's stock audio catalog."));
                        var row=rows[i]=new Row{Name=GarageNames.Meta(pair.Key),Model=GarageNames.Model(pair.Key),
                            Offset=FirstDirectory+8*i,Target=target};
                        Require(row.Name!=0 && row.Model!=0 && Lookup(stock,n32,8,row.Name)<0 && Lookup(stock,n64,12,row.Model)<0 &&
                            !rows.Take(i).Any(r=>r.Name==row.Name||r.Model==row.Model),LocalText(
                                "车型 ID 与音频目录冲突，请更换车型 ID。","The model ID conflicts with the audio catalog. Choose a different ID."));
                        if(!externalIndex.TryGetValue(target,out row.Reference) && !bindings.TryGetValue(target,out row.Reference)){
                            row.Reference=I(stock,external)+extra.Count;
                            bindings.Add(target,row.Reference);extra.Add(target);
                        }
                    }
                    int n=rows.Length;
                    byte[] result=new byte[Length+52*n+8*extra.Count];
                    using(var stream=new MemoryStream(result,true))
                    using(var w=new BinaryWriter(stream)){
                        w.Write(581);w.Write(I(stock,4)+28*n);
                        w.Write(stock,8,FirstDirectory-8);
                        foreach(var row in rows){w.Write(218);w.Write(row.Reference);}
                        int cursor=FirstDirectory;
                        foreach(int width in new[]{8,12}){
                            int table=(width==8?d32:d64)+4;
                            w.Write(stock,cursor,table-cursor);
                            Merge(w,table,width,rows,false);
                            cursor=Next(stock,table,width);
                        }
                        w.Write(stock,cursor,n32-cursor);
                        Merge(w,n32,8,rows,true);Merge(w,n64,12,rows,true);
                        cursor=Next(stock,n64,12);
                        w.Write(stock,cursor,external-cursor);
                        w.Write(I(stock,external)+extra.Count);
                        w.Write(stock,external+4,refs-external-4);
                        foreach(uint target in extra){w.Write(target);w.Write(1);}
                        w.Write(I(stock,refs)+n);w.Write(stock,refs+4,Length-refs-4);
                        foreach(var row in rows)w.Write(row.Offset+4);
                        Check(stream.Position==result.Length);
                    }
                    int a=n32+28*n,m=n64+36*n,e=external+48*n;
                    int subA=Lookup(result,a,8,0x18f47622),subM=Lookup(result,a,8,0x11120a65);
                    Check(subA==d32+8*n && subM==d64+16*n && Next(result,Next(result,e,8),4)==result.Length);
                    foreach(var row in rows){
                        Check(Lookup(result,a,8,row.Name)==row.Offset && Lookup(result,m,12,row.Model)==row.Offset &&
                            Lookup(result,subA+4,8,row.Name,false)==row.Offset && Lookup(result,subM+4,12,row.Model,false)==row.Offset);
                        int p=e+4+I(result,row.Offset+4)*8;
                        Check(I(result,row.Offset)==218 && U(result,p)==row.Target && I(result,p+4)==1 &&
                            Lookup(result,a,8,row.Target)==Lookup(stock,n32,8,row.Target));
                    }
                    return result;
                }
                // Recognise an earlier stand-alone set only if every addition
                // belongs to this garage and regenerating it gives identical bytes.
                // Never use offsets or sizes from an unverified overlay for writes.
                internal bool Recognises(byte[] existing,KeyValuePair<string,uint>[] choices){
                    if(existing.Length<Length+52 || existing.Length>Length+60*32)return false;
                    int growth=I(existing,4)-I(stock,4);
                    if(growth<28 || growth>28*32 || growth%28!=0)return false;
                    int n=growth/28,table=n32+growth;
                    if(existing.Length<Length+52*n || I(existing,table)!=IndexCount+n)return false;
                    var matching=choices.Select(pair=>new {pair,at=Lookup(existing,table,8,GarageNames.Meta(pair.Key))})
                        .Where(x=>x.at>=FirstDirectory && x.at<FirstDirectory+8*n).OrderBy(x=>x.at).Select(x=>x.pair).ToArray();
                    return matching.Length==n && Build(matching).SequenceEqual(existing);
                }
            }
        }
    }
}
