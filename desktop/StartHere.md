PROJECT OASIS {VERSION}   |   Windows x64   |   Mod Your Way

数字签名 / Authenticode    {STATUS}
证书发布者 / Publisher    {PUBLISHER}
PROJECT OASIS.exe SHA-256
{DIGEST}

联系开发者、提问或分享作品 / Contact the team, ask questions or share your work
加入 Fluxer 社区 / Join PROJECT OASIS on Fluxer
https://fluxer.gg/tcIoCmYG

开始创作

完整解压，保留同目录 DLL，打开 PROJECT OASIS.exe。需要 .NET Framework 4.8 与 Edge WebView2。NotSigned 表示程序没有数字签名。请核对文件来源及发布者另行提供的校验值，保留系统防护。

图文指南（中英文） https://zzxtion.github.io/PROJECT-OASIS/guide/
Windows 版更新前先保存作品。回首页选择「查看公告 → 检查更新」。发现新版后点「一键更新」，程序会在验证更新后重启。

在 1.1.1 首页选「查看公告 → 补齐缺失文件」，可从 EXE 离线恢复同目录下缺少的文件，范围包括 3 个 DLL、说明文档和许可声明，共 11 个。已有文件不会被覆盖。缺少 WebView2 DLL 时，启动工坊就会提示补齐。若 EXE 缺失或任一文件损坏，请将完整 ZIP 解压到新文件夹。游戏资源和 WebView2 运行时需另行安装。

1. 点「编辑样车」试用 AEON E，或导入四轮车 GLB。若贴图单独存放，点「导入车辆 → 选择文件夹」，选择包含模型和贴图的文件夹。新车可自定义车型 ID 和 F4 菜单名称，点「开始调整」。用相同 ID 入库会更新旧车。
2. 确认车头、整车尺寸、座舱和驾驶侧，点「确认并查看分件」。逐扇试开车门。内衬没跟着动时，点「开门选内衬和饰条」。若选中整片车身，请先在「分件」检查能否拆开。连在一起的表面可能需要在建模软件里分件后重新导入。
3. 用「全车试灯」逐组开灯，检查方向和位置。在「座舱」用第一人称确认视野。需要为内饰选材时，先在「外观」选「原色图集」。
4. 点「检查与生成」，检查模型、内饰和交付选项。若修改了内饰，请应用后重新生成并保存作品。检查三档模型后选择「独立新增」或实验性「替换原车」。加入车库或启用替换仍需单独确认。

在「性能」中选择动力类型和声浪。打开「模拟试车」，按住 W 加速、S 制动，也可用手柄 RT 和 LT。燃油车的全油门升挡比例会写入独立新增车辆，界面按曲线末点转速乘以该比例估算升挡转速。纯电车使用单挡。

燃油车「换挡调校」中的「模拟降挡」转速只影响试车台，与「降挡候选值（实验）」互不联动。选 0.34、0.53 或 0.70 后，工坊按原值写入车辆。未设置时新车用 0.53，同 ID 覆盖保留车库原值。候选值对降挡的影响和转速换算尚未确认，需重新生成并入库后试车。

新建独立燃油车默认使用「运动原色」火焰和「高性能」整车特效组。火焰可改为蓝、红或白色，须有排气口才会写入。旧工程保留原选择。要改用新组合，在「性能 → 回火火焰」点「应用推荐」，沿用原 ID 重新生成并入库。纯电车关闭回火。实际效果由游戏决定。

Windows 版选好原车声浪后点「试听原车」。首次下载解码工具需确认。支持的燃油引擎片段或 Neon、Raiden 的电机辅助录音会随转速变化。暂不支持的车型可导入匀速 WAV / MP3 录音。录音不随作品导出。完整声浪请进游戏听。

将车辆装入游戏

我们只在 VODKA 上做过实机测试。LARP 等其他启动器仅用模拟目录检查识别逻辑。识别到文件后，仍需在游戏中确认 VISE 和车辆是否已加载。

