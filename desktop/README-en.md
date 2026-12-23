# PROJECT OASIS 0.16.13 for Windows x64

**Mod Your Way**

See the [quick start](README.md) for setup and a first test drive. If your copy predates the repository rename, [download the current Windows release](https://github.com/zzXTion/PROJECT-OASIS/releases/latest) once and extract it to a new folder. Earlier versions cannot follow the update feed to its new address.

Open **Release notes** under **Import vehicle**. Choose **Check now** to check for an update. Notes follow the Windows display language, using Simplified Chinese for Chinese and English otherwise. You can turn off daily checks at the bottom of the dialog.

When an update is available, save your project, finish garage operations and close other OASIS instances and connected clients. **Update now** downloads and verifies the stable release, then restarts the app. Keep the application folder writable. If startup fails, the updater attempts to restore the previous files. Installed vehicles stay as they are.

## OASIS Native Engine

*Independent Vehicle Generation Engine*

Open **Check and deliver** to build three model tiers, a skeleton and collision shapes from your GLB and project settings. A new vehicle needs no donor car. For an experimental replacement, choose the stock vehicle after the build.

When a compatible game is detected, the desktop app automatically builds and caches up to 327 previews locally. Select Previews to check progress. Visible items are prioritised and pending items use category icons. Switching apps pauses generation. Reopening OASIS resumes incomplete work.

The AEON E is a separate add-on in My Garage. Select Enable to install it. The car and platform turn together by default. Drag horizontally or use the left and right arrow keys to set the angle. Click the car name to pause or resume. You can also choose a colour or open the doors. Showroom settings include four local-time scenes, three levels of WebGL ray-traced environment reflections and a compatibility setting without ray tracing. Floor reflections use a mirrored camera.

The showroom keeps the source model and starts in white. The game build uses white native paint, a native rear plate, Neon electric audio and a 300 kW two-speed AWD setup. The original ASPHALT plate is excluded. Existing installations stay unchanged until you rebuild and add the car to your garage with the same ID. Choose a new ID to keep both versions.

In Parts, select a part and check the highlight before clicking Delete selected part. If the highlight includes other panels, split the part first. You can undo the deletion or restore the part from Deleted parts after reopening a project. The original model is preserved.

[2025 Tushek Aeon E by Ddiaz Design](https://sketchfab.com/3d-models/2025-tushek-aeon-e-55526da30c4d40adbfbc0f17a66f4e10) is listed as [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The author cites Asphalt Legends, 3D Models Destination and @amogusstrikesback2. Converted to GLB with adjusted scale, surfaces, parts and add-on settings.

## Getting started on Windows

Extract the entire ZIP and keep all DLLs next to `PROJECT OASIS.exe`. You need .NET Framework 4.8 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Check the signature status and executable hash in `00-START-HERE.txt`.

To update a vehicle, open the source project, preview both doors, rebuild and use the same ID. Ungrouped parts are organised before door preview, seat setup or generation. Orange strips show the geometry used to populate the in-game lighting catalogue. Imported rear covers are kept. Test lighting before and after a rear impact in game.

Under AI assistant → Connect, use Copy local config to populate the current executable path. It may include your Windows username. Use Copy template for sharing. Replace the placeholder with the recipient's installation directory. After moving or upgrading the app, copy the local config again. Existing MCP entries can keep their names. Update the command to point to the new executable.

Vehicles are the first creation module. Characters, buildings, maps, clothing, weapons, environment and gameplay are reserved for later releases.

1. Orbit the sample car, try a colour, open the doors and choose Edit sample. You can also import a four-wheel GLB with embedded textures, up to 210 MiB.
2. Check the front view, cabin and driver side, then group the parts. Select a component on the car to open its tools. In Parts, select a piece and choose what it follows.
3. Choose Outwards, Upwards or Custom. In Custom, draw a hinge along a seam or pick two points. Drag an open panel to aim its motion. Check both sides before mirroring. The current generator uses a single axis with a 72° limit.
4. Adjust paint coverage, axle position, lamps, exhausts, plates and seats. Recognised matching wheel covers use the colour chosen at export and remain fixed in game. Verify posture, lighting, sounds and performance presets in game.
   In Cabin, choose Driver, Passenger or Steering. Select **First person** to the right of **Top** on the view bar. Drag to look around. Select **Pick surface** and click a point inside the car to set the anchor. Press Esc to cancel picking, then Esc again to leave first-person view.
   For a seat, compare **Jason** and **Lucia**. These estimated seated heights affect the preview only. Aim for 3 cm of headroom with the doors closed. Lowering the seat changes the finished car. Check both characters in game.
5. Save an .oasis project with the source GLB and settings. Open project also accepts old .viwork files. Original rig fitting and old settings are available under Vehicle → Settings & compatibility.
   Under Lights, choose Continuous (default) or Dot matrix for the whole car. Draw over a lens to set its shape. Dot matrix also provides a spacing control. Rebuild and update the same ID to apply changes to older cars. Replacements retain the stock light table.
6. Build and inspect the detail levels. Add new exports an independent vehicle. Installing it enables that car and updates the same ID. Use the card to disable, enable or delete it. Deleting the car retains saved local projects and test notes. Other vehicles keep their current state. Manage this garage with version 0.15.3 or later. The garage renders each independent car locally from its high-detail model. Missing materials and game-fitted tyres are approximations. Change ID first to keep both versions.
7. Replace is experimental. Choose the target, inspect the wheelbase difference, then save the ZIP and mapping report. Review conflicts before installing. Stock identity, handling, seats and shared configuration remain in use. The replace target is selected at delivery.
8. Back up your save, close the game and launcher, and confirm the garage profile and enabled vehicles. Use your existing profile and press Play manually. Spawn the stock vehicle to check a replacement. Verify entry, wheels, doors, steering, lights, collisions and traffic. Avoid mod shops due to a known crash with independent cars. To revert, exit the game and launcher and disable the replacement in the garage.

---

## Build an independent vehicle

1. Open a GLB and select **Add a vehicle · Independent build**. No reference vehicle is required. Check the forward axis, scale, cabin and class. The model must have four separable wheel groups and fit within ±4 metres on each axis after centring. Right-hand drive supports geometry checks only.
2. To organise the model, confirm the driving side and choose **Part bindings → Group major parts**. Grouping runs only when you click this button. You can also skip it, use **Split loose parts** as needed and bind each wheel to its corner. Check the estimated seat, handle and hinge positions.
3. **Source atlas** uses base colours and supported textures from the GLB. In-game display requires the texture component and the local shared vehicle texture index. Closest paint colour and neutral materials are also available. Recognised windows use a separate glass material. Lights and detail normals have limited support.
4. Under **Part bindings**, automatic repair checks tread direction and restores missing front faces on qualifying double-sided wheel covers. Choose **Check only** to skip repairs or reverse an individual part. Right wheel compensation affects the two right wheel meshes. Choose **Keep source orientation** if the model was already compensated.
5. For an offline build, clear **Add to My Garage after building** and choose **Build and check all tiers**. No game directory is needed. Review all four layers across three detail levels. Choose **Export independent bundle** to save a ZIP or **Add this build to garage** to install it.

## Review and correct the groups

1. Use **Highlight group** to inspect the body, doors, wheels and rims, hood, trunk lid and interior. Look for separate left and right headlights, taillights and the **Front light bar** and **Rear light bar**. Check **Other lights** for remaining lamp meshes. Only detected groups appear in the list.
2. Pick a part in 3D or from the list and use **Move this part to**. The part takes the target group's common binding or a suggested binding. For example, move a door frame back to **Body**, then check **Bind this part to** and choose **Body** so it stays fixed. Use **Bind whole group to** to change all bindings together.
3. Grouping preserves earlier manual bindings. Choose **Undo grouping** before changing the forward axis, cabin or driving side, or splitting loose parts. This restores the parts and bindings from before grouping and discards corrections made afterwards.

**Limits**  On a continuous shell, a clear, closed groove can help separate a door, hood or trunk lid. A painted seam or a shallow or broken groove may require separation in a modelling tool. The wheels, doors and steering wheel have moving joints. The hood and trunk lid stay attached to the body by default. Review light points and beam direction in Vehicle fittings → Lights.

**Keep your original GLB and settings.** The ZIP excludes the source GLB, shared game tables and character animations. For later edits, open the same GLB, select **Load settings** and choose `workshop-settings.json` from the extracted bundle. Exporting and previewing registration leave the garage unchanged. The browser version only offers offline creation and export. Use compatibility mode for donor-based projects. The `.viCAR` importer cannot install independent ZIPs directly.

Created by **zzXTion**

PROJECT OASIS and the bundled ViceMenu follow your **Windows display language**. Chinese variants use Simplified Chinese. All other languages use English. After changing your Windows display language, restart PROJECT OASIS and the game. In ViceMenu, choose **Language → Automatic** to follow Windows again after a manual selection.

## Using VISE with your own host

See [Use existing VISE](README.md#install-through-your-existing-vise-setup) for the normal install flow. OASIS writes mod files and keeps its vehicle records under the selected profile. Back up existing mods and close the game before using the garage. The host must load VISE and support startup registration. Quick setup lists the matching launchers and VISE folders. Select the paths you use and save. Open launcher starts the selected executable in its own folder. Press Play there. Keep using your original shortcut if it supplies custom arguments. This mode leaves launcher settings, saves, and shader caches alone. The workshop's custom audio session and launch-time observation need the managed profile.

Basic replacements use the configured stream folder below the selected host. Independent vehicles require VISE file overrides and streaming, with `plugins`, `mods/stream`, and either `mods` or `mods/rpf` for loose files. The workshop reads the local game catalogs to merge registration and handling. It stops on conflicts with unrelated mods. Disable independent cars before changing a legacy package that supplies a shared table, then rebuild the independent set.

Original textures require the supported VISE 0.9.0 core and `plugins/vise-textures.asi`. OASIS checks the vehicle texture index under the host or its sibling game directory. If needed, it can copy the verified index from your game to a separate host (about 197 MiB) and install the bundled texture provider. It leaves existing conflicting files untouched.

With auto-sync enabled, saving and changing vehicles updates `%LOCALAPPDATA%\VehicleForge\addons.tsv` for this Windows account. If the host redirects LOCALAPPDATA, use **Change folder** to select its data root or its VehicleForge subfolder before saving. Existing files are backed up beside the index. The VISE menu accepts up to 256 entries. Unrelated entries remain in the list even if their vehicles belong to another host. Use **Check registration** in the active game. Disable unwanted vehicles and sync before changing profiles.

## Optional VODKA test-drive profile

1. In **Launch settings**, select your game folder for version **1.0.2.1**. For test drives, select your existing VODKA profile for that game. Quick setup checks the launcher, runtime and profile paths. A successful check confirms the folder layout. Verify the menu and vehicle in the game after setup. If OASIS cannot find the profile, select **Change** next to **VODKA launcher** and choose the existing launcher folder.
2. For this option, use a separate garage profile with the portable launcher and VISE 0.9.0 enabled. If VISE or Direct3D 12 is missing, choose **Set up for test drives**. After you confirm, OASIS copies the required VODKA runtime files from your selected local folder into the new profile. The original folder stays unchanged. OASIS reuses the verified local Direct3D 12 runtime when available, fetches and verifies missing components and installs the bundled F4 menu and ViceHook. When the launcher has no saved settings, confirm the detected game folder and create a separate garage with a new game. To copy progress, first save your settings in the original launcher and run detection again.
3. Choose a new save or import a snapshot of previous progress. You can reuse available caches independently. These choices also apply to **Create separate test profile**.

## Before sharing

Add-ons created in compatibility mode inherit donor settings. Check lights, doors, entry and exit, handling and collision damage in the game. Save your editable project as `.viwork`. Use **Manage vehicle** to export a `.viCAR` for sharing, roll back an update or uninstall a vehicle.

Share only assets you have permission to distribute. Each user needs their own game files. PROJECT OASIS stores local data under `%LOCALAPPDATA%\VI-Vehicle-Workshop`. Avoid editing garage records or deployment folders by hand.

## Feedback

[Report a bug](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=bug.yml) or [suggest a feature](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=idea.yml). GitHub issues are public. Leave out personal details, game files and saves.
