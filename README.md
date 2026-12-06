<p align="center">
  <img alt="Stereopticon" src="assets/logos/stereopticon-readme-banner.svg" width="460">
</p>

<p align="center"><a href="https://stereopticon.org">stereopticon.org</a></p>

<img width="900" height="600" alt="Screenshot 2026-11-24 235739" src="https://github.com/user-attachments/assets/ad3ca06f-bc56-40a3-90c8-0e5e743342cc" />



**A launcher for playing PC games in stereo 3D.**

Stereopticon finds your games, installs the right stereo 3D mod for each one, sets the output for your display and launches the game. Version 1.0 is built around [wiz3D](https://github.com/Stereopticon-Org/wiz3D), the stereo injector for DirectX 7 to 11 and Vulkan games, which also unlocks games' own AMD HD3D, NVIDIA 3D Vision and OpenGL quad-buffer stereo. It also lists games with their own 3D mode, and opens [Stereo Loom](https://github.com/Stereopticon-Org/StereoLoom) when a display needs it. Support for other mods (Geo-11, UEVR, ReShade-based conversion, head tracking) is in the code and will be switched on tool by tool as each is tested.

Stereopticon is licensed under the **GNU LGPL v2.1 or later**, the same licence as wiz3D.

## Download

Get the newest release from the [Releases page](https://github.com/Stereopticon-Org/Stereopticon/releases/latest). Two files are offered:

| File | Use it if |
|---|---|
| `Stereopticon-Setup-<version>.exe` | You want a normal install with a Start menu entry and an uninstaller. It can update itself. |
| `Stereopticon-<version>-portable.zip` | You want to run it from any folder without installing. Unzip and run `Stereopticon.exe`. |
| `Stereopticon-<version>-linux-x86_64.AppImage` | Linux (experimental). Make it executable and run it. It can update itself. |
| `Stereopticon-<version>-linux-x86_64.tar.gz` | Linux, without the AppImage. |

Windows: 64-bit Windows 10 or 11. The builds are not code-signed yet, so Windows SmartScreen may say it "protected your PC" the first time: choose **More info**, then **Run anyway**.

You do not need Node.js, git or any other developer tools to use these builds.

Stereopticon checks for new versions when it starts and offers them in a pop-up; Settings → General has the same check. To try changes before they are released, tick **Get Stereopticon nightly builds**: every change is built automatically and published on the Releases page as a pre-release (for example `v1.0.1-nightly.202612051200`).

## Using it

1. **Pick your display** in Settings → Monitors (the gear, bottom left): for example Simulated Reality for an Acer SpatialLabs or Samsung Odyssey 3D, Zondision for a Zimo M1, Side-by-side for a 3D TV or AR glasses, or Anaglyph for red/cyan glasses. Every game then uses that display's output. You can change the output, for all games or for one game, and **Restore display output** puts it back. A Simulated Reality or Zondision display that is plugged in is recognised and selected for you; with both connected, you are asked.
2. **Choose a game** from the library: the games wiz3D has an entry for, games with their own 3D mode, and every game found on your PC. Filters can be combined, for example *Own 3D mode* with *On this PC*, or *DirectX 9* with *wiz3D installed*; the **wiz3D status** filters show what has been reported working on [stereopticon.org](https://stereopticon.org/#compatibility).
3. **Install wiz3D** for that game, or just press **Launch**, which installs it first. The first time, Stereopticon downloads the latest wiz3D release. It reads the game's .exe to pick the right part of wiz3D (DirectX version, 32-bit or 64-bit) and copies it next to the .exe.
4. **Launch**. Stereopticon writes your output into wiz3D's config just before the game starts. Steam and Epic games start through their launcher unless you turn that off in Settings.

To remove wiz3D from a game, use the bin button on the game page. It deletes only the files that were added and puts back any game files that were replaced. If wiz3D was already in the game's folder, Stereopticon says which version and keeps that copy to put back.

Settings → General shows which wiz3D version you have and offers new releases. Tick **Use wiz3D beta releases** to be offered pre-releases too, including wiz3D's nightly build of its newest changes. You can also add a wiz3D build of your own. After an update, a game set up with an older version shows **Switch wiz3D here**.

On each game page you can override, for that game only:

- **wiz3D version**: keep the game on a particular release (0.4.0 or later) whatever Settings says.
- **Render path**: install a different part of wiz3D from the recommended one, for example the DX10/11 Stereo Injector or 3D Vision Direct instead of AMD HD3D for Deus Ex: Human Revolution.
- **The .exe** wiz3D goes next to, and **Open game folder**.

Changing the version or render path on an installed game turns the install button into **Reinstall**.

### Finding games

Stereopticon looks for installed games in Steam, Epic Games, GOG, Ubisoft Connect, the Xbox app, EA, Battle.net, Rockstar and other installers, in the background, and Settings → General shows how many it found in each. It finds each game's real .exe from its launcher's records, Steam's launch settings or stereopticon.org, and you can choose another on the game page.

Add any other game with the **+** button by picking its .exe: it is named from its launcher where possible and matched to the catalogue. The ⚙ button beside the game folder changes a game's name, artwork (from SteamGridDB) and graphics API. Games without a wiz3D entry can still try wiz3D; Stereopticon reads the .exe to pick the injector, and you can choose another render path.

### Games with their own 3D mode

Many games can show 3D themselves, from a setting, a config file or a launch option. The **Native 3D Games** filters list them (from [PCGamingWiki](https://www.pcgamingwiki.com/wiki/Glossary:Native_3D)), with which formats each outputs and a link to the steps, alongside games wiz3D unlocks through AMD HD3D, NVIDIA 3D Vision Direct Mode, OpenGL quad-buffer stereo and the 3D Vision Automatic-Aware list. Nothing needs installing for a game's own 3D mode.

### Stereo Loom

When a game and display need it, Stereopticon opens [Stereo Loom](https://github.com/Stereopticon-Org/StereoLoom) at the same time as the game (the button reads **Launch + Stereo Loom**), sets its display output to match, and tells you what to choose in it: for example Anaglyph in, Leia SR out, for a game whose own 3D is anaglyph only. A Zondision display is driven through Stereo Loom unless your wiz3D build includes Zondision's own files. Stereo Loom's keys are under Settings → Shortcuts.

### Recompilations, PS4 ports and emulators

If a game folder (or an .exe you add) holds one that wiz3D's Vulkan injector [supports](https://github.com/Stereopticon-Org/wiz3D/blob/main/wiki/API-Vulkan.md), the game page offers it and installs wiz3D next to the right program, and launches it through its own launcher. RPCS3 and KytyPS5 need setting up by hand.

### Linux (experimental)

The Linux build finds games from Steam (native, Flatpak or Snap) and Heroic (Epic and GOG), and starts them through Steam or Heroic (or Wine, for other games). Proton only loads wiz3D's DLLs with an override, so after installing wiz3D Stereopticon copies the launch option the game needs, for example `WINEDLLOVERRIDES="d3d9=n,b" %command%`: paste it into the game's Steam launch options (right-click the game, Properties). In Heroic or Lutris, add `WINEDLLOVERRIDES` as an environment variable instead. Stereo Loom and display detection are Windows only, so choose your display yourself.

### Reports and logs

**Report a result** on a game page (or **Report a problem** in Settings) saves a zip with a short report, your system details, Stereopticon's log and the wiz3D logs and config from the game folder, then opens a pre-filled GitHub issue for you to check, attach the zip to and submit. Nothing is sent without you submitting it.

Stereopticon always logs errors, installs and launches to `%USERPROFILE%\.stereopticon\logs` (kept for 14 days). **Detailed logging** in Settings logs everything and also switches on wiz3D's own diagnostic logging at launch.

### Output modes

Stereopticon sets wiz3D to half or full side-by-side, half or full top-and-bottom, red/cyan anaglyph, row or column interleaved, checkerboard, or Simulated Reality weave (Acer SpatialLabs, Samsung Odyssey 3D, Asus Spatial Vision, Dimenco). With wiz3D 0.5 or later, Active Shutter Glasses uses wiz3D's NVIDIA 3D Vision glasses output. wiz3D's Vulkan injector outputs Simulated Reality weave or half side-by-side.

## Building from source

You need [Node.js](https://nodejs.org) 22 or later. On Windows: `winget install OpenJS.NodeJS.LTS`.

```
git clone https://github.com/Stereopticon-Org/Stereopticon.git
cd Stereopticon
npm install
npm start
```

Or double-click `Stereopticon.cmd`, which installs dependencies on first run and starts the app from the current source.

| Command | What it does |
|---|---|
| `npm start` | Run the app from source. |
| `npm test` | Run the tests. |
| `npm run bundle` | Rebuild the catalogue index (`data/_bundle.json`, `data/_sidebar.json`) after editing `data/games/`. |
| `npm run dist` | Build the installer and portable zip into `dist/`. |
| `npm run dist:linux` | Build the AppImage and .tar.gz into `dist/` (on Linux). |

### Nightly builds and releases

Every push to `main` runs the [Nightly workflow](.github/workflows/nightly.yml): tests, a build, and a pre-release named `v<next patch>-nightly.<UTC time>` (the newest three are kept).

To make a release, set `"version"` in `package.json`, add its notes to [CHANGELOG.md](CHANGELOG.md), commit, then push a matching tag:

```
git tag v1.0.0
git push origin v1.0.0
```

The [Release workflow](.github/workflows/release.yml) runs the tests, builds the Windows and Linux files and attaches them to a **draft** release for that tag. Add the notes on the Releases page and publish it. The [CI workflow](.github/workflows/ci.yml) runs the tests on pull requests.

## What's in the repository

```
.
├── src/          Electron main process
├── renderer/     UI (HTML, CSS, JS)
├── modules/      installers, game discovery and per-tool adapters; wiz3dManager.js fetches wiz3D releases
├── data/         catalogue: games, fixes, tools, displays, outputs, pipelines
├── scripts/      data generators, setup and build helpers
├── test/         tests (node:test)
├── assets/       icon and logos
└── resources/    downloaded tools during development (not in git)
```

Stereopticon does not inject anything into games itself. It installs and configures the tools that do, which run under their own licences.

## Support

Stereopticon, wiz3D and Stereo Loom are free. If you'd like to help, donate through [Open Collective](https://opencollective.com/stereopticon), where every expense is public. Questions: hello@stereopticon.org.

## Licence

Stereopticon is licensed under the **GNU Lesser General Public License v2.1 or later** (`LGPL-2.1-or-later`). See `LICENSE` for the full text and `Notice.md` for third-party attribution.

Versions published before 22 October 2026 were released under GPL v3 and remain available under that licence.

The ReShade shaders in `resources/shaders-src/` keep their own licences, stated at the top of each file: `Anaglyph_to_SBS_or_TAB.fx` and `Pulfrich_to_SBS_or_TAB.fx` are GPL-3.0-or-later, and `3DtoElse.fx` is CC BY 3.0.
