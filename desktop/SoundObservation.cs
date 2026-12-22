using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Workshop {
  internal static partial class Profile {
    // The Lua host only receives numbers and a random session id. No executable
    // or path from the project is ever placed in the scripts directory.
    internal sealed class Observer {
      const string Mod="VishvaObserve",Relative=@"mods\scripts\"+Mod;
      static readonly string[] names={"seat_base_lf_mover","seat_base_lf","seat_dside_f","seat_back_lf","steeringwheel",
        "seat_pside_f","headlight_l","headlight_r","door_droop_dside_f","door_dside_f","doorcard_dside_f","handle_dside_f",
        "mirror_l","door_droop_pside_f","door_pside_f","doorcard_pside_f","handle_pside_f","mirror_r"};
      static byte[] Script(){
        using(var f=typeof(Profile).Assembly.GetManifestResourceStream("VI.Observe.lua"))
        using(var m=new MemoryStream()){f.CopyTo(m);return m.ToArray();}
      }
      static bool Valid(string s){
        if(s.Length>131072)return false;
        var rows=s.Split('\n');
        return rows.Length>=3&&rows.Last()==""&&Regex.IsMatch(rows[0],@"\AVO1 [a-f0-9]{12}\z")&&
          rows.Skip(1).Take(rows.Length-2).All(row=>Regex.IsMatch(row,@"\A[a-f0-9]{16}(?: (?:-1|[0-9]{1,4})){18}\z"));
      }
      // Both 0.9.3 and 0.9.4 shipped the same exact script. Never replace
      // hand-edited observers or another mod that happens to share the name.
      const string Prior="bfc84b0c1bb7c45d799a92197b929066d702ee98dfffe8292c2f73bcf4471617";
      const string Prior095="ee83ed10f376f5d632cd1cad6852787da6fd5a7528f32f5782baa063e8212eb3";
      // The 0.9.6 through 0.10.3 observer predates driver bone sampling.
      const string Prior096="d104d118e54776e0d56c908548ffb568ec49870cf5c2148fc8b4713efde2e92e";
      const int Size096=6201;
      static bool Familiar(byte[] data,byte[] program){
        return data.SequenceEqual(program)||(data.Length==3744&&GarageFile.Hash(data)==Prior)||
          (data.Length==5719&&GarageFile.Hash(data)==Prior095)||
          (data.Length==Size096&&GarageFile.Hash(data)==Prior096);
      }
      internal static bool Known(string folder){
        if(Path.GetFileName(folder)!=Mod||Local(folder)==""||!Directory.Exists(folder))return false;
        try{
          byte[] program=Script();
          return Directory.EnumerateFileSystemEntries(folder).Count()==2&&Has(folder,"main.lua")&&Has(folder,"models.txt")&&
            Familiar(Vice.Read(Join(folder,"main.lua"),Math.Max(Size096,program.Length),true),program)&&
            Valid(Utf8.GetString(Vice.Read(Join(folder,"models.txt"),131072,true)));
        }catch(InvalidOperationException){return false;}
      }
      internal static void Publish(string root,string data){
        string folder=Join(root,Relative);
        bool exists=Directory.Exists(folder);
        if(!exists&&data==null)return;
        var warning=LocalText("运行观察目录有其他文件，请先检查 VishvaObserve。","Check the existing VishvaObserve folder before enabling drive observations.");
        Require(Local(folder)!=""&&!File.Exists(folder)&&(!exists||Known(folder)),warning);
        if(data==null){
          File.Delete(Join(folder,"models.txt"));File.Delete(Join(folder,"main.lua"));Directory.Delete(folder,false);
          return;
        }
        Require(Valid(data),warning);
        Folder(root,@"mods\scripts");
        var relative=@"WorkshopSession\observe-"+Guid.NewGuid().ToString("N");
        Folder(root,relative);
        var stage=Join(root,relative);
        File.WriteAllText(Join(stage,"models.txt"),data,Utf8);
        if(exists){
          Require(Known(folder),warning);
          var path=Join(folder,"main.lua");
          var program=Script();
          var previous=Vice.Read(path,Math.Max(Size096,program.Length),true);
          Require(Familiar(previous,program),warning);
          if(!program.SequenceEqual(previous)){
            File.WriteAllBytes(Join(stage,"main.lua"),program);
            File.Replace(Join(stage,"main.lua"),path,null);
          }
          File.Replace(Join(stage,"models.txt"),Join(folder,"models.txt"),null);
          Directory.Delete(stage,false);
        }else{
          File.WriteAllBytes(Join(stage,"main.lua"),Script());
          Require(Local(stage)==stage&&Local(folder)==folder&&!Directory.Exists(folder),warning);
          Directory.Move(stage,folder);
        }
        Require(Known(folder),warning);
      }
      // GarageResource.Verify has checked names, parents and all three indices.
      // Invert each orthonormal inverse bind directly for a vehicle-space baseline.
      internal static int[][] Rig(byte[] data,int[] plates=null){
        Func<int,int> ptr=i=>checked((int)(BitConverter.ToUInt64(data,i)-0x50000000UL)+16);
        int sk=ptr(ptr(16+24)+24),count=BitConverter.ToUInt16(data,sk+108),bones=ptr(sk+40),inv=ptr(sk+48);
        int[][] points=new int[names.Length][];
        for(int i=0;i<count;i++){
          int start=ptr(bones+i*80+48),end=Array.IndexOf(data,(byte)0,start);
          if(end<=start||end-start>127)continue;
          string name=Encoding.ASCII.GetString(data,start,end-start);
          if(plates!=null && (name=="plate_f"||name=="plate_r"))plates[name=="plate_f"?0:1]=i;
          int id=Array.IndexOf(names,name);
          if(id<0||points[id]!=null)continue;
          Func<int,double> f=j=>BitConverter.ToSingle(data,inv+i*64+4*j);
          int[] v=new int[7];v[0]=i;
          for(int j=0;j<3;j++){
            double mm=-1000*(f(j*4)*f(12)+f(j*4+1)*f(13)+f(j*4+2)*f(14));
            double axis=f((id==6||id==7?1:2)+4*j);
            if(!(Math.Abs(mm)<12000&&Math.Abs(axis)<1.01)){v=null;break;}
            v[1+j]=(int)Math.Round(mm);v[4+j]=(int)Math.Round(axis*10000);
          }
          points[id]=v;
        }
        return points;
      }
      // Only active plate leaves can change their place in the stock order.
      // Remove their new positions, then reinsert their original positions.
      // Hidden (aliased) plates never move independently of the other bones.
      static string StockIndices(string donor,int[][] data,int[] plates){
        int[] stock;
        Require(GarageRegistration.StockPlateSlots.TryGetValue(donor,out stock),GarageTransport.Error);
        var original=new List<int>();
        for(int side=0;side<2;side++)if(plates[side]>=0){
          Require(stock[side]>0,GarageTransport.Error);
          original.Add(stock[side]);
        }
        original.Sort();
        return String.Join(" ",data.Select(v=>{
          if(v==null)return "-1";
          int index=v[0]-plates.Count(p=>p>=0&&p<v[0]);
          foreach(int position in original)if(index>=position)index++;
          return index.ToString();
        }));
      }
      readonly string root,token=Guid.NewGuid().ToString("N").Substring(0,12);
      readonly Dictionary<string,object> targets=new Dictionary<string,object>();
      readonly HashSet<string> required=new HashSet<string>();
      readonly DateTime began=DateTime.UtcNow;
      readonly DateTime mountCreated;
      readonly long mountStart;
      readonly HashSet<string> seenMounts=new HashSet<string>();
      internal Observer(string path){
        root=path;
        var file=Join(root,"vise.log");
        if(IsFile(file)){
          var info=new FileInfo(file);
          mountCreated=info.CreationTimeUtc;
          mountStart=info.Length;
        }
      }
      internal string Config(IEnumerable<GarageCar> cars,Func<GarageCar,byte[]> load,Func<string,uint> readLayout=null){
        var rows=new Dictionary<string,string>();
        var active=cars.Where(c=>c.Enabled).OrderBy(c=>c.Route=="addon"?1:0).ToArray();
        var donors=new HashSet<string>(active.Where(c=>c.Route=="addon").Select(c=>c.Current.Donor??"phoenix"));
        foreach(var car in active){
          // ObservationRig returns the verified <model>.zft from the original
          // package. Match the installer once, never transform an installed rig.
          var raw=load(car);
          if(car.Route=="addon"&&car.Current.Transport!=null){
            raw=(byte[])raw.Clone();
            GarageSeatBinding.Apply(raw,"base",car.Current.Transport);
          }
          var plates=new[]{-1,-1};
          var data=Rig(raw,plates);
          if(data.All(x=>x==null))continue;
          string id=GarageNames.Model(car.Id).ToString("x16");
          var indices=String.Join(" ",data.Select(v=>v==null?"-1":v[0].ToString()));
          rows[id]=indices;
          string donor=car.Route=="addon"?car.Current.Donor??"phoenix":"";
          string reference=donor!=""?donor:donors.Contains(car.Id)?car.Id:"";
          string original=reference!=""&&readLayout!=null?readLayout(reference).ToString("x8"):"";
          targets[id]=new {name=car.Current.DisplayName,model=car.Id,bones=data,donor,layout=original,transport=car.Current.Transport};
          // Keep the installed model's observed indices. Its stock comparison
          // car may use a different numbering after a native plate was moved.
          if(donor!=""){
            required.Add("vehiclecontent.zmt");
            var key=GarageNames.Model(donor).ToString("x16");
            if(!rows.ContainsKey(key)){
              rows[key]=StockIndices(donor,data,plates);
              targets[key]=new {name=donor,model=donor,stock=true,layout=original};
            }
          }
        }
        Independent.ObservationRigs(root,(car,raw,layout)=>{
          var data=Rig(raw);
          if(data.All(v=>v==null))return;
          rows.Add(car.Key,String.Join(" ",data.Select(v=>v==null?"-1":v[0].ToString())));
          targets.Add(car.Key,new {name=car.DisplayName,model=car.Id,bones=data,layout=layout.ToString("x8")});
          required.Add("vehiclecontent.zmt");
        });
        return rows.Count==0?null:"VO1 "+token+"\n"+String.Concat(rows.Select(x=>x.Key+" "+x.Value+"\n"));
      }
      string Tail(string name){
        var file=Join(root,name);
        if(!IsFile(file)||File.GetLastWriteTimeUtc(file)<began.AddSeconds(-1))return "";
        using(var s=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
          if(!Vice.SingleFile(s))return "";
          long offset=name=="vise.log"&&File.GetCreationTimeUtc(file)==mountCreated&&s.Length>=mountStart?mountStart:0;
          s.Position=Math.Max(offset,s.Length-384*1024);
          byte[] b=new byte[s.Length-s.Position];
          int n=s.Read(b,0,b.Length);
          return Utf8.GetString(b,0,n);
        }
      }
      internal object Status(){
        try{
          string prefix="ViceMenu: Lua "+Mod+": VO1 "+token+" ",raw=Tail(@"mods\ViceHook.log");
          int end=raw.LastIndexOf('\n');
          raw=end<0?"":raw.Substring(0,end);
          var lines=new List<string>();
          var spawned=new HashSet<string>();
          bool ready=false,stopped=false;
          foreach(var row in raw.Split('\n')){
            if(ready&&row.Length<=512&&row.Contains("VIWorkshop: spawn id=")){
              var hit=Regex.Match(row,@"\] VIWorkshop: spawn id=[a-z0-9_]+ verified=1 key=([a-fA-F0-9]{16}) reason=ok\r?$");
              string model=hit.Groups[1].Value.ToLowerInvariant();
              if(hit.Success&&targets.ContainsKey(model))spawned.Add(model);
            }
            int at=row.IndexOf(prefix,StringComparison.Ordinal);
            if(at<0||row.Length>512)continue;
            string item=row.Substring(at+prefix.Length).TrimEnd('\r');
            if(item=="ready"){ready=true;continue;}
            if(item=="stopped"){stopped=true;continue;}
            if(item.Length<20||item.Length>220||!targets.ContainsKey(item.Substring(0,16)))continue;
            lines.Add(item);
          }
          string mount=required.Count==0?"":Tail("vise.log");
          string[] mounted;
          lock(seenMounts){
            foreach(var f in required)if(!seenMounts.Contains(f)&&Regex.IsMatch(mount,@"\[stream:intercepted_at_mount\] (?:[^\r\n]*[/\\])?"+Regex.Escape(f)+@" \(",RegexOptions.IgnoreCase))seenMounts.Add(f);
            mounted=seenMounts.ToArray();
          }
          var recent=lines.Skip(Math.Max(0,lines.Count-1200)).ToArray();
          var keys=new HashSet<string>(recent.Select(row=>row.Substring(0,16)));
          keys.UnionWith(spawned);
          return new {ready=ready||lines.Count>0,stopped,targets=targets.Where(x=>keys.Contains(x.Key)).ToDictionary(x=>x.Key,x=>x.Value),
            lines=recent,spawned=spawned.ToArray(),mounted,total=required.Count};
        }catch(IOException){return new {busy=true};}catch(UnauthorizedAccessException){return new {busy=true};}
      }
    }
    static partial void PrepareObservation(string home,Report d,bool enable,ref Func<object> read){
      string root=d.pair.runner;
      if(!enable||!DynamicMenu(root)||Vice.Inventory(d,Vice.Target(home,d))!="installed"){
        Observer.Publish(root,null);
        if(enable)read=()=>new {noMenu=true};
        return;
      }
      var store=new GarageStorage(root,home);
      var info=new Observer(root);
      string data=info.Config(store.Book.Cars,car=>GaragePackage.ObservationRig(store.Archive(car.Current.Sha),car),
        donor=>GarageMainDefinition.Layout(d.pair.game,donor));
      Observer.Publish(root,data);
      if(data!=null)read=info.Status;
    }
  }
}
