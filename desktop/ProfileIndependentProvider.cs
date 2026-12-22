using System;
using System.IO;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            const string ParkedProvider="plugins/"+GarageRomaTextures.RomaPlugin;
            const string CombinedProvider="plugins/"+GarageRomaTextures.Plugin;
            const string SingleProvider="plugins/"+GarageBadges.Plugin;

            // A generated archive never contains a provider. Only the two
            // pinned resources in this build can be put in the inventory.
            static bool ProviderFile(Entry f,int format){
                if(f.Path!=ParkedProvider&&f.Path!=CombinedProvider&&f.Path!=SingleProvider)return false;
                Require(format==2||format==3,Changed);
                if(f.Path==ParkedProvider)Require(f.After==null&&f.Before==GarageRomaTextures.RomaDigest,Changed);
                else Require(f.Before==null&&f.After==(f.Path==SingleProvider?GarageBadges.Digest:GarageRomaTextures.Digest),Changed);
                return true;
            }
            static void PrepareProvider(InstallPlan p,Writer writer){
                byte[] combined=p.Basis(CombinedProvider,1024*1024),single=p.Basis(SingleProvider,1024*1024);
                byte[] original=p.Basis(ParkedProvider,1024*1024);
                if(combined!=null||single!=null){
                    Require(original==null&&(combined==null?GarageFile.Hash(single)==GarageBadges.Digest:
                        single==null&&GarageFile.Hash(combined)==GarageRomaTextures.Digest),Rebuild);
                    return;
                }
                if(original!=null){
                    Require(GarageFile.Hash(original)==GarageRomaTextures.RomaDigest&&p.MenuText.StartsWith("roma\t",StringComparison.Ordinal),Rebuild);
                    writer.Put(ParkedProvider,null,original);
                    writer.Put(CombinedProvider,GarageRomaTextures.Bytes());
                    return;
                }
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
                string combined=Hash(Place(root,CombinedProvider)),single=Hash(Place(root,SingleProvider));
                var old=Hash(Place(root,ParkedProvider));
                if(g.Files.Any(f=>f.Path==CombinedProvider)){
                    Require(combined==null&&single==null&&old==GarageRomaTextures.RomaDigest,Rebuild);
                    GarageRomaTextures.ValidateSource(root);
                    return;
                }
                Require(old==null,Rebuild);
                if(g.Files.Any(f=>f.Path==SingleProvider))Require(combined==null&&single==null,Rebuild);
                else Require(combined==GarageRomaTextures.Digest&&single==null||single==GarageBadges.Digest&&combined==null,Rebuild);
            }
        }
    }
}
