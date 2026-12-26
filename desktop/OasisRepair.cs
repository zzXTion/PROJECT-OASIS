using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Workshop {
    // This class must load with only the EXE and .NET Framework present.
    internal static class OasisRepair {
        static readonly Assembly App=typeof(OasisRepair).Assembly;
        static readonly string Root=Path.GetDirectoryName(App.Location);
        static string Text(string zh,string en){return Profile.LocalText(zh,en);}

        internal static bool Prepare(){
            try {
                var missing=new List<string>();
                foreach(string name in OasisInstaller.CompanionFiles)
                    if(name.EndsWith(".dll",StringComparison.OrdinalIgnoreCase)&&!File.Exists(Path.Combine(Root,name)))
                        missing.Add(name);
                if(missing.Count==0)return true;
                // A newly installed update must pass its own startup check.
                if(OasisInstaller.UpdateStartup)return false;
                var message=Text("启动所需的文件缺失：","Required files are missing:")+
                    "\n\n"+String.Join("\n",missing)+"\n\n"+
                    Text("现在从本程序离线补齐缺少的 DLL、说明和许可文件并继续启动吗？不会覆盖已有文件。",
                         "Restore missing DLLs, guides and notices from this app offline and continue? Existing files will be kept.");
                if(MessageBox.Show(message,Profile.AppTitle,MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)
                    return false;
                Restore();
                return true;
            } catch(Exception) {
                MessageBox.Show(Text("无法补齐文件。请将完整的 Windows ZIP 解压到新的本机可写文件夹，再运行程序。",
                    "Could not restore the files. Extract the complete Windows ZIP into a new writable local folder and try again."),
                    Profile.AppTitle,MessageBoxButtons.OK,MessageBoxIcon.Error);
                return false;
            }
        }

        static void Write(string name,Stream output){
            using(var data=App.GetManifestResourceStream("VI.Restore."+name)){
                if(data==null||data.Length==0)throw new InvalidDataException();
                if(name!="00-START-HERE.txt"){data.CopyTo(output);return;}
                // The packaging script fills these two fields after compilation.
                string digest;
                using(var sha=SHA256.Create())
                using(var file=File.OpenRead(App.Location))
                    digest=BitConverter.ToString(sha.ComputeHash(file)).Replace("-","");
                using(var reader=new StreamReader(data,Encoding.UTF8))
                using(var writer=new StreamWriter(output,new UTF8Encoding(true),4096,true))
                    writer.Write(reader.ReadToEnd().Replace("{VERSION}",FileVersionInfo.GetVersionInfo(App.Location).ProductVersion)
                        .Replace("{DIGEST}",digest));
            }
        }

        internal static int Restore(){
            OasisInstaller.CheckFolder(Root);
            bool acquired;
            using(var guard=new EventWaitHandle(false,EventResetMode.ManualReset,OasisInstaller.Gate(Root),out acquired)){
                if(!acquired)throw new IOException(Text("请等待当前更新或补齐操作完成。","An update or restore is already in progress."));
                var missing=new List<string>();
                foreach(string name in OasisInstaller.CompanionFiles)
                    if(!OasisInstaller.Regular(Path.Combine(Root,name)))missing.Add(name);
                foreach(string name in missing){
                    string temp=Path.Combine(Root,".oasis-restore-"+Guid.NewGuid().ToString("N")+".tmp");
                    bool created=false;
                    try {
                        using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            created=true;
                            Write(name,file);
                            file.Flush(true);
                        }
                        // Same-directory rename has no overwrite mode, including if
                        // another process created the destination after preflight.
                        File.Move(temp,Path.Combine(Root,name));
                        created=false;
                    } finally {
                        if(created)File.Delete(temp);
                    }
                }
                return missing.Count;
            }
        }
    }
}
