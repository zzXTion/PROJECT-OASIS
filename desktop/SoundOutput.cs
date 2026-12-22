using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace Workshop {
    // A private Windows waveform stream. No volume control, global settings,
    // game audio buffers or codecs are touched. Three 20 ms queue slots.
    internal sealed class SoundOutput : IDisposable {
        const int Bytes=2*SoundMixer.Frames;
        const uint Mapper=0xffffffff;
        [StructLayout(LayoutKind.Sequential,Pack=2)]
        struct Format {
            internal ushort Tag,Channels;
            internal uint Samples,BytesPerSecond;
            internal ushort BlockAlign,Bits,Extra;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Header {
            internal IntPtr Data;
            internal uint Length,Used;
            internal UIntPtr User;
            internal uint Flags,Loops;
            internal IntPtr Next;
            internal UIntPtr Reserved;
        }
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32),DllImport("winmm.dll")]
        static extern uint waveOutOpen(out IntPtr device,uint id,ref Format fmt,IntPtr callback,IntPtr context,uint flags);
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32),DllImport("winmm.dll")]
        static extern uint waveOutPrepareHeader(IntPtr device,IntPtr header,int size);
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32),DllImport("winmm.dll")]
        static extern uint waveOutWrite(IntPtr device,IntPtr header,int size);
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32),DllImport("winmm.dll")]
        static extern uint waveOutReset(IntPtr device);
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32),DllImport("winmm.dll")]
        static extern uint waveOutUnprepareHeader(IntPtr device,IntPtr header,int size);
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32),DllImport("winmm.dll")]
        static extern uint waveOutClose(IntPtr device);

        static readonly int size=Marshal.SizeOf(typeof(Header));
        static readonly int flags=(int)Marshal.OffsetOf(typeof(Header),"Flags");
        readonly IntPtr[] queue=new IntPtr[3];
        IntPtr device;
        int next,prepared;
        static void Check(uint code) {
            if(code!=0)throw new InvalidOperationException("Windows waveform output "+code);
        }
        internal SoundOutput() {
            var fmt=new Format{Tag=1,Channels=1,Samples=48000,BytesPerSecond=96000,BlockAlign=2,Bits=16};
            Check(waveOutOpen(out device,Mapper,ref fmt,IntPtr.Zero,IntPtr.Zero,0));
            try {
                for(;prepared<queue.Length;prepared++) {
                    var p=queue[prepared]=Marshal.AllocHGlobal(size+Bytes);
                    Marshal.StructureToPtr(new Header{Data=IntPtr.Add(p,size),Length=Bytes},p,false);
                    Check(waveOutPrepareHeader(device,p,size));
                }
            }catch{Dispose();throw;}
        }
        internal void Play(short[] frame) {
            var p=queue[next];
            if(frame.Length!=SoundMixer.Frames)throw new ArgumentException("Unexpected audio frame length");
            int began=Environment.TickCount;
            while((Marshal.ReadInt32(p,flags)&16)!=0) {
                if(unchecked(Environment.TickCount-began)>400)throw new TimeoutException();
                Thread.Sleep(2);
            }
            Marshal.Copy(frame,0,IntPtr.Add(p,size),frame.Length);
            Check(waveOutWrite(device,p,size));
            next=(next+1)%queue.Length;
        }
        public void Dispose() {
            if(device==IntPtr.Zero)return;
            waveOutReset(device);
            for(int i=0;i<queue.Length;i++) {
                var p=queue[i];
                // Never free memory that the device still owns.
                if(p!=IntPtr.Zero && (i>=prepared || waveOutUnprepareHeader(device,p,size)==0))
                    Marshal.FreeHGlobal(p);
            }
            waveOutClose(device);
            device=IntPtr.Zero;
        }
    }
}
