using System;
using System.IO;
using System.Drawing;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: AssemblyTitle(Workshop.Profile.AppTitle)]
[assembly: AssemblyCompany("zzXTion")]
[assembly: AssemblyDescription("PROJECT OASIS · by zzXTion")]
[assembly: AssemblyVersion("1.1.1.0")]
[assembly: AssemblyProduct(Workshop.Profile.AppTitle)]
namespace Workshop
{
    internal static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            // The rollback copy can cross MAX_PATH even when the installed
            // vehicle fits. Opt into the .NET 4.8 long-path implementation.
            AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
            AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
            if(OasisInstaller.TryRun(args))return;
            // Keep this entry point free of WebView types until its local DLLs exist.
            if((args.Length==0||args[0]!="--mcp")&&!OasisRepair.Prepare()) {
                Environment.ExitCode=1;
                return;
            }
            RunApp(args);
        }
        // The update helper runs from a private directory without WebView2.
        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static void RunApp(string[] args)
        {
            if(args.Length!=0&&args[0]=="--mcp"){
                if(args.Length==1)McpStdio.Run();
                else Environment.ExitCode=2;
                return;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VI-Vehicle-Workshop");
            try {
                Directory.CreateDirectory(home);
                using (var main = new Shell(home, args)) Application.Run(main);
            } catch(Exception ex) {
                MessageBox.Show(ex.Message,Profile.AppTitle,MessageBoxButtons.OK,MessageBoxIcon.Error);
            }
        }
    }
    internal sealed class Shell : Form
    {
        const string Page = "https://vi.workshop.invalid/";
        const string FluxerInvite = "https://fluxer.gg/tcIoCmYG";
        readonly WebView2 view = new WebView2();
        readonly Bridge bridge;
        readonly string home;
        bool active, pageReady;
        bool? lastForeground;
        void SyncForeground() {
            if(!pageReady || IsDisposed || Disposing || view.IsDisposed)return;
            bool show=active && Visible && WindowState!=FormWindowState.Minimized;
            if(lastForeground==show)return;
            var core=view.CoreWebView2;
            if(core==null || core.Source!=Page)return;
            core.PostWebMessageAsString(show?"{\"foreground\":true}":"{\"foreground\":false}");
            lastForeground=show;
        }
        public Shell(string folder,string[] args) {
            home=folder;
            bridge=new Bridge(home,args);
            var releases=new OasisUpdates(home);
            bridge.CheckUpdate=manual=>Task.Run(()=>releases.Check(manual));
            bridge.InstallUpdate=version=>{
                IProgress<int> progress=new Progress<int>(n=>{
                    if(!IsDisposed&&!view.IsDisposed&&view.CoreWebView2!=null&&view.CoreWebView2.Source==Page)
                        view.CoreWebView2.PostWebMessageAsString("{\"updateProgress\":"+n+"}");
                });
                return Task.Run(()=>{
                    var zip=releases.Download(version,progress.Report);
                    try{OasisInstaller.Start(zip,releases.Sha256,version);}
                    finally{
                        // The helper owns a verified copy after the hand-off.
                        foreach(var path in new[]{zip,zip+".json"})try{File.Delete(path);}
                            catch(IOException){}catch(UnauthorizedAccessException){}
                    }
                });
            };
            Text=Profile.AppTitle+" "+Profile.BuildVersion;
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode=AutoScaleMode.Dpi;
            AutoScaleDimensions=new SizeF(96,96);
            var work=Screen.PrimaryScreen.WorkingArea;
            Size=new Size(Math.Min(1500,work.Width),Math.Min(970,work.Height));
            MinimumSize=new Size(Math.Min(work.Width,1040),Math.Min(work.Height,690));
            StartPosition=FormStartPosition.CenterScreen;
            BackColor=Color.FromArgb(13,16,20);
            view.DefaultBackgroundColor=BackColor;
            view.Dock=DockStyle.Fill;
            Controls.Add(view);
            // A game on a second monitor may take focus without hiding this window.
            Activated+=(s,e)=>{active=true;SyncForeground();};
            Deactivate+=(s,e)=>{active=false;SyncForeground();};
            Resize+=(s,e)=>SyncForeground();
            VisibleChanged+=(s,e)=>SyncForeground();
            Shown+=Start;
            FormClosing+=(s,e)=>{
                if(bridge.Important){e.Cancel=true;return;}
                if(bridge.Dirty && MessageBox.Show(this,Profile.LocalText("当前工程尚未保存，确定退出吗？","Exit without saving this project?"),Profile.AppTitle,
                    MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)e.Cancel=true;
            };
            FormClosed+=(s,e)=>{Profile.StopSound();bridge.Dispose();};
        }
        async void Start(object sender,EventArgs e) {
            try {
                var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(home,"WebView"));
                await view.EnsureCoreWebView2Async(env);
                var core=view.CoreWebView2;
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.AreDefaultContextMenusEnabled=false;
                core.Settings.IsStatusBarEnabled=false;
                core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                core.Settings.IsWebMessageEnabled=true;
                core.Settings.IsPasswordAutosaveEnabled=false;
                core.Settings.IsGeneralAutofillEnabled=false;
                core.NavigationStarting+=(s,n)=>n.Cancel=n.Uri!=Page;
                core.FrameNavigationStarting+=(s,n)=>n.Cancel=true;
                core.NewWindowRequested+=(s,n)=>{
                    n.Handled=true;
                    if(!n.IsUserInitiated || core.Source!=Page || n.Uri!=FluxerInvite)return;
                    try {
                        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(FluxerInvite){UseShellExecute=true});
                    } catch(SystemException) {
                        MessageBox.Show(this,Profile.LocalText("无法打开默认浏览器。请手动访问以下邀请链接。","Could not open the default browser. Open this invite link manually.")+"\n"+FluxerInvite,
                            Profile.AppTitle,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                    }
                };
                core.PermissionRequested+=(s,p)=>p.State=CoreWebView2PermissionState.Deny;
                core.AddWebResourceRequestedFilter(Page+"*",CoreWebView2WebResourceContext.All);
                core.WebResourceRequested+=(s,r)=>{
                    if(r.Request.Uri==Page && r.ResourceContext==CoreWebView2WebResourceContext.Document)
                        r.Response=env.CreateWebResourceResponse(Assembly.GetExecutingAssembly().GetManifestResourceStream("VI.html"),200,"OK",
                            "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
                    else r.Response=env.CreateWebResourceResponse(null,404,"Not Found","");
                };
                core.WebMessageReceived+=Receive;
                bridge.McpMessages=new Progress<McpFrame>(message=>{
                    if(!message.Revoked&&!IsDisposed&&!view.IsDisposed&&core.Source==Page)
                        core.PostWebMessageAsString(message.Json);
                });
                core.NavigationStarting+=(s,n)=>{
                    if(n.Cancel)return;
                    pageReady=false;lastForeground=null;bridge.DisconnectAi();
                };
                core.NavigationCompleted+=(s,n)=>{
                    pageReady=n.IsSuccess;SyncForeground();
                    if(pageReady&&bridge.UiReady)OasisInstaller.Ready();
                };
                core.ProcessFailed+=(s,failed)=>{pageReady=false;bridge.DisconnectAi();};
                Profile.WarmProgress=new Progress<int>(percent=>{
                    if(!IsDisposed && !view.IsDisposed && core.Source==Page)
                        core.PostWebMessageAsString("{\"warmProgress\":"+percent+"}");
                });
                await core.AddScriptToExecuteOnDocumentCreatedAsync("window.__VI_SYSTEM_LANGUAGE='"+Profile.UiLanguage+"';window.__VI_FOREGROUND=false;");
                core.Navigate(Page);
            } catch(Exception ex) {
                if(MessageBox.Show(this,Profile.LocalText("无法启动界面，请检查 Microsoft Edge WebView2 Runtime。\n是否从微软下载官方安装程序？下载后请手动运行。\n","The interface could not start. Check Microsoft Edge WebView2 Runtime.\nDownload the official installer from Microsoft? Run it after downloading.\n")+ex.Message,Profile.AppTitle,MessageBoxButtons.YesNo,MessageBoxIcon.Warning)==DialogResult.Yes){
                    try{System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703"){UseShellExecute=true});}
                    catch{MessageBox.Show(this,Profile.LocalText("请访问 https://developer.microsoft.com/microsoft-edge/webview2/ 下载运行库。","Download the runtime at https://developer.microsoft.com/microsoft-edge/webview2/"));}
                }
                Close();
            }
        }
        async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
            if(e.Source!=Page || view.CoreWebView2.Source!=Page)return;
            string request;
            try{request=e.TryGetWebMessageAsString();}catch{return;}
            var result=await bridge.Reply(request);
            if(bridge.RestartPending){if(!IsDisposed&&!Disposing)Close();return;}
            if(bridge.UiReady&&pageReady)OasisInstaller.Ready();
            if(!IsDisposed&&!view.IsDisposed&&result!=null&&view.CoreWebView2.Source==Page)
                view.CoreWebView2.PostWebMessageAsString(result);
        }
    }
}
