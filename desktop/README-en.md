# PROJECT OASIS 1.1.1 for Windows x64

[Illustrated guide](https://zzxtion.github.io/PROJECT-OASIS/guide/) · [Web editor](https://zzxtion.github.io/PROJECT-OASIS/vehicles/) · [Windows download](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) · [Release notes](https://github.com/zzXTion/PROJECT-OASIS/releases/latest) · [中文](README.md)

## Getting started on Windows

Extract the entire ZIP to a writable folder and keep all files beside `PROJECT OASIS.exe`. You need .NET Framework 4.8 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The executable is unsigned. Compare the ZIP with [SHA256SUMS.txt](https://github.com/zzXTion/PROJECT-OASIS/releases/download/v1.1.1/SHA256SUMS.txt). The executable hash is in `00-START-HERE.txt`.

**Updating from 1.0.3 or 1.1.0?** Save your work, close the game and launcher, then return to Home. Choose **Release notes → Check now → Update now**. OASIS checks the signed manifest and package checksum, then restarts. For a manual install, extract the new ZIP to a separate folder. The browser editor supports offline creation and export. Garage installation requires the Windows app.

**Missing app files?** Choose **Home → Release notes → Restore missing files**. OASIS can restore any of its 11 companion files (three DLLs, documentation and notices) offline from the EXE. Existing files stay untouched. A missing WebView2 DLL triggers a prompt at startup. If the EXE is missing or any file is damaged, extract the full ZIP into a new folder. Game files and the WebView2 Runtime require separate installation.

Updating the app leaves garage vehicles unchanged. Make a copy of an older project before regrouping parts. The project can retain manual assignments. Import the original GLB for a fresh automatic pass. To update an installed car, close the game and launcher, rebuild and add it to the garage under the original ID. Keep using 1.1.0 or later to manage garages with the new daytime running lights.

## Make your first car

1. Try the Tushek AEON E on the home screen. Drag to turn it, open its doors, change the paint or choose **Edit sample**. To work on your own vehicle, import a four-wheel GLB. For separate textures, use **Import vehicle → Choose folder** and select the folder containing the GLB and its images.
2. For a new add-on, keep the suggested vehicle ID or enter a custom ID. The F4 menu name is optional. A new ID keeps both garage entries. Choose **Start editing**.
3. Check the front, dimensions, cabin and driving side. Choose **Confirm & inspect parts**. Check all four wheels, then open the doors individually. Use **First person** in **Cabin** to check headroom and the view from the driver’s seat. Compare the estimates for Jason and Lucia, then check posture in game.
4. Choose **Build & check → Start build**. Review the model and any suggested cabin finishes before delivery. Inspect the three detail levels and save your editable project as an `.oasis` file.
5. Choose **Add new** for an independent car. The experimental **Replace** option keeps the stock target’s identity, handling and light controls. Installation needs a separate confirmation.
6. Back up saves and mods, close the game and launcher, then check the selected profile before adding a build to the garage. For an add-on, check **Enabled** in **My Garage**. Launch the game, open **Add-on vehicles** in F4 or **Installed Add-ons** in VISE Menu and check the car. For a replacement, spawn the original vehicle. Avoid mod shops with independent add-ons due to a known crash.

## Import a GLB with separate textures

In 1.1.1, choose or drop the car’s folder with its original subfolders intact. OASIS embeds the local PNG, JPEG and WebP files referenced by the GLB into a copy of the model (210 MiB combined limit). Your originals stay untouched. Once you save an `.oasis` project, you can reopen it without the texture folder.

- **Selected just the GLB?** Click **Choose folder** in the **Textures needed** window to continue.
- **Missing or multiple matches?** Check the listed filenames and restore the original paths. Select only this car’s folder to avoid matching images from other cars.
- **Unsupported format?** Convert the image to a supported format and update its reference in the model. Changing the file extension alone won’t convert the image.

## Check doors, glass and GLB splitting

Grouping uses panel seams, glass and the location of surfaces. Painted seams, joined panels or several components sharing one material can produce missing or incorrect groups. Check the highlighted area before moving or deleting a part.

- **A liner stays behind.** In **Doors**, choose **Pick liner or trim with door open**. Select the part that stayed behind. If the highlight covers only the right area, assign it to that door. Close and reopen the door to confirm. On four-door cars, check the two rear doors separately. Preview edge fills individually before applying them. Fills are off by default.
- **The whole side lights up when you select trim.** Save a copy. In **Parts**, open **Can I split this selection? → Check selected mesh**. You can separate disconnected pieces. Undoing grouping restores earlier assignments and can discard later edits. If the surface is still connected, separate it in a modelling tool and reimport the GLB.
- **A rear light strip looks like glass.** Check the glass and rear strip highlights in Parts. One texture may cover several different surfaces. Confirm the light area under Lights before reassigning a full part.

## Test lights and tint lenses

In **Lights → Test lights**, choose **All off**. Keep the same view and try daytime lights, low and high beams, tail lights, braking, reverse and indicators. Try transparent covers or hide the body to see the light positions. A point marker only indicates a position. Use the projection wall to check aim and verify road lighting, brightness and switching in game.

- **Stock references.** Add-ons can match lamps against 147 stock vehicles. The workshop compares covers, layouts and individual cells. Scores describe shape similarity. Multiple emitters can share a road beam. A light may stay unplaced if there is no reliable position.
- **Shared or missing areas.** The model may lack a separate daytime strip. High and low beams may share a lens. Select the relevant function, then use **Draw area** to mark the correct surface or edit individual light sources. Saved edits can override automatic results. Reset only the group you intend to change.
- **Braking.** Full-strip mode brightens the tail lamps and can activate a detected centre stop lamp. Use separate control for a dedicated brake area. Test both pressing and releasing the brake.
- **Lens colour.** Tint front and rear covers separately. Both sides at the selected end change together. Emitted light retains its colour. Use **Check detection** if no tintable source cover is available. Automatically added covers cannot be tinted.
- **Paint.** For a different body colour, check **Paint → Source atlas** and **Game paint + source details**. Only assigned paint areas change. Printed graphics may retain their original colours.
- **Exhaust.** Detection follows the pipe walls to estimate outlet position and direction. Check height and width from the rear, rotate to the side to check depth, then rebuild to check the path again.

## Adjust wheels and check damage

Set the front and rear wheel gaps in millimetres. Auto tyre selection can keep all four model wheels when separate tyres would block open spokes or visible brakes. Compare the original wheels with the near-detail build. Check brake discs and calipers when steering. Replacement wheels also depend on the target rear axle.

Try **Standard** for everyday driving or **Contour** for a closer fit on complex shapes. Start with a gentle low-speed impact in game. Check panel deformation and glass, then turn the wheels and open each door to check for clipping.

## Review cabin finishes

For add-ons, choose **Paint → Source atlas**. OASIS considers material data, local textures and where each surface sits. It can match stock leather, carbon weave, plastic, metal and fabric while preserving stitching, badges and display artwork where possible.

In **Build & check**, keep the recommendations or open **Adjust cabin finishes**. Pick a region. Use the original texture for unique artwork, a compatible stock palette for a stock finish or a solid colour for a custom tint. Apply changes, rebuild and save. Missing textures, overlapping texture coordinates and mixed surfaces can still give unexpected results. Display artwork is static. Check dark trim, reflections and brightness in game.

## Choose handling for an independent car

In **Power → Use stock car**, search 170 four-wheel land vehicles by name, ID or class. Preview a car, then choose **Apply settings** to inherit its base drivetrain, mass, suspension and handling. Your ID, model and wheel positions stay intact. Matching audio is on by default. Clear **Use stock sound** to keep a compatible sound from your manual setup.

The game uses the original torque curve and gear ratios. The bench estimates speed, rpm and power. Choose **Manual** to restore your own settings. Projects retain both choices. Replacements keep the target vehicle’s handling.

## Try a launch in Manual mode

1. Choose **Combustion** or **Electric**, then select a vehicle sound. Electric uses a single forward gear and offers Neon and Raiden motor sounds. Shift, backfire and turbo controls are hidden.
2. In **Test drive**, hold the accelerator to watch speed and rpm rise. Release it and hold the brake. You can accelerate with **W**, **↑** or controller **RT** and brake with **S**, **↓** or **LT**.
3. For a combustion car, open **Shift tuning**. An independent car uses the full-throttle upshift ratio, gearbox maximum speed and shift delays. If the torque curve ends at 7,500 rpm, a ratio of 90% gives an estimated upshift point of 6,750 rpm.

**Shift tuning** has two independent downshift controls for combustion cars.

- **Preview · Downshift RPM** affects only the simulation and stays in the project. Reach second gear or higher, then coast or brake gently to see when the simulation shifts down.
- **Game · Downshift candidate (experimental)** writes a raw value to the car. Choose **Low 0.34**, **Stock 0.53** or **High 0.70**, or enter a value in this range. If unset, new cars use 0.53 and existing cars with the same ID keep their value. Select **Stock 0.53** to reset it. The candidate’s effect on downshifts and its conversion to rpm are unconfirmed. Rebuild, add the car to your garage and compare in game.

## Set up exhaust flames in Manual mode

For new combustion add-ons, **Power** defaults to **Sport** under **Exhaust flame** and **Performance** under **Vehicle VFX set**. **Sport** keeps the stock side flame. Click the current combination to choose blue, red or white instead. The VFX set also affects other vehicle effects. The game controls when backfire occurs and how the flames look.

Check for at least one outlet under **Exhaust**. Without an outlet, OASIS displays a warning and skips **Sport** flames. Coloured flames require an outlet before the build can finish. Electric cars have backfire disabled.

Existing projects keep their selections. To switch, go to **Power → Exhaust flame** and click **Use recommended**. This keeps the selected sound and tuning. Rebuild with the same ID and add the car to your garage.

## Listen to a stock engine

In the Windows app, select a stock vehicle sound and choose **Listen to car**. OASIS reads a supported engine clip or a Neon or Raiden motor sample from your local 1.0.2.1 game files. On first use, it asks permission to download imageio-ffmpeg 0.6.0 from PyPI (31.2 MB). This tool is for local playback only and uses about 88 MB of cache space.

The clip follows simulated rpm. Listen in game for the full dynamic mix. On the web or for unsupported vehicles, import a local WAV or MP3 recorded at steady rpm. Pitch and volume follow the simulation. Exported projects exclude the recording.

To apply the sound in game, close the game and launcher. Rebuild with the same vehicle ID and install via **Add new**. OASIS uses your local 1.0.2.1 game data to link the active add-on to its selected sound through VISE. It leaves the original archive intact. If another mod owns the audio override, resolve the conflict before trying again.

## Using VISE with your own host

**Only VODKA has been tested on a real installation.** Detection checks for LARP and other launchers use simulated folders. Verify in the game that your host loads VISE and registers the vehicle at startup.

Close the game and back up saves and mods. In **Game setup → Quick setup**, review the detected launcher, VISE and game paths. If several configurations match, select one before saving. To set the paths manually, choose **Use existing VISE** and select the folder containing `vise_core.dll` and `plugins/vise-vfs.asi`. OASIS installs mods and records vehicles under the selected profile. You can leave the launcher field empty and start the game as usual.

Quick setup checks several layouts. If your launcher manages multiple runners, choose the same runner in the launcher and in OASIS.

- **LARP** — select `LARP Launcher.exe`, `LarpLauncher.exe` or `larp-launcher.exe` in the package folder or `bin`. The runtime `bin\larp.exe` is a separate program. Choose `bin` as the VISE folder if it contains `vise_core.dll` and `plugins\vise-vfs.asi`. Quick setup checks `game-dir.txt` for the game folder. If the path is missing or outdated, select the game folder manually.
- **AmericasLauncher** — standard installations use `%LOCALAPPDATA%\AmericasLauncher\config.json`. A launcher with `portable.txt` uses its own `LauncherData\AmericasLauncher\config.json`. Quick setup checks the configured game path, available builds and releases, and external executables listed under `LinkedRunners`. Confirm the VISE path alongside your selected runner.

Open your launcher from **My Garage**. OASIS starts the selected executable in its own folder, preserving launcher settings, saves and shader caches. Press **Play** in the launcher. You can check the current session’s VISE log in the garage. Keep using your original shortcut if it supplies custom arguments.

Basic replacements use the configured VISE 0.9.0 stream folder. Independent vehicles and original textures also require the complete 1.0.2.1 game files. Independent vehicles need startup registration, file overrides and streaming, with `plugins`, `mods/stream`, and either `mods` or `mods/rpf` for loose files. The workshop reads the local game catalogs to merge registration and handling. It stops on conflicts with unrelated mods. Disable independent cars before changing a legacy package that supplies a shared table, then rebuild the independent set.

Original textures require the supported VISE 0.9.0 core and `plugins/vise-textures.asi`. OASIS checks the vehicle texture index under the host or its sibling game directory. If needed, it can copy the verified index from your game to a separate host (about 186 MiB for the original pool or 197 MiB for the extended pool) and install the bundled texture provider. It leaves existing conflicting files untouched.

With auto-sync enabled, saving and changing vehicles updates `%LOCALAPPDATA%\VehicleForge\addons.tsv` for this Windows account. If the host redirects LOCALAPPDATA, use **Change folder** to select its data root or its VehicleForge subfolder before saving. Existing files are backed up beside the index. The VISE menu accepts up to 256 entries. Unrelated entries remain in the list even if their vehicles belong to another host. Use **Check registration** in the active game. Disable unwanted vehicles and sync before changing profiles.

## Optional separate garage

Existing separate profiles remain usable. If you want a new copy, check the paths and features that your runner supports.

1. Back up saves and close the game and launcher. In **Game setup → Quick setup**, review the source runner and game folder. Select the option to create a separate garage. OASIS can fill in missing game settings and add verified VISE 0.9.0 components in the copy, leaving the original folder unchanged.
2. Choose whether to include Direct3D 12 and copy recognised saves and warm-up caches. The optional workshop F4 menu and ViceHook require a runner that loads native mods.
3. When OASIS can verify that a portable launcher matches the runner, the launcher can accompany the copy. Otherwise, use your launcher’s settings to link the runner in the copy’s `bin` folder. Confirm which data and cache folders it actually uses before loading a save. Some launchers share those folders across profiles.
4. In **My Garage**, enable a vehicle and open your linked launcher. Press **Play** there. If you installed the workshop menu, press **F4** or your configured key in the game and check **Add-on vehicles**.

Custom audio and runtime observation require a separate copy with matching game resources, a working workshop menu and a linked launcher. Enable observation in **Launch options** to record seat, hinge and headlight positions locally. Start the launcher from OASIS and keep OASIS running during the test drive.

F4 menu upgrades preserve enabled add-ons. If an older upgrade left an inventory mismatch, close the game and launcher and retry adding the vehicle. The workshop checks the registration and vehicle files before restoring a menu index. If a conflict remains, keep your backup and review other active mods.

## Before sharing

Save an editable `.oasis` project to retain the GLB and settings. In compatibility mode, use the legacy project and vehicle export controls. Share only assets you have permission to distribute. Each user needs their own game files. OASIS stores local data under `%LOCALAPPDATA%\VI-Vehicle-Workshop`. Avoid editing garage records by hand.

Under **AI assistant → Connect**, the local configuration can contain your Windows username. Use **Copy template** when sharing. After moving or updating the app, check that your local command still points to the right executable.

[2025 Tushek Aeon E by Ddiaz Design](https://sketchfab.com/3d-models/2025-tushek-aeon-e-55526da30c4d40adbfbc0f17a66f4e10) is listed as [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The author cites Asphalt Legends, 3D Models Destination and @amogusstrikesback2. Converted to GLB with adjusted scale, surfaces, parts and add-on settings.

## Feedback

Join the [PROJECT OASIS community on Fluxer](https://fluxer.gg/tcIoCmYG) to contact the team, ask for help or share your vehicle.

[Report a bug](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=bug.yml) or [suggest a feature](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=idea.yml). GitHub issues are public. Leave out personal details, game files and saves.
