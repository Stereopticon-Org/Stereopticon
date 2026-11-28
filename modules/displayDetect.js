'use strict';
/**
 * modules/displayDetect.js
 *
 * Which glasses-free 3D displays are plugged in, from the names Windows reads
 * off each monitor (its EDID). No maker's SDK or software is needed.
 *
 *   Zondision          maker code ZTD, models named ZLFD... (ZLFD27001 seen)
 *   Simulated Reality  Acer SpatialLabs (maker ACR, PSV/ASV models; PSV27-2
 *                      seen), Samsung Odyssey 3D, or a name that says so
 */

const { execFile } = require('child_process');

function classify({ maker = '', name = '' }) {
    if (/^ZTD$/i.test(maker) || /^(ZLFD|ZIMO)/i.test(name)) return 'zondision';
    if (/^ACR$/i.test(maker) && /^(PSV|ASV)\d/i.test(name)) return 'sr_display';
    if (/^SAM$/i.test(maker) && /odyssey 3d|G90XF/i.test(name)) return 'sr_display';
    if (/spatial|simulated reality/i.test(name)) return 'sr_display';
    return null;
}

/** "MAKER|NAME" lines, one per connected monitor. */
function parse(output) {
    return String(output).split(/\r?\n/).filter(l => l.includes('|')).map(l => {
        const [maker, name] = l.split('|').map(s => s.trim());
        return { maker, name, kind: classify({ maker, name }) };
    });
}

const SCRIPT = "$t = { param($a) -join ($a | Where-Object { $_ } | ForEach-Object { [char]$_ }) }; " +
    "Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorID | " +
    "ForEach-Object { (& $t $_.ManufacturerName) + '|' + (& $t $_.UserFriendlyName) }";

/** Connected monitors: [{ maker, name, kind }]. Empty when Windows cannot say. */
function connected() {
    if (process.platform !== 'win32') return Promise.resolve([]);
    return new Promise(resolve => {
        execFile('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
            { windowsHide: true, timeout: 15000 }, (err, out) => resolve(err ? [] : parse(out)));
    });
}

module.exports = { connected, classify, parse };