退出游戏并备份存档和模组。在「游戏环境」点「一键配置」，按需选择以下一种方式。

使用已有 VISE

如有多个匹配项，请先按路径选择平时一起使用的启动器、VISE 和游戏目录。未识别时，点「使用已有 VISE」，选择含 vise_core.dll 和 plugins\vise-vfs.asi 的目录。安装普通模型替换包只需启用 VISE 0.9.0 的流式加载，无需指定启动器。独立新增和原色贴图还需完整的 1.0.2.1 游戏目录。

LARP 可识别主目录或 bin 下的 LARP Launcher.exe、LarpLauncher.exe 和 larp-launcher.exe。VISE 通常与 larp.exe 同在 bin 目录。工坊会读取 game-dir.txt 中的游戏路径。若路径缺失或已失效，请手动选择游戏目录。

AmericasLauncher 可识别常规配置、便携配置和 LinkedRunners 中关联的运行程序。请在启动器和工坊中选择同一个运行程序。

保留「自动同步 VISE 菜单」勾选并保存后，照常生成车辆，点「将成品加入车库」。如有 VISE Menu，工坊会在保存配置、入库、启停或删除后合并当前用户的 `%LOCALAPPDATA%\VehicleForge\addons.tsv`，备份已有文件并保留其他条目。冲突时保留车辆和原菜单，按提示处理后可在车库重试。如果宿主为游戏单独设置了 LOCALAPPDATA，请在「更改目录」中选择它使用的本地应用数据目录或其中的 VehicleForge 文件夹，核对显示路径后保存。

在「我的车库」打开选定的启动器，再自行点击 Play。工坊会保留原启动器设置、存档和缓存。通过工坊打开启动器后，可在车库查看本次 VISE 日志。如果依赖快捷方式的参数，请继续用原快捷方式。在 VISE Menu 按 Insert 或你配置的按键，打开车辆生成器，在 Installed Add-ons 中先检查注册，再生成车辆。其他菜单可以按车型编号找车。替换车按原车名查找。独立车暂时避开改装店，已有闪退记录。

配置独立车库（可选）

已有独立车库可以继续使用。若需新建，请关闭启动器并核对运行程序和游戏路径。工坊可在副本中补齐游戏设置及已核验的 VISE 0.9.0 组件。可选装 Direct3D 12，也可复制已识别的存档和预热缓存。运行程序支持原生模组时，还可选装 ViceHook 和工坊 F4 菜单。

工坊能验证匹配关系时，可将便携启动器一并复制。其他情况请在启动器中关联副本 bin 目录下的运行程序，并核对它实际使用的数据和缓存目录。副本有匹配的游戏资源、工坊菜单且已关联启动器时，可使用自定义录音和运行时观察。从车库打开启动器，自行点击 Play，保持工坊运行。若已安装工坊菜单，进游戏按 F4 或自定义快捷键检查「新增载具」。详见 README.md。

Getting started

Extract all files. Keep the DLLs next to PROJECT OASIS.exe. Requires .NET Framework 4.8 and Edge WebView2. NotSigned indicates an unsigned build. Verify the source and independently supplied checksum before use. Keep system protection enabled.

Illustrated guide in English and Chinese   https://zzxtion.github.io/PROJECT-OASIS/guide/
Save your project before updating Windows builds. On Home, choose Release notes → Check now. If a release is available, select Update now. OASIS verifies the update and restarts.

In 1.1.1, choose Home → Release notes → Restore missing files. OASIS can restore any of its 11 companion files (three DLLs, documentation and notices) offline from the EXE. Existing files stay untouched. A missing WebView2 DLL triggers a prompt at startup. If the EXE is missing or any file is damaged, extract the full ZIP into a new folder. Game files and the WebView2 Runtime require separate installation.

