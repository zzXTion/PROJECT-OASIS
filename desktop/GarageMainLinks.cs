using System;
using System.Collections.Generic;
using System.Linq;

namespace Workshop {
    // Isolate the two linked dictionaries together, as in Native15 Link1.
    // The caller has already checked the donor digests and changed the name and
    // owner fields. Only declared 32-bit local record IDs may be edited here.
    internal static class GarageMainLinks {
        const uint Car=0xe59aa857, Stream=0xf14244fd, Spec=0x78814510;
        const uint DictionaryTag=0xd25ffb01, Name=0xe6e17f14, Hash=0x4a;
        // External game parts, not local namespaced records. These are the
        // five Native14 hardware IDs read from the anti-theft equipment slot.
        const uint TrackerSlot=0x8c570222;
        static readonly HashSet<uint> TrackerParts=new HashSet<uint>{
            0x8bc8be8d,0x3a402c7e,0xbcd8a25f,0x6cfddd3e,0x2147f71c
        };
        static void Need(bool ok){
            GarageNames.Require(ok,"参考车的车型定义与流式部件关联不匹配，未写入游戏。");
        }
        sealed class Schema {
            internal int Size;
            internal readonly HashSet<int> Fields=new HashSet<int>();
            internal bool Named;
        }
        sealed class Block {
            internal uint Tag;
            internal int Start,Length;
        }
        sealed class Graph {
            internal readonly byte[] Bytes;
            internal readonly Dictionary<int,uint> Names=new Dictionary<int,uint>();
            readonly Dictionary<uint,Schema> schemas=new Dictionary<uint,Schema>();
            readonly Block[] blocks;
            internal uint Word(int p){return BitConverter.ToUInt32(Bytes,p);}
            ulong Long(int p){return BitConverter.ToUInt64(Bytes,p);}
            int Pointer(int cell,int bytes){
                ulong v=Long(cell);
                Need(v>=0x50000060&&bytes>0&&v<=0x50000000UL+(ulong)Bytes.Length&&
                    bytes<=Bytes.Length-(int)(v-0x50000000UL));
                return (int)(v-0x50000000UL);
            }
            Block Resolve(ulong value,int length){
                int index=(int)(value&0xfffff);
                Need(index>0&&index<blocks.Length&&(value>>20)+(ulong)length<=(ulong)blocks[index].Length);
                return blocks[index];
            }
            internal Graph(byte[] raw,uint owner){
                Bytes=raw;
                Need(raw!=null&&raw.Length>=96&&Word(16)==0x50524430);
                int count=BitConverter.ToUInt16(raw,72),table=Pointer(40,32*count);
                for(int i=0;i<count;i++){
                    int q=table+i*32,n=BitConverter.ToUInt16(raw,q+30),start=Pointer(q+16,16*n);
                    var schema=new Schema{Size=(int)Word(q+24)};
                    Need(schema.Size>0&&schema.Size<=raw.Length&&!schemas.ContainsKey(Word(q)));
                    for(int j=0;j<n;j++){
                        int f=start+16*j,off=(int)Word(f+4);
                        if(Word(f)==0x100 || Word(f+8)!=Hash)continue;
                        Need(off>=0&&off%4==0&&off<=schema.Size-4);
                        schema.Fields.Add(off);
                        if(Word(f)==Name&&off==8)schema.Named=true;
                    }
                    schemas.Add(Word(q),schema);
                }
                count=BitConverter.ToUInt16(raw,76);table=Pointer(56,16*count);
                blocks=new Block[count+1];
                for(int i=1;i<=count;i++){
                    int p=table+(i-1)*16,len=(int)Word(p+4);
                    blocks[i]=new Block{Tag=Word(p),Length=len,Start=Pointer(p+8,len)};
                }
                var root=Resolve(Word(32),184);
                Need(root.Tag==DictionaryTag&&root.Length==184);
                int at=root.Start+40,total=(int)Word(at);
                Need(total>0&&total<=raw.Length/8&&Word(at+4)==total);
                ulong first=Long(at+8);
                var refs=Resolve(first,total*8);
                Need((first>>20)==0&&refs.Tag==7&&refs.Length==total*8);
                int owners=0;
                for(int i=0;i<total;i++){
                    ulong reference=Long(refs.Start+i*8);
                    var block=Resolve(reference,12);
                    Schema schema;
                    Need(schemas.TryGetValue(block.Tag,out schema));
                    int delta=(int)(reference>>20);
                    Need(delta%schema.Size==0&&delta<=block.Length-schema.Size);
                    if(block.Tag==owner){owners++;continue;}
                    int slot=block.Start+delta+8;
                    Need(schema.Named&&Word(slot)!=0&&Word(slot)!=UInt32.MaxValue&&!Names.ContainsKey(slot));
                    Names.Add(slot,block.Tag);
                }
                Need(owners==1);
            }
            internal IEnumerable<int> HashFields(){
                for(int i=1;i<blocks.Length;i++){
                    var b=blocks[i];
                    if(b.Tag==Hash){
                        Need(b.Length%4==0);
                        for(int off=0;off<b.Length;off+=4)yield return b.Start+off;
                        continue;
                    }
                    Schema schema;
                    if(!schemas.TryGetValue(b.Tag,out schema))continue;
                    Need(b.Length%schema.Size==0);
                    for(int off=0;off<b.Length;off+=schema.Size)
                        foreach(int field in schema.Fields)yield return b.Start+off+field;
                }
            }
            // The offsets below are for typed vehicle records in 1.0.2.1.
            IEnumerable<int> Rows(uint tag){
                foreach(var row in Names)if(row.Value==tag)yield return row.Key-8;
            }
            int[] ArrayAt(int slot,uint tag,int stride){
                int n=checked((int)Word(slot));
                Need(n<=Bytes.Length/stride&&Word(slot+4)==n);
                if(n==0)return new int[0];
                ulong reference=Long(slot+8);
                var block=Resolve(reference,n*stride);
                Need(block.Tag==tag);
                int first=block.Start+(int)(reference>>20);
                return Enumerable.Range(0,n).Select(i=>first+i*stride).ToArray();
            }
            void Put(int at,uint value){Buffer.BlockCopy(BitConverter.GetBytes(value),0,Bytes,at,4);}
            internal void Trackers(bool readback){
                const uint Part=0x0caef606,Set=0xf5e9d7df,Variant=0x51019114,Preset=0xfc1c7000;
                const uint Pool=0x3aace08d,Weight=0x6442e507;
                // Checked 1.0.2.1 donors refer to shared hardware from the
                // installed parts lists. Do not guess what to remove if a
                // future donor defines local hardware or a new choice pool.
                Need(!Names.Keys.Any(i=>TrackerParts.Contains(Word(i))||Word(i)==TrackerSlot));
                foreach(int part in Rows(Part))Need(Word(part+12)!=TrackerSlot);
                foreach(int row in Rows(Preset))foreach(int pool in ArrayAt(row+48,Pool,64)){
                    Need(Word(pool)!=TrackerSlot);
                    Need(!ArrayAt(pool+8,Weight,8).Any(at=>TrackerParts.Contains(Word(at))));
                }
                foreach(uint type in new[]{Set,Variant})foreach(int row in Rows(type)){
                    int slot=row+(type==Set?16:32);
                    var list=ArrayAt(slot,Hash,4);
                    if(!list.Any(at=>TrackerParts.Contains(Word(at))))continue;
                    Need(!readback);
                    int used=0;
                    foreach(int at in list){
                        uint id=Word(at);
                        if(!TrackerParts.Contains(id))Put(list[used++],id);
                    }
                    Need(used>0);
                    Put(slot,(uint)used);Put(slot+4,(uint)used);
                    for(int i=used;i<list.Length;i++)Put(list[i],0);
                }
                if(readback)foreach(int at in HashFields())
                    Need(Word(at)!=TrackerSlot&&!TrackerParts.Contains(Word(at)));
            }
            internal void Exhaust(bool readback){
                const uint Part=0x0caef606,Set=0xf5e9d7df,Variant=0x51019114,Preset=0xfc1c7000;
                const uint Pool=0x3aace08d,Weight=0x6442e507,Deck=0xb4e27fcc;
                uint group=GarageNames.Meta("exhaust"),empty=GarageNames.Meta("null");
                var rows=Rows(Part).Where(p=>Word(p+12)==group).ToArray();
                var parts=new HashSet<uint>(rows.Select(p=>Word(p+8)));
                if(parts.Count==0)return;
                Need(!parts.Contains(empty));
                // Sets and presets do not cover dependency rules on other
                // parts (e.g. a rear bumper can still request an exhaust).
                // Disconnect only the exhaust part's typed mount list. An
                // empty list is native for trim with no mesh. Leave the
                // referenced records intact, including shared attachments.
                const uint Mount=0x77f2b89e;
                var mounts=new HashSet<uint>(Rows(Mount).Select(p=>Word(p+8)));
                foreach(int row in rows){
                    int slot=row+32;
                    var links=ArrayAt(slot,Hash,4);
                    if(links.Length==0){Need(Long(slot+8)==0);continue;}
                    Need(!readback&&links.All(at=>mounts.Contains(Word(at))));
                    Array.Clear(Bytes,slot,16);
                }
                foreach(uint type in new[]{Set,Variant})foreach(int row in Rows(type)){
                    int slot=row+(type==Set?16:32);
                    var list=ArrayAt(slot,Hash,4);
                    var keep=list.Select(Word).Where(id=>!parts.Contains(id)).ToArray();
                    if(keep.Length==list.Length)continue;
                    Need(!readback&&keep.Length>0);
                    Put(slot,(uint)keep.Length);Put(slot+4,(uint)keep.Length);
                    for(int i=0;i<list.Length;i++)Put(list[i],i<keep.Length?keep[i]:0);
                }
                foreach(int row in Rows(Preset))foreach(int pool in ArrayAt(row+48,Pool,64)){
                    if(Word(pool)!=group)continue;
                    var weights=ArrayAt(pool+8,Weight,8);
                    var deck=ArrayAt(pool+24,Deck,16);
                    Need(weights.Length>0&&weights.Length<=256&&deck.Length==1&&Word(pool+40)==0&&
                        weights.All(i=>Word(i)==empty||parts.Contains(Word(i))));
                    var picks=ArrayAt(deck[0],0x11,1);
                    Need(picks.Length>0&&picks.All(i=>Bytes[i]<weights.Length));
                    int index=Array.FindIndex(weights,i=>Word(i)==empty);
                    if(index<0){
                        // Some presets are fixed or require a choice. Replace
                        // just one local choice with the game's empty sentinel.
                        Need(!readback);index=0;Put(weights[0],empty);
                    }
                    for(int i=0;i<weights.Length;i++){
                        uint value=i==index?0x42c80000u:0u; // 100.0f or 0.0f
                        if(readback)Need(Word(weights[i]+4)==value);
                        else Put(weights[i]+4,value);
                    }
                    foreach(int at in picks){
                        if(readback)Need(Bytes[at]==index);
                        else Bytes[at]=(byte)index;
                    }
                }
            }
        }
        internal static void SuppressTrackers(byte[] main){
            new Graph(main,Car).Trackers(false);
            new Graph(main,Car).Trackers(true);
        }
        internal static void SuppressExhaust(byte[] main){
            new Graph(main,Car).Exhaust(false);
            new Graph(main,Car).Exhaust(true);
        }
        static Graph[] Pair(byte[] main,byte[] stream){
            return new[]{new Graph(main,Car),new Graph(stream,Stream)};
        }
        internal static void Apply(byte[] main,byte[] stream,string donor,string id){
            var graphs=Pair(main,stream);
            uint baseSpec=GarageNames.Meta(donor+"_base_spec");
            var map=new Dictionary<uint,uint>();
            var targets=new HashSet<uint>();
            foreach(var g in graphs)foreach(var row in g.Names){
                uint key=g.Word(row.Key);
                string suffix=row.Value==Spec&&key==baseSpec?"base_spec":key.ToString("x8");
                uint value=GarageNames.Meta(id+"_"+suffix);
                // Different record types can legitimately share a name in the donor.
                if(map.ContainsKey(key)){Need(map[key]==value);continue;}
                // No local CAR or stream record may alias a shared tracker.
                Need(!TrackerParts.Contains(key)&&key!=TrackerSlot&&
                    !TrackerParts.Contains(value)&&value!=TrackerSlot);
                Need(value!=0&&value!=UInt32.MaxValue&&targets.Add(value));
                map.Add(key,value);
            }
            Need(map.ContainsKey(baseSpec)&&!targets.Overlaps(map.Keys));
            // Preserve borrowed handling, HUD, lamps and TXD. Lookup by membership
            // also preserves repeated part links and stock external references.
            var changes=new List<Tuple<Graph,int,uint>>();
            foreach(var g in graphs){
                var touched=new HashSet<int>();
                foreach(int slot in g.HashFields()){
                    uint value;
                    if(!map.TryGetValue(g.Word(slot),out value))continue;
                    Need(touched.Add(slot));
                    changes.Add(Tuple.Create(g,slot,value));
                }
                Need(touched.IsSupersetOf(g.Names.Keys));
            }
            foreach(var edit in changes)
                Buffer.BlockCopy(BitConverter.GetBytes(edit.Item3),0,edit.Item1.Bytes,edit.Item2,4);
        }
        internal static void CheckUnique(byte[] main,byte[] stream,HashSet<uint> prior){
            var keys=new HashSet<uint>();
            foreach(var g in Pair(main,stream))foreach(int slot in g.Names.Keys)keys.Add(g.Word(slot));
            GarageNames.Require(!prior.Overlaps(keys),"新增车辆的内部部件编号与其他车辆冲突，请更换车型代号。");
            prior.UnionWith(keys);
        }
    }
}
