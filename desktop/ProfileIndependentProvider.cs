using System;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            const string SingleProvider="plugins/"+GarageBadges.Plugin;

            static bool ProviderFile(Entry f,int format){
                if(f.Path!=SingleProvider)return false;
                Require((format==2||format==3)&&f.Before==null&&f.After==GarageBadges.Digest,Changed);
                return true;
            }
            static void PrepareProvider(InstallPlan p,Writer writer){
                Originals.RequireStandalone(p.Root);
                Require(!Has(p.Root,Originals.Dep)&&!Has(p.Root,Originals.Obsolete),Rebuild);
                byte[] single=p.Basis(SingleProvider,1024*1024);
                if(single!=null){Require(GarageFile.Hash(single)==GarageBadges.Digest,Rebuild);return;}
                using(var src=typeof(GarageBadges).Assembly.GetManifestResourceStream("VI.Badges.asi")){
                    Require(src!=null&&src.Length>0&&src.Length<=1024*1024,Rebuild);
                    using(var output=new MemoryStream()){
                        src.CopyTo(output);
                        var data=output.ToArray();
                        Require(GarageFile.Hash(data)==GarageBadges.Digest,Rebuild);
                        writer.Put(SingleProvider,data);
                    }
                }
            }
            static void CheckProvider(string root,Group g){
                Originals.RequireStandalone(root);
                Require(!Has(root,Originals.Dep)&&!Has(root,Originals.Obsolete),Rebuild);
                string single=Hash(Place(root,SingleProvider));
                Require(g.Files.Any(f=>f.Path==SingleProvider)?single==null:single==GarageBadges.Digest,Rebuild);
            }
        }
    }
}
