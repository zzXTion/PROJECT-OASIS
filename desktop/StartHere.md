PROJECT OASIS {VERSION}   |   Windows x64   |   Mod Your Way

数字签名 / Authenticode    {STATUS}
证书发布者 / Publisher    {PUBLISHER}
PROJECT OASIS.exe SHA-256
{DIGEST}

开始创作

完整解压，保留同目录 DLL，打开 PROJECT OASIS.exe。需要 .NET Framework 4.8 与 Edge WebView2。NotSigned 表示程序没有数字签名。请核对文件来源及发布者另行提供的校验值，保留系统防护。

1. 在三维展厅试开车门、换色，点「编辑样车」，或用「导入车辆」选择模型文件或文件夹。
2. 确认车头、座舱和驾驶侧，点「自动整理零件」。在车上点选部件进行调整。选「向上开」试开车门。在「座舱」选好座位，点顶部「俯视」右侧的「第一人称」，再点「在模型取点」设置位置。切换杰森和露西亚的参考坐高，检查头顶余量。
3. 点「保存作品」保留源模型和设置。点「检查与生成」并在完成页生成三档模型，按提示检查。
4. 选择「独立新增」或实验性「替换原车」。生成只做离线检查，加入车库或启用替换需要单独确认。在车库卡片上单独启停或删除独立车。替换沿用原车身份与操控。
5. 已有 VISE 时，在 Windows 版「游戏环境」点「一键配置」。选择启动器后，工坊会核对启动器的配置、相邻的游戏目录、工坊保存的路径和本机常见安装位置。多套环境可按路径选择。未识别时，点「使用已有 VISE」，手动选择实际加载 VISE 的目录，里面应有 `vise_core.dll` 和 `plugins/vise-vfs.asi`。安装纯模型替换包可仅保存 VISE 目录。独立新增与原色贴图还需选择完整的 1.0.2.1 游戏目录。安装前退出游戏并备份存档。

保留「自动同步 VISE 菜单」勾选并保存后，照常生成车辆，点「将成品加入车库」。如有 VISE Menu，工坊会在保存配置、入库、启停或删除后合并当前用户的 `%LOCALAPPDATA%\VehicleForge\addons.tsv`，备份已有文件并保留其他条目。冲突时保留车辆和原菜单，按提示处理后可在车库重试。如果宿主为游戏单独设置了 LOCALAPPDATA，请在「更改目录」中选择它使用的本地应用数据目录或其中的 VehicleForge 文件夹，核对显示路径后保存。

在「我的车库」点「打开启动器」，然后在原启动器里点 Play。未识别时可手动选择启动器的 EXE，更新或移动后需重新确认。工坊不改启动器设置、存档或缓存。如果依赖快捷方式的参数，请继续用原快捷方式。在 VISE Menu 按 Insert 或你配置的按键，打开车辆生成器，在 Installed Add-ons 中先检查注册，再生成车辆。其他菜单可以按车型编号找车。替换车按原车名查找。独立车暂时避开改装店，已有闪退记录。

6. 如果使用工坊托管的 VODKA 试车配置，先备份存档并关闭游戏和启动器。在首页「游戏环境」点「一键配置」，核对游戏 1.0.2.1 与本机已有的 VODKA 目录（包含 vodka-launcher.exe 和 vodka.exe），选择存档后点「开始配置」。启动器尚未保存设置时，确认游戏路径后可直接点「开始配置」，在独立副本中从新游戏开始。若要继承存档，请先用原启动器保存设置，再重新检测。工坊会复用已核验的 Direct3D 12，缺少的 VISE 组件只安装在独立车库。在「我的车库」启用车辆并启动试车，自行点击 Play。进入游戏按 F4（或自定义快捷键）打开「新增载具」。独立车有进入改装店闪退记录，试车先避开。详见 README.md。

Getting started

Extract all files. Keep the DLLs next to PROJECT OASIS.exe. Requires .NET Framework 4.8 and Edge WebView2. NotSigned indicates an unsigned build. Verify the source and independently supplied checksum before use. Keep system protection enabled.

1. Rotate the car, change its colour and open its doors. Choose Edit sample or import a four-wheel GLB.
2. Confirm the front, cabin and steering side. Group parts, then select components on the car. In Cabin, choose a seat. Select First person to the right of Top, then Pick surface to place the seat anchor. Compare the headroom estimates for Jason and Lucia.
3. Save an .oasis project to retain the model and settings. Build and inspect the detail levels.
4. Add a new car or create an experimental replacement using stock identity and handling. Manage individual vehicles from their garage cards. Building does not install the car.
5. To use an existing VISE installation, close the game and back up your saves. Choose Quick setup, select your launcher and check the VISE and game paths. To select a folder manually, choose Use existing VISE and look for vise_core.dll and plugins/vise-vfs.asi. For add-ons or original textures, also select the matching 1.0.2.1 game folder. Save with Auto-sync VISE menu selected to merge enabled add-ons into the Windows index shown. If your host redirects LOCALAPPDATA, use Change folder to select its data root or VehicleForge subfolder. Add your car to My Garage, choose Open launcher and press Play there. If a custom shortcut supplies arguments, use that shortcut. Check registration in VISE Menu. See README.md for details.
6. If you prefer a managed VODKA profile, back up your saves and close the game and launcher. Choose Quick setup on the home screen. Check the detected game path and select Start setup. If the launcher has no saved settings, the separate garage starts with a new game. To import existing saves, first save your settings in the original launcher and run detection again. Enable a vehicle in My Garage, open the launcher and press Play yourself. In game, press F4 (or your custom key) and choose Add-on vehicles. Avoid mod shops due to a known crash with independent cars. See README-en.md.
