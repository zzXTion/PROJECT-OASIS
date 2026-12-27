<p align="center">
  <a href="https://zzxtion.github.io/PROJECT-OASIS/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./docs/logo.svg">
      <img src="./.github/logo-light.svg" alt="PROJECT OASIS" width="390">
    </picture>
  </a>
</p>
<p align="center"><strong>Mod Your Way.</strong></p>
<p align="center">
  <a href="https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip"><strong>Download&nbsp;for&nbsp;Windows&nbsp;x64&nbsp;↓</strong></a>
  &nbsp; · &nbsp; <a href="https://zzxtion.github.io/PROJECT-OASIS/">Explore&nbsp;OASIS</a>
  &nbsp; · &nbsp; <a href="https://zzxtion.github.io/PROJECT-OASIS/vehicles/">Open&nbsp;the&nbsp;web&nbsp;editor</a>
  &nbsp; · &nbsp; <a href="https://zzxtion.github.io/PROJECT-OASIS/guide/"><strong>Guide</strong></a>
  &nbsp; · &nbsp; <a href="https://github.com/zzXTion/PROJECT-OASIS/releases/latest">Release&nbsp;notes</a>
</p>
<p align="center">
  <a href="https://fluxer.gg/tcIoCmYG">Fluxer community</a>
</p>

PROJECT OASIS helps players make their own game mods. **Vehicles** are the first workshop. Bring a model, point to the parts you want to change, and watch your edits take shape in 3D.

