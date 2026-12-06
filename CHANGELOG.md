# Changelog

## 1.1.0 (December 2026)

Support for wiz3D 0.5, its Vulkan games, and a first Linux build.

### wiz3D 0.5

- **Nightly builds are found again.** wiz3D's nightly is now always called `wiz3D-nightly.zip`, which Stereopticon 1.0 did not recognise, so it kept showing the older 0.4.3 nightly. Tick **Use wiz3D beta releases** in Settings to get the newest one.
- **Vulkan games.** wiz3D 0.5's Vulkan stereo injector is offered for Red Dead Redemption 2, DOOM (2016), DOOM Eternal, Wolfenstein II: The New Colossus, Wolfenstein: Youngblood and No Man's Sky, with their status from stereopticon.org. Other Vulkan games can try it too, instead of being marked "not supported yet".
- **The game's own .exe.** wiz3D goes next to the game's own .exe when Steam only lists a launcher. For example, DOOM Eternal now gets it next to `DOOMEternalx64vk.exe`, not `idTechLauncher.exe`.
- **No leftover logs.** A wiz3D release's own log folder is no longer copied into the game.

### Linux (experimental)

- **Downloads:** an AppImage, which updates itself, and a .tar.gz.
- **Finding games:** Steam games (native, Flatpak or Snap) and Heroic games (Epic and GOG).
- **Launching:** through Steam or Heroic, or Wine for other games.
- **Proton:** Proton only loads wiz3D with a launch option. After installing wiz3D, Stereopticon copies the option the game needs (for example `WINEDLLOVERRIDES="d3d9=n,b" %command%`) and says where to paste it.
- **Windows only:** Stereo Loom and display detection, so choose your display yourself.

### Known limits

- wiz3D has not yet been tested in a game on Linux. Please use **Report a result** if you try it.

## 1.0.0 (December 2026)

The first full release of Stereopticon: a launcher that finds your games, sets up [wiz3D](https://github.com/Stereopticon-Org/wiz3D) for each one, sets the output for your 3D display and launches the game.

### Your games

- Finds installed games from Steam, Epic Games, GOG, Ubisoft Connect, the Xbox app, EA, Battle.net, Rockstar and other installers, in the background, so the window never freezes. Settings shows how many came from each, and notes a Steam library on a drive that is not connected.
- Finds each game's real .exe from its launcher's records, Steam's launch settings or stereopticon.org, including Unreal Engine games' shipping .exe. You can choose another on the game page.
- Add any game by picking its .exe: it is named from its launcher where possible and matched to the catalogue.
- Change a game's name, artwork (chosen from SteamGridDB) and graphics API with ⚙ beside its folder.
- The catalogue covers the games wiz3D has an entry for, 99 games with their own 3D mode (from PCGamingWiki) and wiz3D's 3D Vision Automatic-Aware list, with the latest tested status from stereopticon.org.
- Filters can be combined: on this PC, wiz3D installed, recently played, native 3D type, stereo injector API and wiz3D status.

### wiz3D

- Downloads wiz3D the first time and keeps it up to date. Beta releases, including wiz3D's nightly build, are optional, and you can add a wiz3D build of your own.
- Reads the game's .exe to pick the right part of wiz3D (DirectX version, 32-bit or 64-bit) and installs it next to the .exe. Pressing Launch installs it first.
- Each game can keep its own wiz3D version and render path (for example 3D Vision Direct instead of AMD HD3D).
- Finds wiz3D already in a game's folder, says which version, and keeps that copy to put back.
- Uninstall removes only the files that were added and puts back any it replaced. A failed install is undone, and installing a different version or render path replaces the old one cleanly.
- Recognises recompilations, PS4 ports and emulators supported by wiz3D's Vulkan injector, installs wiz3D next to the right program and starts them through their own launcher.

### Displays and output

- Pick your display once: every game uses its output. Change it for all games or one game, and **Restore display output** puts it back.
- Simulated Reality (Acer SpatialLabs, Samsung Odyssey 3D and others) and Zondision displays are recognised when plugged in. With both connected, you are asked which you use.
- With wiz3D 0.5 or later, Active Shutter Glasses uses wiz3D's NVIDIA 3D Vision glasses output.
- Stereo Loom opens with games that need it, for example a game whose own 3D is anaglyph only on a glasses-free display, or any game on a Zondision display. Its output is set to your display, and the game page says what to choose in it.

### Also

- Updates: a pop-up offers each new version, and nightly builds are optional.
- **Report a result** and **Report a problem** gather the logs into a zip and open a pre-filled GitHub issue. Detailed logging switches on wiz3D's own diagnostics too.
- Keyboard shortcuts for wiz3D and Stereo Loom, and news from stereopticon.org, in Settings.
- An installer that can update itself, and a portable zip.

### Known limits

- Windows only (64-bit Windows 10 or 11). The builds are not code-signed yet, so SmartScreen may warn the first time.
- wiz3D's DirectX 12 and OpenGL stereo injectors are coming soon. OpenGL games with their own quad-buffer stereo already work.
- Other tools (Geo-11, UEVR, ReShade-based conversion, head tracking) are not switched on in this release.
