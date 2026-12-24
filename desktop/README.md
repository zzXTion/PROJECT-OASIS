# PROJECT OASIS

**Mod Your Way**

[Explore OASIS](https://zzxtion.github.io/PROJECT-OASIS/) · [Open the vehicle editor](https://zzxtion.github.io/PROJECT-OASIS/vehicles/) · [Fluxer community](https://fluxer.gg/tcIoCmYG) · [Download for Windows x64](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) · [Release notes](https://github.com/zzXTion/PROJECT-OASIS/releases/latest)

PROJECT OASIS helps you make your own game mods. Start with vehicles. You can edit a model in your browser, then use the Windows app to manage your garage and test your creation in the game.

## 选择独立车辆的动力和操控

打开「性能 → 套用原车」，按名称、车型 ID 或类别查找 170 款四轮陆地载具。预览时仍使用当前设置。点「应用参数」后，车辆继承所选原车的基础动力、变速箱、悬挂和操控，使用原车车重，同时保留自己的 ID、模型和轮位。默认联动声浪。动力类型匹配时，取消「随原车声浪」可以沿用手动选择的声音。

试车台的转速、车速和峰值功率都是估算。原车模式保留游戏的原始曲线和齿比。切回「手动调教」会恢复先前的手动参数。两套选择都可随作品保存。含原车继承记录的车库请用 1.0.3 或更新版本管理。替换原车时仍沿用替换目标的操控。

## 手动调教和模拟试车

先选「燃油车」或「纯电车」，再选原车声浪。在左侧「模拟试车」按住油门看车速和转速，松开后按住刹车。键盘用 W 或 ↑ 加速、S 或 ↓ 制动，手柄用 RT 加速、LT 制动。

Windows 版选好原车声浪后，点「试听原车」即可试听本机 1.0.2.1 支持的燃油引擎片段或 Neon、Raiden 的电机辅助录音。首次使用需确认从 PyPI 下载 imageio-ffmpeg 0.6.0（31.2 MB），缓存约占 88 MB。片段随模拟转速变化。完整的动态混音请进游戏听。网页端或暂不支持的车型可导入本机匀速录音（WAV / MP3）辅助试听。音高和音量随转速变化，录音不随作品导出。

燃油车可在「换挡调校」调整全油门升挡点。工坊把升挡比例、变速箱最高速度和升降挡延迟写入独立新增车辆。升挡转速按扭矩曲线末点转速乘以升挡比例估算。纯电车使用单挡，可选 Neon 或 Raiden 电机音色，隐藏换挡、回火和涡轮设置。

燃油车「换挡调校」中的「模拟降挡」转速只影响试车台，与「降挡候选值（实验）」互不联动。选 0.34、0.53 或 0.70 后，工坊按原值写入车辆。未设置时新车用 0.53，同 ID 覆盖保留车库原值。候选值对降挡的影响和转速换算尚未确认，需重新生成并入库后试车。

新建独立燃油车默认使用「运动原色」火焰和「高性能」整车特效组。火焰可改为蓝、红或白色，须有排气口才会写入。旧工程保留原选择。要改用新组合，在「性能 → 回火火焰」点「应用推荐」，沿用原 ID 重新生成并入库。纯电车关闭回火。实际效果由游戏决定。

## Stock handling for independent cars

In **Power → Use stock car**, search 170 four-wheel land vehicles by name, ID or class. Select **Apply settings** to inherit the original drivetrain, mass, suspension and handling. Your model, wheel positions and ID stay intact. Matching audio is on by default. Clear **Use stock sound** to keep a compatible manual sound. The bench estimates speed, rpm and power.

Choose **Manual** to restore your own settings. Projects retain both choices. Use 1.0.3 or later to manage garages containing stock setups. Replacements keep the target vehicle’s handling.

## Manual tuning and test drive

Choose **Combustion** or **Electric** and select a sound. In **Test drive**, hold **W** to accelerate and **S** to brake.

On Windows, choose **Listen to car** to preview a supported engine clip or a Neon or Raiden motor sample from your local 1.0.2.1 game files. The clip follows simulated rpm. Listen in game for the full dynamic mix. On the web or for unsupported vehicles, import a local WAV or MP3 recorded at steady rpm. Pitch and volume follow the simulation. Exported projects exclude the recording.

For combustion add-ons, **Shift tuning** writes the full-throttle upshift ratio, gearbox maximum speed and shift delays to the car. Multiply the last rpm on the torque curve by that ratio to estimate the upshift rpm. Electric uses one forward gear.

For combustion cars, open **Shift tuning**. **Downshift RPM** affects only the preview and is independent of **Downshift candidate (experimental)**. Choose 0.34, 0.53 or 0.70 to write that value to the car. If unset, new cars use 0.53 and existing cars with the same ID keep their value. The candidate’s effect on downshifts and its conversion to rpm are unconfirmed. Rebuild, install and test in game.

New combustion add-ons default to **Sport** flames and the **Performance** VFX set. Flames require an outlet. You can also choose blue, red or white. Existing projects keep their choices. To switch, go to **Power → Exhaust flame**, click **Use recommended**, then rebuild with the same ID and add the car to your garage. Electric cars have backfire disabled. The game controls the actual effect.

## Make your first vehicle

1. Extract the entire Windows ZIP to a folder you can write to. Keep the DLLs together with `PROJECT OASIS.exe` and run it. The app requires .NET Framework 4.8 and Microsoft Edge WebView2.
2. Choose **Edit sample** to try the showroom car or **Import vehicle** to open your own GLB. Check the wheels, doors and seats, then save your project as an `.oasis` file.
3. Open **Check and deliver** to inspect your build. For help with parts, lighting, physics and garage setup, see the [vehicle guide](README-en.md).

## Install through your existing VISE setup

**We have tested only VODKA on a real installation.** For LARP and other launchers, detection checks use simulated folders. Finding files does not confirm that the game loads VISE or your vehicles.

1. Close the game and back up saves and mods. Choose **Game setup → Quick setup**. If several configurations appear, select the launcher, VISE and game paths you use together. If detection misses yours, choose **Use existing VISE** and select the folder containing `vise_core.dll` and `plugins/vise-vfs.asi`. You can install vehicles without linking a launcher.
   - **LARP** — Quick setup checks for `LARP Launcher.exe`, `LarpLauncher.exe` or `larp-launcher.exe` in the package folder or `bin`. VISE usually sits beside `bin\larp.exe`. Confirm the game path from `game-dir.txt` or select the game folder manually.
   - **AmericasLauncher** — Quick setup checks standard and portable profiles, including `LinkedRunners`. Choose the same runner in the launcher and in OASIS.
2. For basic replacement ZIPs, use **Import package**. For independent vehicles or original textures, also select your **1.0.2.1** game folder. Choose **Save and open garage**. Open your GLB or `.oasis`, build, and choose **Add this build to garage**. The offline ZIP alone does not contain the shared game tables.
3. With VISE Menu installed, leave **Auto-sync VISE menu** selected to update the displayed Windows index on save and after vehicle changes. OASIS backs up an existing index before replacing it and preserves other entries. If a conflict blocks sync, resolve it and retry in **My Garage**. You can turn off automatic sync and sync manually.
4. In **My Garage**, open the selected launcher and press **Play** there. OASIS starts it in its own folder and preserves your settings, saves and caches. You can check the VISE log for this session in the garage. If you need a shortcut with custom arguments or skipped launcher selection, start the game as usual.
5. Find replacements by stock name. In VISE Menu, use Insert or your configured key, then **Vehicle Menu → Installed Add-ons → Check registration** before spawning. A different menu may use the model ID. Check visibility, driving and collision in the game. Avoid mod shops with independent vehicles due to a known crash.

This mode targets [VISE 0.9.0 streaming](https://github.com/letilav0/VISE/blob/v0.9.0/docs/vfs-modding-guide.md). A missing bundle manifest leaves the version unverified. OASIS cannot tell from the files whether your host loads the plugins. If the host overrides `LOCALAPPDATA`, its [menu index](https://github.com/letilav0/VISE/blob/v0.9.0/docs/vehicle-addons.md) may differ from the path shown in setup. Choose **Change folder**, select the local application data folder used by that host or its VehicleForge subfolder, review the displayed path and save. See [the Windows guide](README-en.md) for layout and texture requirements.

## Optional separate garage

When switching VODKA versions, choose **Copy progress from another garage** in **Quick setup**. Check the version, timestamp and source folder first. OASIS offers the latest story save from active save folders in other independent garages for the same game folder. The copy is independent and excludes the other garage's launcher files, mods and shader cache. Existing progress is kept by default. To change it later, open game settings and select a save in the test drive section.

You can keep using your existing garage. To prepare a separate copy, close the game and launcher, then open **Quick setup**. OASIS can fill in missing game settings and add verified VISE 0.9.0 components to the copy. You can also add Direct3D 12, copy recognised saves and warm-up caches, and install ViceHook with the workshop F4 menu if your runner supports native mods.

OASIS can include a portable launcher when it can verify the match. Otherwise, point your launcher to the runner in the copy’s `bin` folder. Confirm the data and cache paths used by the launcher before playing.

For custom audio and runtime observation, the copy needs matching game files, a working workshop menu and a linked launcher. From **My Garage**, enable the vehicle and open that launcher. Press **Play** yourself and keep OASIS running. In the game, press **F4** or your configured key to find **Add-on vehicles**.

## Keep OASIS up to date

If your copy predates the repository rename, [download the current Windows build](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) once and extract it to a new folder. Older versions cannot follow the update feed to its new address.

After that, open **Release notes** under **Import vehicle** and choose **Check now**. Save your work before choosing **Update now**. OASIS verifies the package and restarts.

## Feedback

Join the [PROJECT OASIS community on Fluxer](https://fluxer.gg/tcIoCmYG) to contact the team, ask for help or share your vehicle.

[Report a bug](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=bug.yml) or [suggest a feature](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=idea.yml). GitHub issues are public. Leave out personal details, game files and saves.
