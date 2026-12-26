using System;
using System.IO;
using System.Security.Principal;
using System.Windows.Forms;

namespace Workshop {
    // The page never nominates a path. Keep the selected read-only handle
    // pinned while the editor receives this file in sequential blocks.
    internal sealed class GlbSelection : IDisposable {
        internal const int Limit=210*1024*1024;
        readonly object gate=new object();
        FileStream source;
        string key;
        static string Text(string zh,string en){return Profile.LocalText(zh,en);}
        static string Invalid {get{return Text("请选择本机上的 GLB 2.0 文件，最大 210 MiB。",
            "Choose a local GLB 2.0 file up to 210 MiB.");}}
        static string Interrupted {get{return Text("模型读取中断，请重新选择 GLB 文件。",
            "The model transfer was interrupted. Select the GLB file again.");}}
        static void Need(bool ok){if(!ok)throw new InvalidDataException(Invalid);}
        internal static bool Elevated {
            get {
                try {
                    using(var identity=WindowsIdentity.GetCurrent())
                        return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
                } catch(System.Security.SecurityException){return false;}
            }
        }
        internal object Choose(){
            Dispose();
            using(var picker=new OpenFileDialog()){
                picker.Title=Text("选择本机 GLB 模型","Choose a local GLB model");
                picker.Filter="GLB (*.glb)|*.glb";
                picker.Multiselect=false;
                picker.RestoreDirectory=true;
                picker.CheckFileExists=true;
                picker.CheckPathExists=true;
                picker.DereferenceLinks=false;
                if(picker.ShowDialog(Form.ActiveForm)!=DialogResult.OK)return null;
                return Open(picker.FileName);
            }
        }
        internal object Open(string selected){
            lock(gate){
                Dispose();
                FileStream stream=null;
                try {
                    Need(!String.IsNullOrEmpty(selected)&&selected.Length>3&&selected[1]==':'&&
                        selected[2]=='\\'&&selected.IndexOf(':',2)<0);
                    var path=Path.GetFullPath(selected);
                    Need(String.Equals(Path.GetExtension(path),".glb",StringComparison.OrdinalIgnoreCase));
                    var drive=new DriveInfo(path.Substring(0,3));
                    Need(drive.DriveType==DriveType.Fixed||drive.DriveType==DriveType.Removable);
                    var file=new FileInfo(path);
                    for(var dir=file.Directory;dir!=null;dir=dir.Parent)
                        Need(dir.Exists&&(dir.Attributes&FileAttributes.ReparsePoint)==0);
                    Need(file.Exists&&(file.Attributes&(FileAttributes.Directory|FileAttributes.ReparsePoint))==0);
                    stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan);
                    long size=stream.Length;
                    Need(size>=24&&size<=Limit);
                    using(var reader=new BinaryReader(stream,System.Text.Encoding.UTF8,true)){
                        Need(reader.ReadUInt32()==0x46546c67&&reader.ReadUInt32()==2&&reader.ReadUInt32()==size);
                        long json=reader.ReadUInt32();
                        Need(json>0&&json<=size-20&&reader.ReadUInt32()==0x4e4f534a);
                    }
                    stream.Position=0;
                    key=Guid.NewGuid().ToString("N");
                    source=stream;stream=null;
                    return new {key,name=file.Name,size};
                } catch(InvalidDataException){throw;}
                catch(UnauthorizedAccessException){throw new IOException(Text("无法读取该模型，请选择当前账户有权读取的本机副本。",
                    "Choose a local copy that your account can read."));}
                catch(IOException){throw new IOException(Interrupted);}
                finally{if(stream!=null)stream.Dispose();}
            }
        }
        internal string Read(string token,long offset,int size){
            lock(gate){
                if(source==null||token!=key||offset!=source.Position||size<=0||size>768*1024||size>source.Length-offset)
                    throw new InvalidDataException(Interrupted);
                var bytes=new byte[size];
                try {
                    int n=0;
                    while(n<size){
                        int count=source.Read(bytes,n,size-n);
                        if(count<=0)throw new EndOfStreamException();
                        n+=count;
                    }
                    if(source.Position==source.Length)Dispose();
                    return Convert.ToBase64String(bytes);
                } catch(IOException){Dispose();throw new IOException(Interrupted);}
            }
        }
        internal void Finish(string token){lock(gate){if(token==key)Dispose();}}
        public void Dispose(){
            lock(gate){
                if(source!=null)source.Dispose();
                source=null;key=null;
            }
        }
    }
}
