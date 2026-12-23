# PROJECT OASIS

**Mod Your Way**

[Explore OASIS](https://zzxtion.github.io/PROJECT-OASIS/) · [Open the vehicle editor](https://zzxtion.github.io/PROJECT-OASIS/vehicles/) · [Download for Windows x64](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) · [Release notes](https://github.com/zzXTion/PROJECT-OASIS/releases/latest)

PROJECT OASIS helps you make your own game mods. Start with vehicles. You can edit a model in your browser, then use the Windows app to manage your garage and test your creation in the game.

## Make your first vehicle

1. Extract the entire Windows ZIP to a folder you can write to. Keep the DLLs together with `PROJECT OASIS.exe` and run it. The app requires .NET Framework 4.8 and Microsoft Edge WebView2.
2. Choose **Edit sample** to try the showroom car or **Import vehicle** to open your own GLB. Check the wheels, doors and seats, then save your project as an `.oasis` file.
3. Open **Check and deliver** to inspect your build. For help with parts, lighting, physics and garage setup, see the [vehicle guide](README-en.md).

## Install through your existing VISE setup

1. Exit the game and back up saves. Under **Game setup**, choose **Quick setup**. If there are several matches, check the launcher, VISE folder and game path before selecting one. For a manual setup, choose **Use existing VISE** and pick the active folder containing `vise_core.dll` and `plugins/vise-vfs.asi`. A launcher is optional for installation.
2. For basic replacement ZIPs, use **Import package**. For independent vehicles or original textures, also select your **1.0.2.1** game folder. Choose **Save and open garage**. Open your GLB or `.oasis`, build, and choose **Add this build to garage**. The offline ZIP alone does not contain the shared game tables.
3. With VISE Menu installed, leave **Auto-sync VISE menu** selected to update the displayed Windows index on save and after vehicle changes. OASIS backs up an existing index before replacing it and preserves other entries. If a conflict blocks sync, resolve it and retry in **My Garage**. You can turn off automatic sync and sync manually.
4. In **My Garage**, choose **Open launcher** and press Play in the launcher. If detection misses your launcher, select its executable and save. OASIS opens it in its own folder without adding arguments or changing saves, settings or caches. If you normally use a shortcut with custom arguments, keep using that shortcut.
5. Find replacements by stock name. In VISE Menu, use Insert or your configured key, then **Vehicle Menu → Installed Add-ons → Check registration** before spawning. A different menu may use the model ID. Check visibility, driving and collision in the game. Avoid mod shops with independent vehicles due to a known crash.

This mode targets [VISE 0.9.0 streaming](https://github.com/letilav0/VISE/blob/v0.9.0/docs/vfs-modding-guide.md). A missing bundle manifest leaves the version unverified. OASIS cannot tell from the files whether your host loads the plugins. If the host overrides `LOCALAPPDATA`, its [menu index](https://github.com/letilav0/VISE/blob/v0.9.0/docs/vehicle-addons.md) may differ from the path shown in setup. Choose **Change folder**, select the local application data folder used by that host or its VehicleForge subfolder, review the displayed path and save. See [the Windows guide](README-en.md) for layout and texture requirements.

## Optional VODKA test-drive profile

On a new PC, choose **Quick setup** under **Game setup**. Confirm the game folder and the folder containing both `vodka-launcher.exe` and `vodka.exe`. OASIS checks launcher settings, adjacent game folders, saved paths and common installation locations. If several game folders match, select yours. With a configured launcher you can choose whether to copy a save. With a new launcher, setup initializes the separate garage with a new game and leaves the original folder alone. To import prior progress, first save your settings in the original launcher and run detection again. Verified local Direct3D 12 files can be reused. **Start setup** prepares a separate garage and checks the bundled ViceHook and F4 menu. If a step fails, close the game and launcher, fix the highlighted item and check again.

Back up your saves first. In **Launch settings**, choose your game folder for version 1.0.2.1 and an existing local VODKA profile for that game. If the profile does not match, choose **Save game folder only** to keep editing. OASIS does not download or install VODKA.

Quick setup checks the launcher and runtime versions when available, the game path and the profile format. If you update the original launcher, keep using your existing garage for its saves and cache. Confirm the menu and vehicle in the game after setup.

Close the game and launcher before adding a vehicle. In **My Garage**, confirm your profile and enable the vehicle. Choose **Open launcher**, press **Play** yourself, load your save and press **F4** to find **Add-on vehicles**. Avoid mod shops with independent vehicles due to a known crash.

## Keep OASIS up to date

If your copy predates the repository rename, [download the current Windows build](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) once and extract it to a new folder. Older versions cannot follow the update feed to its new address.

After that, open **Release notes** under **Import vehicle** and choose **Check now**. Save your work before choosing **Update now**. OASIS verifies the package and restarts.

## Feedback

[Report a bug](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=bug.yml) or [suggest a feature](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=idea.yml). GitHub issues are public. Leave out personal details, game files and saves.
