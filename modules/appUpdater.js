'use strict';
/**
 * modules/appUpdater.js
 *
 * Updates for Stereopticon itself, from its GitHub releases.
 *
 *   Installed copy (Setup.exe): the new release's installer is downloaded and
 *   started, and Stereopticon quits so it can replace the files. Works the
 *   same for releases and nightly pre-releases.
 *   Linux AppImage: the new AppImage is downloaded over the old one and
 *   Stereopticon restarts from it.
 *   Portable copy, .tar.gz or running from source: no self-update; the user is
 *   sent to the release page.
 *
 * The channel comes from Settings → About (stable, or beta with pre-releases).
 */

const fs   = require('fs');
const path = require('path');
const https = require('https');
const appSettings = require('./appSettings');

const REPO = 'Stereopticon-Org/Stereopticon';

let electronApp = null;
try { electronApp = require('electron').app; } catch { /* tests */ }

// Set by the AppImage runtime to the .AppImage file being run.
const appImagePath = () => (process.platform === 'linux' && process.env.APPIMAGE) || null;

/** Installed by the NSIS installer (has its uninstaller next to the exe), or an AppImage. */
function isInstalledCopy() {
    if (!electronApp?.isPackaged) return false;
    if (appImagePath()) return true;
    if (process.platform !== 'win32') return false;
    const dir = path.dirname(process.execPath);
    try { return fs.readdirSync(dir).some(f => /^Uninstall .*\.exe$/i.test(f)); }
    catch { return false; }
}

function versionParts(v) {
    const m = /(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))?/.exec(String(v));
    return m ? { nums: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null;
}
/** a > b, with a pre-release lower than its final version. */
function isNewer(a, b) {
    const x = versionParts(a), y = versionParts(b);
    if (!x || !y) return false;
    for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] > y.nums[i];
    if (x.pre === y.pre) return false;
    if (!x.pre) return true;
    if (!y.pre) return false;
    return x.pre.localeCompare(y.pre, undefined, { numeric: true }) > 0;
}

function fetchReleases() {
    return new Promise((resolve, reject) => {
        https.get(`https://api.github.com/repos/${REPO}/releases?per_page=20`,
            { headers: { 'User-Agent': 'Stereopticon', Accept: 'application/vnd.github+json' } }, res => {
            if (res.statusCode !== 200) { res.resume(); reject(new Error(`GitHub returned HTTP ${res.statusCode}`)); return; }
            let body = ''; res.setEncoding('utf8');
            res.on('data', c => { body += c; });
            res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
        }).on('error', reject);
    });
}

/**
 * { current, latest: {version, name, url, prerelease}|null, updateAvailable,
 *   canInstall, channel }
 */
async function check() {
    const channel = appSettings.get('appChannel') === 'beta' ? 'beta' : 'stable';
    const current = electronApp?.getVersion?.() || require('../package.json').version;
    const published = (await fetchReleases()).filter(r => !r.draft);
    // Until the first full release (1.0) there are only nightly builds, so
    // those are offered whichever channel is chosen.
    const stable = published.filter(r => !r.prerelease);
    const releases = channel === 'beta' || !stable.length ? published : stable;
    // GitHub does not return releases newest first (it gave nightly 8, 4,
    // then 10), so take the highest version, not the first in the list.
    const rel = releases.reduce((best, r) =>
        !best || isNewer(r.tag_name.replace(/^v/, ''), best.tag_name.replace(/^v/, '')) ? r : best, null);
    // The file this platform updates from: the Windows installer or the AppImage.
    const wanted = process.platform === 'linux' ? /\.AppImage$/i : /Setup.*\.exe$/i;
    const setup = rel && (rel.assets || []).find(a => wanted.test(a.name));
    const latest = rel ? { version: rel.tag_name.replace(/^v/, ''), name: rel.name || rel.tag_name,
                           url: rel.html_url, prerelease: !!rel.prerelease,
                           setupUrl: setup?.browser_download_url || null, setupName: setup?.name || null,
                           setupSize: setup?.size || 0 } : null;
    return {
        current, latest, channel,
        updateAvailable: !!(latest && isNewer(latest.version, current)),
        canInstall: isInstalledCopy(),
    };
}

function download(url, dest, size, onProgress, redirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'Stereopticon' } }, res => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
                res.resume();
                resolve(download(new URL(res.headers.location, url).toString(), dest, size, onProgress, redirects - 1));
                return;
            }
            if (res.statusCode !== 200) { res.resume(); reject(new Error(`GitHub returned HTTP ${res.statusCode}`)); return; }
            const total = Number(res.headers['content-length']) || size || 0;
            let done = 0;
            const out = fs.createWriteStream(dest);
            res.on('data', c => { done += c.length; if (total) onProgress(Math.round(done / total * 100)); });
            res.on('error', reject); out.on('error', reject);
            out.on('finish', () => resolve());
            res.pipe(out);
        }).on('error', reject);
    });
}

/** Download the newer installer, start it, and quit so it can update the files. */
async function downloadAndInstall(onProgress = () => {}) {
    if (!isInstalledCopy()) throw new Error('Only the installed copy can update itself. Download the new version from the release page.');
    const info = await check();
    if (!info.updateAvailable) throw new Error('No newer version was found.');
    if (!info.latest.setupUrl) throw new Error(`Release ${info.latest.version} has no installer to download.`);
    const appImage = appImagePath();
    if (appImage) {
        // Download beside the running AppImage, then swap it in: the running
        // copy keeps its open file, and the restart runs the new one.
        const next = appImage + '.update';
        await download(info.latest.setupUrl, next, info.latest.setupSize, onProgress);
        if (info.latest.setupSize && fs.statSync(next).size !== info.latest.setupSize) {
            fs.rmSync(next, { force: true });
            throw new Error('The download was incomplete. Try again.');
        }
        fs.chmodSync(next, 0o755);
        fs.renameSync(next, appImage);
        electronApp.relaunch({ execPath: appImage, args: [] });
        setTimeout(() => electronApp.quit(), 500);
        return { version: info.latest.version };
    }
    const dest = path.join(require('os').tmpdir(), info.latest.setupName);
    await download(info.latest.setupUrl, dest, info.latest.setupSize, onProgress);
    const got = require('fs').statSync(dest).size;
    if (info.latest.setupSize && got !== info.latest.setupSize) throw new Error('The download was incomplete. Try again.');
    // Quit only once the installer is really running (antivirus can hold it for a moment).
    await require('./stereoLoom').startWithRetry(dest);
    setTimeout(() => electronApp.quit(), 500);
    return { version: info.latest.version };
}

module.exports = { check, downloadAndInstall, isNewer, isInstalledCopy };