1. Choose Edit sample to try the AEON E or import a four-wheel GLB. For separate textures, use Import vehicle → Choose folder and include both the model and its images. For a new add-on, choose an ID and optional F4 name, then select Start editing. The same ID updates the existing car in the garage.
2. Check the front, dimensions, cabin and driving side. Choose Confirm & inspect parts and try each door. If a liner stays behind, use Pick liner or trim with door open. If the highlight includes bodywork, check the mesh in Parts first. Joined surfaces may need to be split in a modelling tool and imported again.
3. Use Test lights to check each switch. Check the view from the driver’s seat in First person. For editable cabin finishes, choose Paint → Source atlas.
4. Choose Build & check to inspect the model and finishes. Apply any finish changes, rebuild and save an .oasis project. Review the three detail levels and choose Add new or the experimental Replace option. Installation is a separate step.

In Power, choose a powertrain and sound. In Test drive, hold W or RT to accelerate and S or LT to brake. Combustion add-ons use the full-throttle upshift ratio. The last rpm on the torque curve times this ratio gives the estimated upshift rpm. Electric uses one forward gear.

For combustion cars, open Shift tuning. Downshift RPM affects only the preview and is independent of Downshift candidate (experimental). Choose 0.34, 0.53 or 0.70 to write that value to the car. If unset, new cars use 0.53 and existing cars with the same ID keep their value. The candidate’s effect on downshifts and its conversion to rpm are unconfirmed. Rebuild, install and test in game.

New combustion add-ons default to Sport flames and the Performance VFX set. Flames require an outlet. You can also choose blue, red or white. Existing projects keep their choices. To switch, go to Power → Exhaust flame, click Use recommended, then rebuild with the same ID and add the car to your garage. Electric cars have backfire disabled. The game controls the actual effect.

Select a stock sound and choose Listen to car. The first download requires your approval. Supported engine clips and Neon and Raiden motor samples follow simulated rpm. For unsupported vehicles, import a steady WAV or MP3 recording. It stays out of exported projects. Listen in game for the full mix.

Install a vehicle

We have tested only VODKA on a real installation. Detection checks for LARP and other launchers use simulated folders. Verify in the game that VISE and your vehicles actually load.

Close the game and back up saves and mods. Choose Game setup → Quick setup and use one of the following options.

Use existing VISE

If several configurations match, first choose the launcher, VISE and game paths you use together. For manual setup, choose Use existing VISE and select the folder containing vise_core.dll and plugins\vise-vfs.asi. Basic model replacements need VISE 0.9.0 with streaming enabled. A launcher is optional. Independent vehicles and original textures also require the complete 1.0.2.1 game folder.

For LARP, Quick setup checks for LARP Launcher.exe, LarpLauncher.exe or larp-launcher.exe in the package folder or bin. VISE usually sits in bin beside larp.exe. Verify the game path from game-dir.txt or select it manually.

For AmericasLauncher, Quick setup checks standard and portable configurations, including LinkedRunners. Select the same runner in the launcher and OASIS.

Save with Auto-sync VISE menu selected to merge enabled add-ons into the Windows index shown. If your host redirects LOCALAPPDATA, use Change folder to select its data root or VehicleForge subfolder. Add your car to My Garage, open your selected launcher and press Play there. OASIS preserves your launcher settings, saves and caches. You can check the current session’s VISE log in the garage. If a custom shortcut supplies arguments, use that shortcut. Check registration in VISE Menu. Avoid mod shops due to a known crash with independent cars.

Set up a separate garage (optional)

You can keep using your existing garage. To prepare a new copy, close the launcher and check the runner and game paths. OASIS can add missing game settings and verified VISE 0.9.0 components to the copy. You can also add Direct3D 12 and copy recognised saves and warm-up caches. The optional workshop F4 menu and ViceHook require a runner that loads native mods.

A portable launcher can accompany the copy if OASIS can verify the match. Otherwise, point the launcher to the runner in the copy’s bin folder. Check the data and cache paths it actually uses. Custom audio and runtime observation require matching game files, a working workshop menu and a linked launcher in the separate profile. Open the launcher from My Garage, press Play yourself and keep OASIS running. If you installed the workshop menu, press F4 or your configured key to check Add-on vehicles. See README-en.md.
