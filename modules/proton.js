'use strict';
/**
 * modules/proton.js
 *
 * On Linux, Windows games run through Proton (Steam) or Wine (Heroic, Lutris).
 * Wine loads its own copy of a system DLL before one in the game's folder,
 * unless WINEDLLOVERRIDES says "native, then built-in" for that DLL. wiz3D
 * sits in the game folder as d3d9.dll, dxgi.dll and so on, so each DLL it
 * puts there needs that override for the game to load it.
 */

const path = require('path');

// The DLLs wiz3D (and other injectors) replace, by Windows file name.
const PROXY_DLLS = ['d3d8', 'd3d9', 'd3d10', 'd3d10_1', 'd3d10core', 'd3d11', 'dxgi', 'ddraw',
                    'opengl32', 'vulkan-1', 'dinput8'];

/** The DLL names in a list of installed files that Wine has to load from the game folder. */
function overridesFor(files = []) {
    const names = new Set();
    for (const f of files) {
        const base = path.basename(String(f).replace(/\\/g, '/')).toLowerCase();
        const m = /^(.+)\.dll$/.exec(base);
        if (m && PROXY_DLLS.includes(m[1])) names.add(m[1]);
    }
    return [...names].sort();
}

/** WINEDLLOVERRIDES="d3d9=n,b" %command%, for a Steam game's launch options; null if none needed. */
function steamLaunchOptions(files = []) {
    const dlls = overridesFor(files);
    return dlls.length ? `WINEDLLOVERRIDES="${dlls.map(d => `${d}=n,b`).join(';')}" %command%` : null;
}

/** The environment variable on its own, for Heroic, Lutris or Wine. */
function envOverride(files = []) {
    const dlls = overridesFor(files);
    return dlls.length ? dlls.map(d => `${d}=n,b`).join(';') : null;
}

module.exports = { overridesFor, steamLaunchOptions, envOverride, PROXY_DLLS };