**New in [1.1.2](https://github.com/zzXTion/PROJECT-OASIS/releases/tag/v1.1.2)** · OASIS supports VISE 0.9.0 and 1.0.1. An existing garage keeps its runtime and installed cars. A new managed garage uses the detected VISE version, or 1.0.1 if the source has no VISE installation. On Windows, a [signed compatibility list](compatibility/README.md) can add support for reviewed versions without updating VISE itself.

[Open the illustrated guide](https://zzxtion.github.io/PROJECT-OASIS/guide/) or [download the editable Tushek AEON E project](https://github.com/zzXTion/PROJECT-OASIS/releases/download/v1.1.2/Tushek-AEON-E-1.1.2.oasis).

[![PROJECT OASIS vehicle workshop showing the Tushek AEON E on a rotating platform](site/guide/images/en/showroom.jpg)](https://zzxtion.github.io/PROJECT-OASIS/vehicles/)

## Where to start

| I want to… | Open |
| --- | --- |
| Explore the pixel world, share feedback or see what's coming | [OASIS lobby](https://zzxtion.github.io/PROJECT-OASIS/) on desktop or phone |
| Try the sample car, import a GLB or edit a project | [Vehicle workshop](https://zzxtion.github.io/PROJECT-OASIS/vehicles/) in a desktop browser |
| Manage my garage, install a vehicle or take a test drive | [Windows x64 app](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) |

## Make your first mod

1. **Import.** Choose **Edit sample** or drop in a four-wheel GLB. For external PNG, JPEG or WebP textures, choose or drop the folder containing both the GLB and its textures. Keep the original subfolders. OASIS embeds the referenced images into the project copy (210 MiB combined limit) and leaves your files unchanged. For a new add-on, keep the suggested vehicle ID or choose your own. The F4 menu name is optional. The same ID updates an existing garage entry.
2. **Inspect.** Check the front, dimensions, cabin and driving side. Choose **Confirm & inspect parts**, then open each door to check the trim. In **Wheels**, adjust the front and rear gaps. Use **First person** to check the seat.
3. **Try it.** In **Lights**, use **Test lights** to check each switch and **Lens colour** to tint the front and rear covers separately. Under **Power**, try a stock setup or your own tuning. For a launch, use W / S, ↑ / ↓ or a controller’s RT / LT.
4. **Build.** Choose **Build & check**. For an add-on using **Paint → Source atlas**, review suggested cabin finishes when prompted. To change a region, open **Adjust cabin finishes**, apply edits and rebuild. Inspect the three detail levels. **Save project** keeps the model and settings together in an editable `.oasis` file.
5. **Install.** Back up your saves and mods, close the game and launcher, and run **Quick setup** in the Windows app. Reopen the project, rebuild if necessary and choose **Add new → Add this build to garage**.
6. **Spawn.** Check **Enabled** in **My Garage** and start the game through the selected launcher. Open **Add-on vehicles** in the workshop menu (F4) or **Vehicle Menu → Installed Add-ons** in VISE Menu (Insert). Select your car and confirm.

### Where a GLB can need manual work

- **Separate textures.** If the **Textures needed** window opens, click **Choose folder** and select the folder containing the GLB and its images. For missing or duplicate names, check the listed files and their paths. Try a folder containing just this car. For unsupported formats, convert the image and update its reference in the model.
- **Doors and glass.** A seam painted onto the body may look like a separate panel. If a liner stays behind, use **Pick liner or trim with door open**. Assign it only if the highlight covers the right area. In **Parts**, choose **Can I split this selection? → Check selected mesh**. Loose pieces can be separated. If the faces are still joined, split them in your modelling tool and reimport.
- **Lighting.** A rear strip can end up in the glass group. One surface may carry several light functions. Compare each switch against **All off**, then correct missing or misplaced areas. Light markers show positions. Confirm brightness, road illumination and switching in game.
- **Interior.** Shared textures and missing material maps can give the wrong finish. Review high-contrast details, dark trim, stitching and displays. Screen artwork stays static. A successful build checks the model data. Test the doors, seats, wheel clearance and damage in game.

## Windows setup and updates

Extract the whole ZIP to a writable folder and run `PROJECT OASIS.exe`. Keep the included DLLs beside the app. Windows requires .NET Framework 4.8 and [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).

**Updating OASIS?** On 0.16.8 or later, open **Release notes → Check now**. Save your work before choosing **Update now**. The app verifies the signed update manifest and the package checksum before restarting. For earlier versions, download the [latest Windows ZIP](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/PROJECT-OASIS-Windows-x64.zip) and extract it into a new folder. Keep using 1.1.0 or later for garages with the new daytime running lights. Back up older projects before regrouping them. Reimport the original GLB for a fresh pass without saved assignments.

**Missing app files?** In 1.1.0 or later, choose **Home → Release notes → Restore missing files**. OASIS can restore any of its 11 companion files (three DLLs, documentation and notices) offline from the EXE. Existing files stay untouched. A missing WebView2 DLL triggers a prompt at startup. If the EXE is missing or any file is damaged, extract the full ZIP into a new folder. Game files and the WebView2 Runtime require separate installation.

The Windows executable is unsigned. You can compare the ZIP's SHA-256 with [the published checksums](https://github.com/zzXTion/PROJECT-OASIS/releases/latest/download/SHA256SUMS.txt).

### Install vehicles with VISE

The Windows app includes compatibility records for VISE **0.9.0** and **1.0.1** on game build **1.0.2.1**. A new blank copy uses 1.0.1. Existing garages retain their version and vehicles. Keep each runtime in its own directory. A desktop launch can check for a [signed compatibility catalog](compatibility/README.md) once a day. A verified addition takes effect on the next launch. This check never installs VISE or migrates a car. The standalone web editor and CLI use the two built-in versions.

When switching VODKA versions, **Quick setup** can copy a recent save from another garage for the same game folder. Check the source and timestamp before copying. Existing progress is kept by default. The garages save independently after the copy.

The bundled AEON E uses continuous light strips and full-strip braking. To update an installed add-on, save your edits and close the game. Rebuild with the original ID, add the build to your garage and restart the game.

In the Windows app, select a stock vehicle sound and choose **Listen to car**. OASIS reads a supported engine clip or a Neon or Raiden motor sample from your local 1.0.2.1 game files. On first use, it asks permission to download imageio-ffmpeg 0.6.0 from PyPI (31.2 MB). This tool is for local playback only and uses about 88 MB of cache space.

The clip follows simulated rpm. Listen in game for the full dynamic mix. On the web or for unsupported vehicles, import a local WAV or MP3 recorded at steady rpm. Pitch and volume follow the simulation. Exported projects exclude the recording.

When you enable the add-on, OASIS builds an audio alias from your local 1.0.2.1 game files. It leaves the original archive intact and stops if another mod owns the audio override.

OASIS recognises both the original 186 MiB and extended 197 MiB vehicle texture pools for game build 1.0.2.1. Keep your existing game files.

**VODKA is the only launcher we have tested on a real installation.** Our checks for LARP and other launchers cover detection in simulated folders. Finding the right files does not guarantee that vehicles will load in game.

1. Close the game and back up saves and mods. Open **Quick setup**. A single match fills in the paths automatically. If several configurations match, choose the launcher, VISE and game paths you use together. If detection misses your launcher, select its executable to search again or choose **Use existing VISE** and select the folder containing `vise_core.dll` and `plugins\vise-vfs.asi`.
2. Save the setup and install your vehicle. Basic model replacements need VISE 0.9.0 or 1.0.1 with streaming enabled. Independent add-ons and original textures also need game files for build 1.0.2.1. Independent add-ons require file overrides and startup registration.
3. In **My Garage**, open your selected launcher and press **Play** there. OASIS preserves the original launcher settings. If you skipped launcher selection, start the game as usual. When you open the launcher from OASIS, you can check the current session’s VISE log in the garage.

Quick setup recognises several layouts, including these examples.

- **LARP** — `LARP Launcher.exe`, `LarpLauncher.exe` or `larp-launcher.exe` in the package folder or `bin`. Check for VISE alongside `bin\larp.exe` and the game path in `game-dir.txt`.
- **AmericasLauncher** — standard and portable configurations, including `LinkedRunners`. In the launcher, select the same runner you chose in OASIS.

**Optional separate garage.** You can keep an existing garage or prepare a copy. OASIS can fill in missing game settings and add matching VISE files to the copy. Direct3D 12, recognised saves and warm-up caches are optional. A matching portable launcher can accompany the copy. Otherwise, point your launcher to the runner in the copy’s `bin` folder and check its data and cache paths.

The optional workshop F4 menu and ViceHook need a runner that loads native mods. Custom audio and runtime observation require a [separate garage](desktop/README-en.md#optional-separate-garage) with matching game files, a working workshop menu and a linked launcher.

Avoid taking independent vehicles into mod shops. A crash has been observed there.

## Feedback

Join the [PROJECT OASIS community on Fluxer](https://fluxer.gg/tcIoCmYG) to contact the team, ask for help or show what you’ve built. Select **Fluxer** on the home screen or open **Community** in the Windows app.

[Report a bug](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=bug.yml) or [suggest a feature](https://github.com/zzXTion/PROJECT-OASIS/issues/new?template=idea.yml). Include the version and what you were trying to make. Keep game files, saves and private information out of public reports.

## Build from source

Start at the repository root with Node.js 24. The editor in [src](src/) and the OASIS Native Engine in [native3](native3/) build into a single offline HTML file. The editor build uses the libraries in [vendor](vendor/).

```sh
node build.cjs
```

Open `dist/PROJECT-OASIS.html` and import your own GLB. The [hosted editor](https://zzxtion.github.io/PROJECT-OASIS/vehicles/) includes a prebuilt sample. Source builds reuse the AEON E sample from the published editor in this checkout. Windows builds require the complete matching sample.

The standalone compiler can keep [authored exterior panels](tools/authored-lod.md) at explicitly selected detail levels.

### Website

After building the editor, use pnpm 11 to build the [3D lobby](site/), the bilingual guide at `/guide/` and the editor at `/vehicles/`.

```sh
cd site
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
```

The output is in `site/dist/client/`. [docs](docs/) contains the deployed GitHub Pages snapshot.

### Windows app

Use Windows x64, .NET Framework 4.8 and PowerShell 7.2 or newer. Download the [v1.1.2 Windows ZIP](https://github.com/zzXTion/PROJECT-OASIS/releases/download/v1.1.2/PROJECT-OASIS-Windows-x64.zip) to the repository root. The [desktop host](desktop/) uses three precompiled components for ViceHook, the menu and badges.

```powershell
pwsh -NoProfile -File ./desktop/RestoreBuildDependencies.ps1 -Archive ./PROJECT-OASIS-Windows-x64.zip
pwsh -NoProfile -File ./desktop/Build.ps1
```

The restore script verifies the archive and component hashes and reads the embedded resources without running the executable. The build retrieves the pinned WebView2 SDK from NuGet on first use and writes an unsigned build to `dist/`. Game files, launchers and private signing keys are excluded.

## License and credits

**Source available for noncommercial use.** You may use, modify and redistribute the original OASIS software, including the native engine, under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use requires separate permission. When sharing copies, include the license or its URL and the following notice.

```text
Required Notice: Copyright (c) 2026 zzXTion (https://github.com/zzXTion/PROJECT-OASIS)
```

This license covers original OASIS code. It grants no rights to project branding, artwork, third-party assets, software or data. Those materials retain their respective owners and terms. You retain the rights to your own original models.

The editor uses [Three.js](vendor/three-0.160.1.LICENSE), [fflate](vendor/fflate-0.8.2.LICENSE) and [Lucide and Feather icons](vendor/lucide.LICENSE). Texture processing credits [bcpack-rs](https://github.com/Ahmet-Dedeler/bcpack-rs) by Ahmet Dedeler and [silicon-rans](https://github.com/microsoft/silicon-rans) by Microsoft under their [original licenses](vendor/bcpack.LICENSE). See also the notices for [React](docs/React-LICENSE.txt), [VISE](desktop/badges/sdk/LICENSE) and [ViceHook and its dependencies](desktop/menu/NOTICE.md).

<sub>Workshop preview and sample project featuring the [2025 Tushek AEON E](https://sketchfab.com/3d-models/2025-tushek-aeon-e-55526da30c4d40adbfbc0f17a66f4e10) by Ddiaz Design, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Converted to GLB with changes to scale, surfaces, parts, lighting and add-on settings. The creator credits Asphalt Legends, 3D Models Destination and @amogusstrikesback2.</sub>

### Acknowledgements

Thank you to the authors and contributors of these community projects for sharing the work that helped us build the Vehicle Workshop.

- [VIda-R34](https://github.com/Zelbrad/VIda-R34) by Zelbrad showed how to preview, package and disable a vehicle replacement using the Elegy as an example.
- [Vice City Studio](https://github.com/DVS-code/Vice-City-Studio) by DVS-code helped shape our tools for aligning wheels, organising parts and working with multiple levels of detail.
- [Vehicle Forge](https://github.com/zexrox/vehicle-forge) by zexrox provided a reference for vehicle handling parameters and for checking builds before testing them in game.
- [VISE](https://github.com/letilav0/VISE) by letilav0 documented how add-on vehicles are packaged, registered and loaded at startup.

## Contributors

- [zzXTion](https://github.com/zzXTion) created and maintains PROJECT OASIS.
- [Codex](https://openai.com/codex/), OpenAI’s AI coding assistant, helped build the editor, engine, desktop app and website.
