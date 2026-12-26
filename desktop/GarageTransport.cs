using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
  // Only data from this local build's verified originals is copied. A package
  // can supply nine bounded offsets in mm and a front-entry flag, never rows.
  internal static class GarageTransport {
    internal const string LayoutFile="vehiclelayoutinfo.zmt",SeatFile="vehicleseataniminfo.zmt",EntryFile="vehicleentrypointaniminfo.zmt";
    internal const string Error="独立乘员或进出位置无法验证。请检查游戏版本或重新制作车包。";
    static void Need(bool ok){GarageNames.Require(ok,Error);}
    static readonly int[] Range={220,350,250,220,350,250,1,350,500,300};
    internal static int[] Parse(Map doc,bool addon){
      object raw;
      if(!doc.TryGetValue("transport",out raw)||raw==null)return null;
      var a=raw as object[];Need(a!=null&&a.Length==10&&a.All(x=>x is int));
      var m=a.Cast<int>().ToArray();Check(m,addon);return m;
    }
    internal static void Check(int[] m,bool addon){
      if(m==null)return;
      Need(addon&&m.Length==10&&m[6]>=0&&m.Select((x,i)=>x>=-Range[i]&&x<=Range[i]).All(x=>x)&&
        (m[6]==1||m.Skip(7).All(x=>x==0))&&m.Any(x=>x!=0));
    }
    internal static bool Same(int[] a,int[] b){return a==null?b==null:b!=null&&a.SequenceEqual(b);}
    internal static bool FileName(string f){return f==LayoutFile||f==SeatFile||f==EntryFile;}
    // The original names are for reading pre-0.9.5 manifests only. Startup
    // aliases must be distinct from all global PSIN dictionaries.
    internal static string Alias(string table){
      Need(FileName(table));
      return table==SeatFile?"vishvaseats":table==EntryFile?"vishvaentries":"vishvalayouts";
    }
    internal static IEnumerable<string> Ordered(IEnumerable<GarageCar> cars){
      var use=new HashSet<string>(cars.SelectMany(car=>Files(car.Current.Transport)));
      return new[]{SeatFile,EntryFile,LayoutFile}.Where(use.Contains);
    }
    internal static IEnumerable<string> Files(int[] m){
      if(m==null)yield break;
      yield return LayoutFile;
      if(m.Take(6).Any(x=>x!=0))yield return SeatFile;
      if(m[6]!=0)yield return EntryFile;
    }
    internal static uint? PrivateKey(GarageCar car){
      return car.Current.Transport==null?(uint?)null:GarageNames.Meta("vishva_"+car.Id+"_layout");
    }
    static uint U(byte[] b,int p){return BitConverter.ToUInt32(b,p);}
    static int W(byte[] b,int p){return BitConverter.ToUInt16(b,p);}
    static ulong Q(byte[] b,int p){return BitConverter.ToUInt64(b,p);}
    static void Put(byte[] b,int p,uint v){BitConverter.GetBytes(v).CopyTo(b,p);}
    static void Ptr(byte[] b,int p,ulong v){BitConverter.GetBytes(v).CopyTo(b,p);}
    static byte[] Part(byte[] b,int p,int n){var d=new byte[n];Buffer.BlockCopy(b,p,d,0,n);return d;}
    static int Align(int n){return (n+15)&~15;}
    static uint Big(byte[] b,int p){return (uint)(b[p]<<24|b[p+1]<<16|b[p+2]<<8|b[p+3]);}
    static uint Sum(byte[] b){
      unchecked {
        uint x=0x3fac7125;
        for(int i=0;i<b.Length;i++){
          int v=i>=b.Length-12&&i<b.Length-4?0:(sbyte)b[i];
          x=(x+(uint)v)*1025u;x^=x>>6;
        }
        x*=9;return (x^(x>>11))*32769u;
      }
    }
    static byte[] Read(Stream file,int start,int n,string digest,params int[] chunks) {
      var data=new byte[n];int pos=0;
      foreach(int c in chunks){
        var bytes=new byte[c];file.Position=start;
        for(int i=0;i<c;){int k=file.Read(bytes,i,c-i);Need(k>0);i+=k;}
        start+=Align(c);int stop=Math.Min(n,pos+65536);
        if(c==stop-pos){bytes.CopyTo(data,pos);pos=stop;continue;}
        using(var z=new DeflateStream(new MemoryStream(bytes,2,c-6,false),CompressionMode.Decompress)){
          while(pos<stop){int k=z.Read(data,pos,stop-pos);Need(k>0);pos+=k;}
          Need(z.ReadByte()==-1);
        }
      }
      Need(pos==n&&GarageFile.Hash(data)==digest);return data;
    }
    // The source pools are immutable. All private rows and their children
    // point into fresh pools with the same 20-bit block IDs.
    sealed class Table {
      readonly byte[][] block,delta;
      internal readonly Dictionary<uint,int> rows=new Dictionary<uint,int>();
      readonly byte[] input;readonly int hdr,tail,pool,step,refs,root;
      internal Table(byte[] b,int count,int rowPool,int width){
        input=b;hdr=Align(8+16*count);tail=(int)Big(b,4);pool=rowPool;step=width;root=count;refs=count-1;
        Need(Big(b,0)==0x5053494e&&Big(b,b.Length-20)==0x43484b53&&Big(b,b.Length-12)==b.Length&&Big(b,b.Length-8)==Sum(b));
        block=new byte[count+1][];delta=new byte[count+1][];int next=hdr;
        for(int j=1;j<=count;j++){
          int h=8+(j-1)*16,len=checked((int)U(b,h+4));
          Need(Q(b,h+8)==0xaaaaaaaaaaaaaaaaUL&&len<=tail-next);
          block[j]=Part(b,next,len);delta[j]=new byte[0];next+=Align(len);
          if(U(b,h)==7)refs=j;
        }
        Need(next==tail&&block[root].Length==56&&Q(block[root],48)==(ulong)refs);
        int total=checked((int)U(block[root],40));
        Need(U(block[root],44)==total&&total*step==block[pool].Length&&total*8==block[refs].Length);
        for(int i=0;i<total;i++){
          Need(Q(block[refs],8*i)==Address(pool,i*step));
          rows.Add(U(block[pool],i*step+8),i*step);
        }
      }
      static ulong Address(int j,int p){return (ulong)(uint)j|((ulong)(uint)p<<20);}
      internal byte[] Slice(byte[] record,int at,int j,int n){
        ulong ptr=Q(record,at);
        Need((ptr&0xfffff)==(ulong)j&&n>0);
        int pos=checked((int)(ptr>>20));Need(pos<=block[j].Length-n);
        return Part(block[j],pos,n);
      }
      internal byte[] Row(uint tag){Need(rows.ContainsKey(tag));return Part(block[pool],rows[tag],step);}
      internal ulong Push(int j,byte[] value){
        int p=delta[j].Length;Need(value.Length>0&&p+value.Length<=4*1024*1024);
        Array.Resize(ref delta[j],p+value.Length);value.CopyTo(delta[j],p);
        return Address(j,p);
      }
      internal void Append(uint id,byte[] record){
        Need(id!=0&&!rows.ContainsKey(id)&&record.Length==step&&added.Add(id));
        Put(record,8,id);
        Push(refs,BitConverter.GetBytes(Push(pool,record)));
      }
      readonly HashSet<uint> added=new HashSet<uint>();
      internal void CopyList(byte[] row,int at,int dst,int size,Action<byte[]> edit=null){
        int n=W(row,at+8);Need(n==W(row,at+10));
        if(n==0){Need(Q(row,at)==0);return;}
        var value=Slice(row,at,dst,n*size);
        if(edit!=null)edit(value);
        Ptr(row,at,Push(dst,value));
      }
      internal byte[] Finish(byte[] template){
        Need(added.Count>0&&delta[refs].Length==8*added.Count&&delta[pool].Length==step*added.Count);
        delta[root]=new byte[184];
        Put(delta[root],40,(uint)added.Count);Put(delta[root],44,(uint)added.Count);
        Ptr(delta[root],48,(ulong)refs);
        for(int i=0;i<added.Count;i++){
          Need(Q(delta[refs],i*8)==Address(pool,i*step)&&added.Contains(U(delta[pool],i*step+8)));
        }
        return Startup(input,tail,template,delta);
      }
    }
    // A loose PSIN with the stock name is merely registered as a new stream.
    // vehiclecontent's explicit boot list reads RSC8/PRD0 dictionaries. Use
    // the local hull dictionary for its 184-byte root and embedded metadata
    // schema. All payload types, enums and namespaces come from the PSIN.
    const uint Base=0x50000000,DictionaryType=0xd25ffb01;
    static byte[] Section(byte[] src,ref int next,string kind){
      Need(System.Text.Encoding.ASCII.GetString(src,next,4)==kind);
      int n=checked((int)Big(src,next+4));
      Need(n>=8&&n<=src.Length-next);
      next+=n;return Part(src,next-n+8,n-8);
    }
    static int At(byte[] src,int field,int bytes){
      int pos=checked((int)(Q(src,field)-Base));
      Need(pos>=96&&pos<=src.Length-bytes);return pos;
    }
    static void Point(byte[] buf,int field,int pos){Ptr(buf,field,Base+(ulong)pos);}
    static byte[] Startup(byte[] input,int tail,byte[] template,byte[][] blocks){
      var shapes=Section(input,ref tail,"LSCH");
      var enums=Section(input,ref tail,"LENM");
      var names=Section(input,ref tail,"LSNS");
      Need(Section(input,ref tail,"LGID").Length==0);
      var header=Section(input,ref tail,"LRSC");
      int root=blocks.Length-1,ns=W(header,56),ne=W(header,58);
      Need(header.Length==80&&U(header,0)==0x50524430&&U(header,16)==root&&
        W(header,60)==root&&U(shapes,0)==0x70a06c31&&W(shapes,30)==2&&U(input,8+16*(root-1))==0x70a06c31);
      int desc=At(template,40,64);
      Need(U(template,desc)==0x8cf46649&&U(template,desc+32)==DictionaryType&&
        W(template,desc+30)==9&&W(template,desc+62)==4&&U(template,desc+56)==184);
      var types=new List<byte[]>();
      var members=new List<byte[]>();
      var widths=new Dictionary<uint,int>();
      for(int i=0;i<2;i++){
        int h=desc+i*32,size=16*W(template,h+30);
        types.Add(Part(template,h,32));members.Add(Part(template,At(template,h+16,size),size));
      }
      int cursor=32*ns;
      for(int i=0;i<ns;i++){
        int h=i*32,size=16*W(shapes,h+30);
        if(i==0)Need(Part(shapes,cursor,size).SequenceEqual(members[1].Take(size)));
        else{
          types.Add(Part(shapes,h,32));members.Add(Part(shapes,cursor,size));
          widths.Add(U(shapes,h),checked((int)U(shapes,h+24)));
        }
        cursor+=size;
      }
      Need(cursor==shapes.Length);
      int directory=128,schemas=directory+root*16,values=schemas+types.Count*32;
      int enumAt=values+members.Sum(m=>m.Length),namesAt=enumAt+enums.Length;
      int start=Align(namesAt+names.Length);
      for(int j=1;j<root;j++){
        if(blocks[j].Length!=0)continue;
        // An optional child pool may be unreferenced. Keep its block ID and
        // typed stride without exposing any original row through the root.
        int width=widths[U(input,8+16*(j-1))];
        Need(width>0&&width<=256);blocks[j]=new byte[width];
      }
      int sizeRaw=start+blocks.Skip(1).Sum(b=>Align(b.Length));
      // Keep all arrays in one virtual run, including very large layouts.
      int length=sizeRaw<=65536?sizeRaw:checked((sizeRaw+65535)&~65535);
      var raw=new byte[length];
      header.CopyTo(raw,16);
      Point(raw,8,96);raw[104]=1;
      Point(raw,40,schemas);Point(raw,48,enumAt);Point(raw,56,directory);Point(raw,64,namesAt);
      BitConverter.GetBytes(checked((ushort)types.Count)).CopyTo(raw,72);Ptr(raw,80,0);
      for(int i=0;i<types.Count;i++){
        int h=schemas+32*i;
        types[i].CopyTo(raw,h);Point(raw,h+16,values);
        members[i].CopyTo(raw,values);values+=members[i].Length;
      }
      Need(values==enumAt);
      enums.CopyTo(raw,enumAt);cursor=enumAt+24*ne;
      for(int i=0;i<ne;i++){
        int h=enumAt+24*i;
        Point(raw,h+8,cursor);cursor+=checked((int)U(raw,h+16)*16);
      }
      Need(cursor==namesAt);names.CopyTo(raw,namesAt);
      cursor=start;
      for(int j=1;j<=root;j++){
        int h=directory+(j-1)*16;
        Put(raw,h,j==root?DictionaryType:U(input,8+(j-1)*16));
        Put(raw,h+4,(uint)blocks[j].Length);Point(raw,h+8,cursor);
        blocks[j].CopyTo(raw,cursor);cursor+=Align(blocks[j].Length);
      }
      Need(cursor==sizeRaw);
      var result=GarageMainDefinition.Pack(raw);
      var check=Part(result,16,result.Length-16);
      Need(U(result,8)==length&&W(check,76)==root&&U(check,32)==root&&check[At(check,8,24)+8]==1);
      for(int j=1;j<=root;j++){
        int h=At(check,56,root*16)+16*(j-1),len=checked((int)U(check,h+4));
        Need(Part(check,At(check,h+8,len),len).SequenceEqual(blocks[j]));
      }
      return result;
    }
    static void Shift(byte[] row,int at,int[] m,int start,int sign){
      for(int i=0;i<3;i++){
        var f=BitConverter.ToSingle(row,at+4*i)+m[start+i]*(i==0?sign:1)/1000f;
        Need(Math.Abs(f)<10);BitConverter.GetBytes(f).CopyTo(row,at+4*i);
      }
    }
    static void Seats(Table layout,Table seat,Table info,byte[] row,string name,int[] m){
      bool[] touched=new bool[2];
      layout.CopyList(row,16,7,32,list=>{
        for(int p=0;p<list.Length;p+=32){
          layout.CopyList(list,p+8,6,12);
          if(seat==null)continue;
          uint bone=U(info.Row(U(list,p)),16);
          int i=bone==0xd4d2e46a?0:bone==0xa5e7c55c?1:-1;
          if(i<0||touched[i]||m.Skip(i*3).Take(3).All(x=>x==0))continue;
          var anim=seat.Row(U(list,p+4));var id=GarageNames.Meta(name+"_seat_"+i);
          seat.CopyList(anim,152,2,8);seat.CopyList(anim,176,1,8);
          Shift(anim,48,m,3*i,1);
          seat.Append(id,anim);Put(list,p+4,id);touched[i]=true;
        }
      });
      for(int i=0;i<2;i++)Need(touched[i]||m.Skip(i*3).Take(3).All(x=>x==0));
    }
    static void Entries(Table layout,Table entry,Table info,byte[] row,string name,ulong donor,ulong target,int[] m){
      bool[] touched=new bool[2];
      layout.CopyList(row,32,1,24,list=>{
        for(int p=0;p<list.Length;p+=24){
          layout.CopyList(list,p+8,3,8);
          if(m[6]==0)continue;
          uint door=U(info.Row(U(list,p)),16);
          int i=door==0x6801c9cc?0:door==0x98303b0f?1:-1;
          if(i<0||touched[i])continue;
          var anim=entry.Row(U(list,p+4));var id=GarageNames.Meta(name+"_entry_"+i);
          Need(Q(anim,144)==0);
          entry.CopyList(anim,184,1,8);
          bool inherited=false;
          if(Q(anim,160)!=0){
            var owner=entry.Slice(anim,160,6,24);
            entry.CopyList(owner,8,2,48,values=>{
              for(int k=0;k<values.Length;k+=48){
                Need(Q(values,k+40)==0);
                if(Q(values,k)!=donor)continue;
                Ptr(values,k,target);Shift(values,k+16,m,7,i==0?-1:1);inherited=true;
              }
            });
            Ptr(anim,160,entry.Push(6,owner));
          }
          if(!inherited)Shift(anim,32,m,7,i==0?-1:1);
          entry.Append(id,anim);Put(list,p+4,id);touched[i]=true;
        }
      });
      Need(m[6]==0||touched.All(x=>x));
    }
    // Check both ends of the game's references. Counting a row or reading back
    // the CAR field alone missed the zero-seat failure on the previous build.
    internal static Dictionary<string,uint> NativeLayouts(string game,GarageCar[] cars){
      var layouts=new Dictionary<string,uint>();
      var path=Path.Combine(game,"packs.rpf");GarageFile.Safe(path);
      using(var f=File.OpenRead(path)){
        Need(f.Length==4798213264L);
        var l=Layouts(f);var s=SeatInfo(f);var a=SeatAnimations(f);var e=DoorInfo(f);var g=DoorAnimations(f);
        foreach(var donor in cars.Select(c=>c.Current.Donor??"phoenix").Distinct()){
          uint id=GarageMainDefinition.Layout(game,donor);
          var row=l.Row(id);
          int seats=W(row,24),doors=W(row,40);
          Need(seats>0&&seats==W(row,26)&&doors>0&&doors==W(row,42));
          var positions=l.Slice(row,16,7,seats*32);var entries=l.Slice(row,32,1,doors*24);
          var drivers=new HashSet<uint>();
          for(int j=0;j<positions.Length;j+=32){
            uint seat=U(positions,j);
            if(U(s.Row(seat),16)!=0xd4d2e46a)continue;
            Need(a.rows.ContainsKey(U(positions,j+4)));
            drivers.Add(seat);
          }
          bool accessible=false;
          for(int j=0;j<entries.Length;j+=24){
            int count=W(entries,j+16);
            if(count==0||U(e.Row(U(entries,j)),16)!=0x6801c9cc)continue;
            Need(count==W(entries,j+18)&&g.rows.ContainsKey(U(entries,j+4)));
            var links=l.Slice(entries,j+8,3,count*8);
            for(int k=0;k<links.Length;k+=8)if(drivers.Contains(U(links,k+4)))accessible=true;
          }
          Need(id!=0&&drivers.Count==1&&accessible);
          layouts.Add(donor,id);
        }
      }
      return layouts;
    }
    static Table Layouts(Stream f){
      return new Table(Read(f,145313792,207392,"b35bb55169af5f1714398495168565e5bd69c73b996a92b5f1b7e570d66f32e4",18620,41669,65536,10777),9,2,160);
    }
    static Table SeatAnimations(Stream f){
      return new Table(Read(f,145453056,123624,"408db69b3318039c30c4a79dd32a8cb4170584a015afe7b5ddfad1be591a3d79",7293,32187),5,3,192);
    }
    static Table SeatInfo(Stream f){
      return new Table(Read(f,145494016,83432,"a8a6fea13561937f99a9ef7059d85ea107f6589d017eedf6ed56681309e08f1e",4466,12347),5,4,208);
    }
    static Table DoorAnimations(Stream f){
      return new Table(Read(f,145178624,238880,"3bdff5a30dccb7323503a3468f027fc9313865bc09e9b3399fa08f051e1437be",7152,6636,7509,37623),7,4,208);
    }
    static Table DoorInfo(Stream f){
      return new Table(Read(f,145240064,105256,"671d42437889c6142d75ca72b8e8be2cb417478aaa253ab926443579102f2154",8488,38392),4,1,88);
    }
    // Kept only to reproduce 0.9.5 fixtures during offline migration tests.
    // Never publish these dictionaries or use their keys as a CAR layout.
    internal static Dictionary<string,byte[]> BuildLegacyFixture(string game,GarageCar[] cars){
      var result=new Dictionary<string,byte[]>();
      var active=cars.Where(c=>c.Current.Transport!=null).ToArray();
      if(active.Length==0)return result;
      Need(active.Length<=256);
      var path=Path.Combine(game,"packs.rpf");GarageFile.Safe(path);
      Table l,a=null,s=null,g=null,e=null;
      byte[] template;
      using(var f=File.OpenRead(path)){
        Need(f.Length==4798213264L);
        template=GarageMainDefinition.StartupTemplate(f,active[0].Current.Donor??"phoenix");
        l=Layouts(f);
        if(active.Any(c=>Files(c.Current.Transport).Contains(SeatFile))){
          a=SeatAnimations(f);s=SeatInfo(f);
        }
        if(active.Any(c=>c.Current.Transport[6]==1)){
          g=DoorAnimations(f);e=DoorInfo(f);
        }
      }
      foreach(var car in active){
        var m=car.Current.Transport;Check(m,car.Route=="addon");
        string donor=car.Current.Donor??"phoenix",prefix="vishva_"+car.Id;
        var row=l.Row(GarageMainDefinition.Layout(game,donor));
        Seats(l,a,s,row,prefix,m);
        Entries(l,g,e,row,prefix,GarageNames.Model(donor),GarageNames.Model(car.Id),m);
        l.CopyList(row,56,5,8);l.CopyList(row,136,4,8);
        l.Append(PrivateKey(car).Value,row);
      }
      if(a!=null)result.Add(SeatFile,a.Finish(template));
      if(g!=null)result.Add(EntryFile,g.Finish(template));
      result.Add(LayoutFile,l.Finish(template));
      return result;
    }
  }
}
