// Offline only. Compile with desktop/*.cs and /main:Workshop.OpticalReadback.
// The input is a series of in-memory JS writer outputs, one PRD per line.
using System;
using System.Reflection;
namespace Workshop {
    internal static class OpticalReadback {
        static int Main(){
            var t=typeof(IndependentUpload).GetNestedType("Blocks",BindingFlags.NonPublic);
            const BindingFlags flags=BindingFlags.NonPublic|BindingFlags.Instance;
            var ctor=t.GetConstructor(flags,null,new Type[]{typeof(byte[]),typeof(uint)},null);
            var read=t.GetMethod("CheckVehicleRecords",flags);
            string line;
            int n=0,bad=0;
            while((line=Console.ReadLine())!=null){
                bool reject=line[0]=='-';
                var data=Convert.FromBase64String(line.Substring(1));
                try{
                    var table=ctor.Invoke(new object[]{data,0xd25ffb01u});
                    read.Invoke(table,new object[]{"vi_optics_test"});
                    if(reject)throw new Exception("Accepted wrong optical cache at row "+n);
                }catch(TargetInvocationException e){
                    if(!reject||!(e.InnerException is InvalidOperationException))throw;
                    ++bad;
                }
                ++n;
            }
            Console.WriteLine("Desktop optical definitions: "+(n-bad)+" accepted, "+bad+" rejected");
            return n>0&&bad>0?0:1;
        }
    }
}
