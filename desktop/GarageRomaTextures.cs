using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Workshop {
    // Read-only preflight. The fixed dependency rows in badges/roma.hpp are
    // valid only for these three Roma 75 models and the two matching ADDs.
    // GarageBadges independently checks the installed Workshop inventory.
    internal static class GarageRomaTextures {
        internal const string Plugin="workshop-combined.asi";
        internal const string Digest="185c9cf1bc717bdd03fbeadf9f8c87cf07ef32c420208f458f3ebb4ba2f7b15d";
        internal const string Resource="VI.Combined.asi";
        internal const string RomaPlugin="roma-deps.asi";
        internal const string RomaDigest="393ca026e4a81585f6c0b09fdc1b29b32a09cefcc468c01406104fdfa89be8a1";

        [StructLayout(LayoutKind.Sequential)]
        struct NativeInfo {
            public uint Attr,CreatedLo,CreatedHi,ReadLo,ReadHi,WriteLo,WriteHi,Volume,SizeHi,SizeLo,Links,IdHi,IdLo;
        }
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool GetFileInformationByHandle(SafeFileHandle handle,out NativeInfo info);
        static void Check(string root,string relative,string digest){
            string path=Path.Combine(root,relative);
            string message="合并贴图所需的文件缺失、版本不同或存在链接，未启动："+relative;
            GarageFile.Safe(path);
            GarageNames.Require(File.Exists(path),message);
            using(var stream=File.OpenRead(path)){
                NativeInfo info;
                GarageNames.Require(GetFileInformationByHandle(stream.SafeFileHandle,out info) &&
                    info.Links==1 && (info.Attr&(uint)FileAttributes.ReparsePoint)==0 &&
                    stream.Length>0 && stream.Length<=32*1024*1024 && GarageFile.Hash(stream)==digest,message);
            }
        }
        internal static void Validate(string root){
            GarageNames.Require(!String.IsNullOrWhiteSpace(root) && Path.IsPathRooted(root),"缺少试车配置目录。");
            string combined=Path.Combine(root,"plugins",Plugin);
            GarageFile.Safe(combined);
            GarageNames.Require(!File.Exists(combined)&&!Directory.Exists(combined),"合并贴图组件位置已被占用，请检查上一次试车是否正常结束。");
            Check(root,Path.Combine("plugins",GarageBadges.Plugin),GarageBadges.Digest);
            ValidateSource(root);
        }
        internal static void ValidateSource(string root){
            Check(root,Path.Combine("plugins",RomaPlugin),RomaDigest);
            Check(root,@"mods\stream\addon\roma.zft","b923f646b21451f8760c04d73b0d61ed6c0b372145bf7fc1bf1f65f51c07582c");
            Check(root,@"mods\stream\addon\roma_mid.zft","a93680287fb0dff32e046012bf73b70a09ecfc76cb91957a416fb561206907ac");
            Check(root,@"mods\stream\addon\roma_hi.zft","749b693743b9ae6239a4a52818b16f893e9fabcb33f7a154a8d4a75d482e6613");
            Check(root,@"mods\textures\790-roma-color.dgtex","5c53ee3ede54e9d1e4a9555f4a237025bea68e70232a128b6adbb96f5ee1d0c6");
            Check(root,@"mods\textures\791-roma-normal.dgtex","a7bd720b4444015efad958361c101d47069ca3625d64eccc5e655f46860e8f80");
        }
        internal static byte[] Bytes(){
            const string message="工坊内置的合并贴图组件缺失或校验失败。";
            using(var source=typeof(GarageRomaTextures).Assembly.GetManifestResourceStream(Resource)){
                GarageNames.Require(source!=null && source.Length>0 && source.Length<=1024*1024,message);
                using(var output=new MemoryStream()){
                    source.CopyTo(output);
                    var data=output.ToArray();
                    GarageNames.Require(GarageFile.Hash(data)==Digest,message);
                    return data;
                }
            }
        }
    }
}
