'use strict';
/**
 * modules/vulkanPorts.js
 *
 * Recompilations, PS4 ports and emulators that wiz3D's Vulkan Stereo-Injector
 * supports, recognised by their program files. The list, folders and
 * requirements follow wiz3D's wiki (wiki/API-Vulkan.md) and the program names
 * its BaseProfile.xml matches.
 *
 * `manual` hosts cannot use wiz3D's vulkan-1.dll proxy and need a script or a
 * settings file edited, so Stereopticon only points at the steps.
 */

const fs   = require('fs');
const path = require('path');

const GUIDE = 'https://github.com/Stereopticon-Org/wiz3D/blob/main/wiki/API-Vulkan.md';

const HOSTS = [
    { exe: 'tlg-probe.exe',         ports: 'probe' },
    { exe: 'tlg-probe-v2.exe',      ports: 'probe' },
    { exe: 'bb-probe.exe',          ports: 'probe' },
    { exe: 'spartanport-probe.exe', title: 'God of War III (SpartanPort)',
      note: 'Set "pipeline_binary_cache": false in the port\'s settings.json.' },
    { exe: 'DriveClubGame.exe',     title: 'DriveClub (driveclub-recomp)' },
    { exe: 'GTSport.exe',           title: 'Gran Turismo Sport (RyGT)' },
    { exe: 'Cemu.exe',              title: 'Cemu', note: "Set Graphics API to Vulkan in Cemu's general settings, and do not run it as administrator." },
    { exe: 'Ryujinx.exe',           title: 'Ryubing' },
    { exe: 'lichii.exe',            title: 'Lichii' },
    { exe: 'rpcs3.exe',             title: 'RPCS3', manual: true },
    { exe: 'kyty_emulator.exe',     title: 'KytyPS5', manual: true },
];

// One program name is shared by several PS4 ports; the folder says which.
const PROBE_PORTS = [
    { match: /uncharted/,                     title: 'Uncharted: The Nathan Drake Collection (PS4 port)' },
    { match: /sotc|shadowofthecolossus/,      title: 'Shadow of the Colossus (PS4 port)',
      note: 'Turn the atmospheric fog effect off in the launcher (Effects).' },
    { match: /infamous/,                      title: 'inFAMOUS Second Son (PS4 port)',
      note: 'Use FSR, not DLSS: DLSS gives no stereo.' },
    { match: /bbport|bloodborne/,             title: 'Bloodborne (bbport)' },
    { match: /tlg|lastguardian/,              title: 'The Last Guardian (tlg_pc)' },
];

const SUBFOLDERS = ['', 'bin', 'out', 'runtime'];

function listDir(dir) {
    try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

function hostIn(dir) {
    const files = new Map(listDir(dir).filter(e => e.isFile()).map(e => [e.name.toLowerCase(), e.name]));
    for (const host of HOSTS) {
        const name = files.get(host.exe.toLowerCase());
        if (name) return { host, exe: path.join(dir, name) };
    }
    return null;
}

// The "Play <Game>.exe" a port is started with, at the top of its folder.
function launcherIn(root) {
    const name = listDir(root).find(e => e.isFile() && /^play\b.*\.exe$/i.test(e.name))?.name;
    return name ? path.join(root, name) : null;
}

function describe({ host, exe }) {
    const dir = path.dirname(exe);
    const root = SUBFOLDERS.includes(path.basename(dir).toLowerCase()) ? path.dirname(dir) : dir;
    let { title, note = null } = host;
    if (host.ports === 'probe') {
        const where = path.join(path.basename(root), path.basename(dir)).toLowerCase().replace(/[^a-z0-9]/g, '');
        const port = PROBE_PORTS.find(p => p.match.test(where));
        title = port?.title || 'PS4 port';
        note = port?.note || null;
    }
    return { title, exe, dir, root, launcher: launcherIn(root), manual: !!host.manual, note, url: GUIDE };
}

/**
 * The supported port or emulator in a folder: the folder itself, its bin, out
 * or runtime subfolder, or the same one level down. Null when there is none.
 */
function detect(folder) {
    if (!folder) return null;
    const inside = base => {
        for (const sub of SUBFOLDERS) {
            const found = hostIn(path.join(base, sub));
            if (found) return describe(found);
        }
        return null;
    };
    const direct = inside(folder);
    if (direct) return direct;
    for (const e of listDir(folder).filter(e => e.isDirectory()).slice(0, 60)) {
        const found = inside(path.join(folder, e.name));
        if (found) return found;
    }
    return null;
}

/**
 * For an .exe the user picked: the port it belongs to. The .exe is either the
 * port's own program or a launcher above it.
 */
function forExe(exePath) {
    const dir = path.dirname(exePath);
    if (HOSTS.some(h => h.exe.toLowerCase() === path.basename(exePath).toLowerCase())) {
        return describe({ host: HOSTS.find(h => h.exe.toLowerCase() === path.basename(exePath).toLowerCase()), exe: exePath });
    }
    return /^play\b/i.test(path.basename(exePath)) ? detect(dir) : null;
}

module.exports = { detect, forExe, HOSTS };
