const { findUnrealShippingExe, isUnrealGame, waitForProcessAndInject } = require('../modules/gameEngineUtils');
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs   = require('fs');
const os   = require('os');
const { scanGame, scanAllGames, getSteamCommonPaths, getSteamLibraries, folderMatches } = require('../modules/gameRegistry');
const gameLibraries = require('../modules/gameLibraries');
const logger      = require('../modules/logger');
logger.install();
const appSettings = require('../modules/appSettings');
const gamePrefs   = require('../modules/gamePrefs');
const userGames   = require('../modules/userGames');
const reporter    = require('../modules/reporter');
const siteData    = require('../modules/siteData');
const stereoLoom  = require('../modules/stereoLoom');
const appUpdater  = require('../modules/appUpdater');

// Name, artwork, API and catalogue match the user set on a game's details
// dialog (gamePrefs[gameId].details), applied over the catalogue's own.
function applyDetailsToRow(row, d) {
    if (!d) return row;
    const out = { ...row };
    if (d.title) out.title = String(d.title).replace(/[<>]/g, '');
    if (d.steam_app_id) out.steam_app_id = String(d.steam_app_id);
    if (d.api) out.graphics_apis = [d.api === 'dx10-11' ? 'dx11' : d.api];
    if (d.art_poster) out.art_poster = d.art_poster;
    if (d.art_hero) out.art_hero = d.art_hero;
    return out;
}
const { execSync } = require('child_process');
const DATA_DIR     = path.join(__dirname, '..', 'data');
const BUNDLE_PATH  = path.join(DATA_DIR, '_bundle.json');
const SIDEBAR_PATH = path.join(DATA_DIR, '_sidebar.json');

// In-memory cache. The full bundle (5 MB+, 7,500 games) is parsed once per
// app launch and held forever. Per-game lookup is a Map for O(1) detail
// fetches; the sidebar projection is sent over IPC at startup so the
// renderer can paint the 7,500-row list with ~70% less data than the
// full bundle. Rebuild via: node scripts/build-data-bundle.js
let _bundleCache  = null;
let _sidebarCache = null;
let _gameById     = null;

function _readJsonFile(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { return null; }
}

function _readBundle() {
    if (_bundleCache) return _bundleCache;
    const fromFile = fs.existsSync(BUNDLE_PATH) && _readJsonFile(BUNDLE_PATH);
    if (fromFile && Array.isArray(fromFile.games)) { _bundleCache = fromFile; }
    else {
        // Cold fallback: build in-memory by walking data/.
        console.warn('[data] Bundle missing or invalid — walking data/ directly. Run scripts/build-data-bundle.js to speed up.');
        const readDir = (name) => {
            const dir = path.join(DATA_DIR, name);
            if (!fs.existsSync(dir)) return [];
            return fs.readdirSync(dir).filter(f => f.endsWith('.json'))
                .map(f => _readJsonFile(path.join(dir, f))).filter(Boolean);
        };
        _bundleCache = { games: readDir('games'), pipelines: readDir('pipelines'), outputs: readDir('outputs') };
    }
    _gameById = new Map();
    for (const g of _bundleCache.games || []) _gameById.set(g.id, g);
    return _bundleCache;
}

function _readSidebar() {
    if (_sidebarCache) return _sidebarCache;
    const fromFile = fs.existsSync(SIDEBAR_PATH) && _readJsonFile(SIDEBAR_PATH);
    if (fromFile && Array.isArray(fromFile.games)) { _sidebarCache = fromFile; return _sidebarCache; }
    // Cold fallback: derive sidebar projection from the full bundle.
    const b = _readBundle();
    _sidebarCache = {
        games:     (b.games || []).map(g => ({
            id: g.id, title: g.title, steam_app_id: g.steam_app_id || '',
            native_outputs: [], has_headtracking: false, has_native_stereo: false,
            rendering_methods: [], recommended_fix_type: '', fix_count: (g.fixes || []).length,
        })),
        pipelines: b.pipelines || [],
        outputs:   b.outputs   || [],
    };
    return _sidebarCache;
}

function loadAllGames()     { return _readBundle().games     || []; }
function loadAllPipelines() { return _readBundle().pipelines || []; }
function loadAllOutputs()   { return _readBundle().outputs   || []; }
// The catalogue plus games it does not list: games found on this PC
// and games the user added by picking an .exe (modules/userGames.js).
function loadSidebar() {
    const sb = _readSidebar();
    let extra = [];
    // Games outside the catalogue come from the last library scan (cached),
    // so start-up never waits for a scan; game:scanAll refreshes them.
    try {
        const last = gameLibraries.cached();
        if (last?.extras) userGames.setDiscovered(last.extras);
        extra = userGames.sidebarRows();
    } catch (e) { console.warn('[userGames] could not load the last scan:', e.message); }
    const prefs = gamePrefs.readAll();
    const rows = [...sb.games, ...extra].map(r => prefs[r.id]?.details ? applyDetailsToRow(r, prefs[r.id].details) : r);
    return { ...sb, games: rows };
}
function loadOneGame(id) {
    _readBundle();
    const base = _gameById?.get(id) || (/^(steam|user|epic|gog|ubisoft|xbox|windows)_/.test(String(id)) ? userGames.getOne(id) : null);
    const d = base && gamePrefs.get(id).details;
    if (!d) return base;
    const game = { ...base };
    if (d.title) game.title = d.title;
    if (d.steam_app_id) game.steam_app_id = String(d.steam_app_id);
    if (d.api) game.graphics_api = d.api;
    if (d.art_poster) game.art_poster = d.art_poster;
    if (d.art_hero) game.art_hero = d.art_hero;
    // A game added by hand can borrow the profile of the catalogue game it is.
    const match = d.match_id && _gameById?.get(d.match_id);
    if (match && !(game.fixes || []).length) {
        game.fixes = match.fixes || [];
        game.matched_title = match.title;
        if (!d.api && match.graphics_api) game.graphics_api = match.graphics_api;
    }
    return game;
}
const { installFix, installUEVRProfile, installUE3D, readUEVRConfig, writeUEVRConfig, readVRto3DConfig, writeVRto3DConfig, installVRto3D, isVRto3DInstalled, getVRto3DConfigDir, writeVRto3DGameProfile, getCacheInfo, clearCache, prepareWiz3D } = require('../modules/installer');
const { isInside, samePath } = require('../modules/appPaths');
const installManifest = require('../modules/installManifest');
const { getFullState, applyAndSave, resetToDefaults, snapshotDefaults } = require('../modules/iniEditor');
const { markInstalled, markUninstalled, isInstalled, getInstallRecord,
        getInstalledGameIds, getAllInstalled, setInstallExtra } = require('../modules/installState');
const { writeUEVRAutoConfig, buildUEVRConfig, cleanupAutoConfig } = require('../modules/uevrAutoConfig');
const { installReshade, detectReShadeInstall, detectGraphicsApi, getReshadeStatus, getShadersForPipeline } = require('../modules/reshade');
const { spawn, execFile } = require('child_process');
const { getDisplaySettings, writeDisplaySetting } = require('../modules/displaySettings');
const profileManager = require('../modules/profileManager');
const DISPLAYS_DIR   = path.join(__dirname, '..', 'data', 'displays');

// Progress messages can arrive after the window has closed (a download still
// running at quit); sending to a destroyed window throws.
function safeSend(sender, channel, data) {
    try { if (sender && !sender.isDestroyed()) sender.send(channel, data); } catch { /* window gone */ }
}

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        frame: false,
        backgroundColor: '#020810',
        icon: path.join(__dirname, '..', 'assets', 'icon.png'),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        }
    });
    win.loadFile(path.join(__dirname, '../renderer/index.html'));

    // Development aid: STEREOPTICON_SCREENSHOT=<file.png> saves the window a
    // few seconds after start-up and quits. STEREOPTICON_SCREENSHOT_JS runs a
    // script in the page first (to open a dialog, pick a game, ...).
    if (process.env.STEREOPTICON_SCREENSHOT) {
        win.webContents.once('did-finish-load', () => setTimeout(async () => {
            try {
                if (process.env.STEREOPTICON_SCREENSHOT_JS) {
                    await win.webContents.executeJavaScript(process.env.STEREOPTICON_SCREENSHOT_JS);
                    await new Promise(r => setTimeout(r, 2500));
                }
                const img = await win.webContents.capturePage();
                fs.writeFileSync(process.env.STEREOPTICON_SCREENSHOT, img.toPNG());
            } finally {
                app.quit();
            }
        }, 6000));
    }

    // CI check: STEREOPTICON_SMOKE=<file.png> starts the app, lets the library
    // scan run, saves a screenshot and exits 1 if the page or the main process
    // logged an error, so a build that cannot start is caught before release.
    if (process.env.STEREOPTICON_SMOKE) {
        const errors = [];
        win.webContents.on('console-message', (...args) => {
            const d = args[0]?.level !== undefined ? args[0] : { level: args[1], message: args[2], sourceId: args[4] };
            if (d.level === 'error' || d.level === 3) errors.push(`page: ${d.message} (${d.sourceId || ''})`);
        });
        win.webContents.on('render-process-gone', (_, d) => errors.push(`page crashed: ${d.reason}`));
        process.on('uncaughtException', e => errors.push(`main: ${e.stack || e.message}`));
        process.on('unhandledRejection', e => errors.push(`main (promise): ${e?.stack || e}`));
        win.webContents.once('did-finish-load', () => setTimeout(async () => {
            try {
                const games = await win.webContents.executeJavaScript('(window.gamesData || gamesData || []).length').catch(() => -1);
                const img = await win.webContents.capturePage();
                fs.writeFileSync(process.env.STEREOPTICON_SMOKE, img.toPNG());
                console.log(`[smoke] ${process.platform}: ${games} games listed, ${errors.length} error(s)`);
                for (const e of errors) console.log(`[smoke] ${e}`);
                if (games <= 0) errors.push('no games listed');
            } catch (e) {
                errors.push(`smoke: ${e.message}`);
            }
            app.exit(errors.length ? 1 : 0);
        }, 12000));
    }
}

// ── Display / monitor settings ────────────────────────────────
// Returns all known display profiles with detected status + current values.
ipcMain.handle('display:getSettings', () => {
    try {
        return { success: true, profiles: getDisplaySettings() };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// Write a single setting for a display profile.
// profileId: e.g. 'acer_spatiallabs'
// settingId: e.g. 'focus_detection'
// value:     boolean (true = on, false = off)
ipcMain.handle('display:writeSetting', (_, { profileId, settingId, value }) => {
    try {
        return writeDisplaySetting(profileId, settingId, value);
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── Data loaders ──────────────────────────────────────────────
ipcMain.handle('games:loadAll',     () => loadAllGames());
ipcMain.handle('pipelines:loadAll', () => loadAllPipelines());
ipcMain.handle('outputs:loadAll',   () => loadAllOutputs());
// Lazy-load API: light sidebar projection for fast startup, full detail
// fetched on demand when the user picks a game.
ipcMain.handle('games:loadSidebar', () => loadSidebar());
ipcMain.handle('games:loadOne',     (_, { id }) => loadOneGame(id));

// Load a specific display profile by ID (for VRto3D display output configs)
ipcMain.handle('displays:loadOne', (_, { displayId }) => {
    try {
        const displayPath = path.join(DISPLAYS_DIR, `${displayId}.json`);
        if (!fs.existsSync(displayPath)) {
            return { success: false, message: `Display profile not found: ${displayId}` };
        }
        const data = JSON.parse(fs.readFileSync(displayPath, 'utf8'));
        return { success: true, data };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── Install fix ───────────────────────────────────────────────
// Folders with an install running, so two cannot write over each other.
const installing = new Set();

// Remove whatever wiz3D Stereopticon already has where the new one is going
// (another render path, or an older version): stacked installs cannot be undone.
function removeWiz3DIn(destDir, fixId) {
    const removed = [];
    for (const [id, rec] of Object.entries(getAllInstalled())) {
        const isWiz = rec.wiz3dVersion || /wiz3d/i.test(id);
        if (!isWiz || !(id === fixId || samePath(rec.installDir || rec.gamePath, destDir))) continue;
        const undone = installManifest.uninstall(id, 'wiz3d_wrapper');
        if (undone && !undone.success && !undone.missing) {
            return { removed, error: `Some files are in use (close the game first):\n${undone.locked.join('\n')}` };
        }
        markUninstalled(id);
        removed.push(id);
    }
    return { removed };
}

ipcMain.handle('install:fix', async (event, { profile, gameId, gamePath, exeName, defaultWiz3dPath, siteExe }) => {
    const lock = String(gamePath || '').toLowerCase();
    if (installing.has(lock)) return { success: false, message: 'An install is already running for this game.' };
    installing.add(lock);
    const isWiz = /^wiz3d/.test(profile.type);
    const progress = p => safeSend(event.sender, 'install:progress', p);
    let session = null, replaced = [];
    try {
        const game = gameId ? loadOneGame(gameId) : null;
        const prefs = gamePrefs.get(gameId);
        logger.info('install', `Installing ${profile.id} (${profile.type}) for ${gameId} into ${gamePath}`,
                    prefs.wiz3dVersion || prefs.wiz3dPath ? JSON.stringify(prefs) : '');
        // The same exe the game page shows. One outside the folder is never used:
        // files written there could not be backed up or removed.
        let exe = gamePath && fs.existsSync(gamePath)
            ? (await resolveGameExe({ gameId, gamePath, exeName: game?.exe_name, siteExe, steamAppId: game?.steam_app_id })).exePath : null;
        if (!exe) exe = (exeName && (!path.isAbsolute(exeName) || isInside(exeName, gamePath)) ? exeName : null) || game?.exe_name || null;
        // The page's choice, else the path stereopticon.org reports working.
        const choice = { version: prefs.wiz3dVersion || null, path: prefs.wiz3dPath || defaultWiz3dPath || null };
        let plan = null;
        if (isWiz && gamePath && fs.existsSync(gamePath)) {
            // Download and decide first; only then take the old install out.
            plan = await prepareWiz3D(profile, gamePath, exe || '', progress, game, choice);
            if (plan.error) return { success: false, message: plan.error };
            const old = removeWiz3DIn(plan.destDir, profile.id);
            replaced = old.removed;
            if (old.error) return { success: false, message: old.error, replaced };
        }
        // Record what the install changes so uninstall can undo exactly that.
        // A failed install is rolled back.
        if (gamePath && fs.existsSync(gamePath)) session = installManifest.begin(profile.id, gamePath, { exact: isWiz });
        const result = await installFix(profile, gamePath, progress, exe, {
            beforeWrite: session?.beforeWrite, game, wiz3d: choice, plan,
        });
        logger[result.success ? 'info' : 'warn']('install', result.success ? 'Installed' : 'Install failed', result.message || '');
        if (session) installManifest.finish(session, { rollback: !result.success });
        // Linux: Proton and Wine only load wiz3D's DLLs with an override, which
        // for a Steam game goes in its launch options. Copy it, ready to paste.
        let wineOverrides = null;
        if (result.success && process.platform !== 'win32') {
            const proton = require('../modules/proton');
            wineOverrides = proton.envOverride(result.installedFiles || []);
            if (wineOverrides) {
                const opts = proton.steamLaunchOptions(result.installedFiles);
                try { require('electron').clipboard.writeText(opts); } catch { /* no clipboard */ }
                result.message = `${result.message || 'Installed.'}\n\nOn Linux, Proton needs this in the game's Steam launch options ` +
                    `(right-click the game → Properties → Launch Options). It has been copied, ready to paste:\n${opts}\n\n` +
                    `In Heroic or Lutris, add the environment variable WINEDLLOVERRIDES=${wineOverrides} instead.`;
                logger.info('install', `Wine overrides for ${gameId}: ${wineOverrides}`);
            }
        }
        if (result.success) {
            const isPending = ['uevr','ue3d'].includes(profile.type);
            markInstalled(profile.id, gameId, gamePath, profile.download_url, {
                ...(isPending ? { pendingGuide: true } : {}),
                // Where the files went (next to the exe) and what was installed,
                // so launch-time config edits find the right folder.
                ...(result.installDir   ? { installDir:   result.installDir }   : {}),
                ...(result.wiz3dVersion ? { wiz3dVersion: result.wiz3dVersion, wiz3dVariant: result.variant,
                                            wiz3dPath: result.wiz3dPath || null } : {}),
                ...(wineOverrides ? { wineOverrides } : {}),
            });
        }
        return { success: true, ...result, replaced };
    } catch (e) {
        if (session) installManifest.finish(session, { rollback: true });
        logger.error('install', `Install of ${profile.id} threw:`, e.stack || e.message);
        return { success: false, message: e.message, replaced };
    } finally {
        installing.delete(lock);
    }
});

// ── Uninstall fix ─────────────────────────────────────────────
ipcMain.handle('install:uninstall', async (event, { profile, gamePath, options = {} }) => {
    // Normal path: undo exactly what the install recorded.
    const undone = installManifest.uninstall(profile.id, profile.type);

    // UEVR / UE3D normally put nothing in the game folder, so with nothing
    // recorded only the install record goes.
    if (['uevr', 'ue3d'].includes(profile.type) && !undone?.locked?.length) {
        markUninstalled(profile.id);
        return { success: true, message: `${profile.name} removed from Stereopticon.` };
    }

    if (undone?.missing) {
        if (!options.forget) return { success: false, needsForget: true, message: undone.message };
        markUninstalled(profile.id);
        return { success: true, message: 'Stereopticon has forgotten this install.' };
    }
    if (undone) {
        if (!undone.success) {
            return {
                success: false,
                message: undone.message ||
                    `Some files are in use (close the game first):\n${undone.locked.join('\n')}`,
            };
        }
        markUninstalled(profile.id);
        const lines = [];
        if (undone.removed.length)  lines.push(`Removed ${undone.removed.length} item(s).`);
        if (undone.restored.length) lines.push(`Restored ${undone.restored.length} original file(s): ${undone.restored.join(', ')}`);
        if (undone.unrecoverable?.length) {
            lines.push(`Left in place because no original copy was kept: ${undone.unrecoverable.join(', ')}. ` +
                       `Verify the game files in your store client if the game misbehaves.`);
        }
        return { success: true, message: lines.join('\n') || 'Nothing left to remove. Install record cleared.' };
    }

    // Fix installed before manifests existed: there is no record of what it
    // wrote. For Geo-11 style fixes, offer the files that look like theirs and
    // delete only once the user has seen the list. For anything else, delete nothing.
    if (!gamePath || !fs.existsSync(gamePath)) {
        return { success: false, message: `Game folder not found:\n${gamePath}\n\nCheck the Game Folder path.` };
    }
    if (!installManifest.GEO11_TYPES.includes(profile.type)) {
        markUninstalled(profile.id);
        return {
            success: true,
            message: `Install record cleared. This fix was installed before Stereopticon tracked ` +
                     `installed files, so nothing was deleted from:\n${gamePath}`,
        };
    }

    const LEGACY_GEO11 = [...new Set([
        'd3d11.dll', 'dxgi.dll', 'd3d9.dll', 'd3d12.dll',
        'd3dxdm.ini', profile.ini_file || 'd3dxdm.ini', 'd3dx.ini',
        'd3dcompiler_46.dll', 'd3dcompiler_47.dll', 'd3dcompiler_43.dll',
        'nvapi64.dll', 'nvapi32.dll',
        'd3d11_log.txt', 'nvapi_log.txt', 'Uninstall.bat',
        'ShaderFixes', 'ShaderFixesDM', 'ShaderCache', 'ShaderCacheDM',
        'DMAutoPatchCache', 'DMAutoPatchFailures',
    ])];
    const candidates = LEGACY_GEO11.filter(f => fs.existsSync(path.join(gamePath, f)));

    if (candidates.length && !options.legacyConfirmed) {
        return { success: false, needsConfirm: true, files: candidates };
    }

    const locked = [];
    candidates.forEach(f => {
        try { fs.rmSync(path.join(gamePath, f), { recursive: true, force: true }); }
        catch (e) { locked.push(`${f} (${e.code})`); }
    });
    if (locked.length > 0) {
        return { success: false, message: `Some files are in use (close the game first):\n${locked.join('\n')}` };
    }

    markUninstalled(profile.id);
    return {
        success: true,
        message: candidates.length
            ? `Removed ${candidates.length} item(s):\n${candidates.join(', ')}`
            : 'No fix files found. Install record cleared.',
    };
});

// ── installState extra fields ─────────────────────────────────
ipcMain.handle('installState:setExtra', (_, { fixId, extra }) => {
    try { setInstallExtra(fixId, extra); return { success: true }; }
    catch (e) { return { success: false, message: e.message }; }
});

// Also add to markInstalled so install:fix handler can pass extra
// ── UE3D (Monitor 3D) install ─────────────────────────────────
ipcMain.handle('install:ue3d', async (event, { profile, gamePath, exeName }) => {
    try {
        const result = await installUE3D(profile, gamePath, exeName, (progress) => {
            safeSend(event.sender, 'install:progress', progress);
        });
        return { success: true, ...result };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── UEVR config.txt read/write ────────────────────────────────
ipcMain.handle('uevr:readConfig', async (_, { exeName }) => {
    try { return { success: true, config: readUEVRConfig(exeName) }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('uevr:writeConfig', async (_, { exeName, values }) => {
    try { const p = writeUEVRConfig(exeName, values); return { success: true, path: p }; }
    catch (e) { return { success: false, message: e.message }; }
});

// ── UEVR auto-config (Stereopticon integration) ────────────────
// Writes config that Lua plugin will pick up after injection
ipcMain.handle('uevr:writeAutoConfig', async (_, { gameName, config }) => {
    try {
        const configPath = await writeUEVRAutoConfig(gameName, config);
        return { success: true, configPath: String(configPath) };
    } catch (e) {
        return { success: false, message: String(e.message) };
    }
});

// ── UEVR game name marker (for Lua plugin identification) ──────
ipcMain.handle('uevr:writeGameMarker', async (_, { gameName }) => {
    try {
        const markerPath = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 
                                      'UnrealVRMod', 'stereopticon_current_game.txt');
        const markerDir = path.dirname(markerPath);
        if (!fs.existsSync(markerDir)) {
            fs.mkdirSync(markerDir, { recursive: true });
        }
        fs.writeFileSync(markerPath, gameName, 'utf8');
        return { success: true, path: markerPath };
    } catch (e) {
        return { success: false, message: String(e.message) };
    }
});


// ── VRto3D config JSON read/write ─────────────────────────────
ipcMain.handle('vrto3d:readConfig', async () => {
    try { return { success: true, config: readVRto3DConfig() }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('vrto3d:writeConfig', async (_, { values }) => {
    try { const p = writeVRto3DConfig(values); return { success: true, path: p }; }
    catch (e) { return { success: false, message: e.message }; }
});

// ── VRto3D installation & status ──────────────────────────────
ipcMain.handle('vrto3d:isInstalled', async () => {
    try {
        const { isVRto3DInstalled } = require('../modules/installer');
        return { success: true, installed: isVRto3DInstalled() };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

ipcMain.handle('vrto3d:install', async (event, { force = false } = {}) => {
    try {
        const { installVRto3D } = require('../modules/installer');
        const result = await installVRto3D((progress) => {
            safeSend(event.sender, 'vrto3d:installProgress', progress);
        });
        return { success: true, ...result };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

ipcMain.handle('vrto3d:writeGameProfile', async (_, { exeName, settings } = {}) => {
    try {
        const { writeVRto3DGameProfile } = require('../modules/installer');
        const result = writeVRto3DGameProfile(exeName, settings);
        return { success: true, path: result };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── ReShade INI patch (section-specific) ──────────────────────
ipcMain.handle('reshade:iniPatch', (_, { iniPath, section, patches }) => {
    try {
        if (!fs.existsSync(iniPath)) return { success: false, message: 'ReShade.ini not found' };
        let content = fs.readFileSync(iniPath, 'utf8');
        // Patch each key in the specified section
        for (const [key, value] of Object.entries(patches)) {
            const sectionRe = new RegExp(`(\\[${section}\\][\\s\\S]*?)^${key}=.*$`, 'm');
            if (sectionRe.test(content)) {
                content = content.replace(sectionRe, `$1${key}=${value}`);
            } else {
                // Key doesn't exist in section — add it
                const sectionHeader = `[${section}]`;
                if (content.includes(sectionHeader)) {
                    content = content.replace(sectionHeader, `${sectionHeader}\r\n${key}=${value}`);
                } else {
                    content += `\r\n[${section}]\r\n${key}=${value}\r\n`;
                }
            }
        }
        fs.writeFileSync(iniPath, content);
        return { success: true };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── ReShade 3DGameBridge control ──────────────────────────────
ipcMain.handle('reshade:toggle3DGameBridge', (_, { gamePath, enabled }) => {
    try {
        const iniPath = path.join(gamePath, 'ReShade.ini');
        if (!fs.existsSync(iniPath)) return { success: false, message: 'ReShade.ini not found' };
        
        let content = fs.readFileSync(iniPath, 'utf8');
        
        // In ReShade.ini, addon sections are [Addon] with Name= field
        // 3DGameBridge addon line looks like: ; srReshade_v2.1.0.addon64 or similar
        // We need to find the addon configuration and enable/disable it
        
        // Look for the srReshade or 3DGameBridge addon config section
        if (enabled) {
            // Enable: uncomment the line and set it active
            content = content.replace(
                /^[\s;]*srReshade_v[\d.]+\.addon64\s*=\s*(true|false|)\s*$/mi,
                'srReshade_v2.1.0.addon64 = true'
            );
            // Also try the 32-bit variant
            content = content.replace(
                /^[\s;]*srReshade_v[\d.]+\.addon32\s*=\s*(true|false|)\s*$/mi,
                'srReshade_v2.1.0.addon32 = true'
            );
        } else {
            // Disable: set to false or comment out
            content = content.replace(
                /^[\s;]*(srReshade_v[\d.]+\.addon(?:64|32))\s*=\s*true\s*$/mi,
                '; $1 = false'
            );
        }
        
        fs.writeFileSync(iniPath, content);
        return { success: true, message: `3DGameBridge ${enabled ? 'enabled' : 'disabled'}` };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── ReShade VRServer detection/application ────────────────────
ipcMain.handle('reshade:ensureVRServer', async () => {
    try {
        const { findSteamVRDriversDir } = require('../modules/installer');
        const steamVRPath = findSteamVRDriversDir();
        if (!steamVRPath) return { success: false, message: 'SteamVR not found' };
        
        // VRServer is at: Steam\steamapps\common\SteamVR\bin\win64\vrserver.exe
        const vrServerDir = path.join(path.dirname(steamVRPath), 'bin', 'win64');
        const vrServerExe = path.join(vrServerDir, 'vrserver.exe');
        
        if (!fs.existsSync(vrServerExe)) {
            return { success: false, message: 'VRServer.exe not found at: ' + vrServerExe };
        }
        
        // Check if ReShade64.dll is already there
        const reshadeVRServerDll = path.join(vrServerDir, 'dxgi.dll');
        if (fs.existsSync(reshadeVRServerDll)) {
            return { success: true, message: 'ReShade already applied to VRServer', installed: true };
        }
        
        // Copy ReShade64.dll as dxgi.dll for VRServer (DXGI is what VRServer uses)
        const bundleRoot = path.join(__dirname, '..', 'resources', 'reshade');
        const reshade64 = path.join(bundleRoot, 'ReShade64.dll');
        
        if (!fs.existsSync(reshade64)) {
            return { success: false, message: 'ReShade64.dll not found in bundle' };
        }
        
        // Create VRServer ReShade directory if needed
        fs.mkdirSync(vrServerDir, { recursive: true });
        
        // Copy ReShade DLL
        fs.copyFileSync(reshade64, reshadeVRServerDll);
        
        // Create basic ReShade.ini for VRServer
        const iniPath = path.join(vrServerDir, 'ReShade.ini');
        if (!fs.existsSync(iniPath)) {
            // Minimal ReShade config for VRServer with 3DGameBridge addon
            const iniContent = `[GENERAL]
PresetPath=${path.join(vrServerDir, 'reshade-presets')}
TextureSearchPath=${path.join(vrServerDir, 'reshade-textures')}
EffectSearchPath=${path.join(vrServerDir, 'reshade-shaders/Shaders')}

[ADDON]
srReshade_v2.1.0.addon64 = false
`;
            fs.writeFileSync(iniPath, iniContent);
        }
        
        return { success: true, message: 'ReShade applied to VRServer', installed: true, path: vrServerDir };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── Post-launch hotkeys ───────────────────────────────────────
// Sends keyboard shortcut(s) to the game window after a delay.
// Uses PowerShell + SendKeys as a zero-dependency fallback.
// AHK is NOT required; fall back gracefully if unavailable.
ipcMain.handle('launch:sendKeys', async (_, { keys, delayMs = 2000 }) => {
    if (process.platform !== 'win32') return { success: false, message: 'Sending keys is Windows only.' };
    await new Promise(r => setTimeout(r, delayMs));
    // Convert AHK-style notation to PowerShell SendKeys notation
    // AHK: +3d (Shift+3+d)  →  PS: +3d  (same for basic combos)
    const ps = `Add-Type -Assembly 'System.Windows.Forms'; [System.Windows.Forms.SendKeys]::SendWait('${keys.replace(/'/g, "''")}')`;
    try {
        const { execSync } = require('child_process');
        // Encoded, so nothing in the key string is read by the command line.
        execSync(`powershell -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(ps, 'utf16le').toString('base64')}`, { windowsHide: true, timeout: 5000 });
        return { success: true };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── Install state queries ─────────────────────────────────────
ipcMain.handle('install:isInstalled',    (_, { fixId })  => isInstalled(fixId));
ipcMain.handle('install:getRecord',      (_, { fixId })  => getInstallRecord(fixId));
ipcMain.handle('install:allInstalled',   ()              => getAllInstalled());
ipcMain.handle('install:installedGameIds', ()            => [...getInstalledGameIds()]);

// ── UEVR profile install ──────────────────────────────────────
ipcMain.handle('install:uevrProfile', async (event, { profile }) => {
    try {
        const result = await installUEVRProfile(profile, (progress) => {
            safeSend(event.sender, 'install:progress', progress);
        });
        return { success: true, ...result };
    } catch (e) {
        return { success: false, message: e.message };
    }
});

// ── Pipeline executor (resolver-driven adapter dispatch) ─────
// Single entry point for "apply all the tool configs for this selection". The
// renderer calls this right before launching the game, replacing the scattered
// applyGeo11SettingsBeforeLaunch / 3DGameBridge inline block / etc.
ipcMain.handle('pipeline:execute', async (_, input) => {
    try {
        return await profileManager.executePipeline(input);
    } catch (e) {
        return { success: false, applied: [], errors: [e.message], warnings: [] };
    }
});

// ── Launch game ───────────────────────────────────────────────
// How a game is started:
//   1. Steam games through Steam (steam://rungameid/<id>): Steam DRM, launch
//      options and the overlay all work, and Steam starts its own launcher.
//   2. Epic games through the Epic launcher URL from their install manifest.
//   3. Anything else with Windows' "start", which shows the admin prompt for
//      games that need one and runs the exe from its own folder.
// wiz3D sits next to the game's exe, so it loads whichever way it starts.
// Settings → General → "Launch Steam and Epic games through their launcher".
// On Linux a Windows game can only start through Proton or Wine, so a
// launcher (Steam or Heroic) is always used when there is one.
function launcherUrlFor(gameId, exePath) {
    if (!gameId || (appSettings.get('launchViaLaunchers') === false && process.platform === 'win32')) return null;
    const scan = gameLibraries.cached();
    const row = userGames.list().find(g => g.id === gameId);
    const appId = scan?.steamIds?.[gameId] || row?.steam_app_id || loadOneGame(gameId)?.steam_app_id;
    if (appId && /[\\/]steamapps[\\/]common[\\/]/i.test(exePath || '')) return `steam://rungameid/${appId}`;
    return scan?.launchUrls?.[gameId] || row?.launch_url || null;
}

ipcMain.handle('game:launch', async (_, { exePath, gameId }) => {
    if (!exePath) return { success: false, message: 'No executable path provided.' };
    // The exe may sit in a subfolder of the game folder (Binaries\Win64, bin\x64...).
    if (!fs.existsSync(exePath)) {
        const { findGameExe } = require('../modules/installer');
        exePath = findGameExe(path.dirname(exePath), path.basename(exePath)) || exePath;
    }
    if (!fs.existsSync(exePath)) {
        logger.warn('launch', `Not found: ${exePath}`);
        return { success: false, message: `Executable not found:\n${exePath}\n\nCheck the Game Folder path, or choose the game's .exe on its page.` };
    }
    const url = launcherUrlFor(gameId, exePath);
    if (url) {
        logger.info('launch', `Launching ${gameId} through its launcher: ${url}`);
        const via = url.startsWith('steam:') ? 'Steam' : url.startsWith('heroic:') ? 'Heroic' : 'Epic';
        try { await shell.openExternal(url); return { success: true, via }; }
        catch (e) { logger.warn('launch', `Launcher URL failed (${e.message}); starting the exe instead`); }
    }
    if (process.platform !== 'win32') return launchWithWine(exePath, gameId);
    logger.info('launch', `Launching ${exePath}`);
    // Start-Process goes through Windows' shell: the admin prompt appears for
    // games that need it, the game runs from its own folder, and nothing of
    // Stereopticon's is inherited. A refused prompt or bad exe is reported.
    const esc = s => String(s).replace(/'/g, "''");
    const ps = `Start-Process -FilePath '${esc(exePath)}' -WorkingDirectory '${esc(path.dirname(exePath))}' -ErrorAction Stop`;
    return new Promise(resolve => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
            { windowsHide: true, timeout: 60000 }, (err, _out, stderr) => {
                if (!err) { resolve({ success: true }); return; }
                const msg = (String(stderr || '').split(/\r?\n/).find(l => l.trim()) || err.message).trim();
                logger.error('launch', `Could not start ${exePath}: ${msg}`);
                resolve({ success: false, message: `Could not start the game:\n${msg}` });
            });
    });
});

// Linux, a game no launcher knows: Wine, with the overrides wiz3D needs.
function launchWithWine(exePath, gameId) {
    const { execFileSync } = require('child_process');
    let wine = null;
    try { wine = execFileSync('which', ['wine'], { encoding: 'utf8' }).trim() || null; } catch { /* not installed */ }
    if (!wine) {
        return { success: false, message: 'Wine was not found. Start this game from Steam, Heroic or Lutris, or install Wine. ' +
            'wiz3D needs the WINEDLLOVERRIDES setting shown when it was installed.' };
    }
    const record = Object.values(getAllInstalled()).find(r => r.gameId === gameId && r.wineOverrides);
    const env = { ...process.env, ...(record ? { WINEDLLOVERRIDES: record.wineOverrides } : {}) };
    logger.info('launch', `Launching ${exePath} with Wine${record ? ` (WINEDLLOVERRIDES=${record.wineOverrides})` : ''}`);
    try {
        spawn(wine, [exePath], { cwd: path.dirname(exePath), env, detached: true, stdio: 'ignore' }).unref();
        return { success: true, via: 'Wine' };
    } catch (e) {
        return { success: false, message: `Could not start the game with Wine:
${e.message}` };
    }
}

// ── Launch game + UEVR Injector ───────────────────────────────
// For UEVR / UE3D fixes.
// Launches the game exe, then opens UEVRInjector.exe 2s later if present.
// If UEVRInjector.exe is missing, the game still launches — user injects manually.
// ── Updated game:launchWithUEVR handler ───────────────────────
// Replace the existing game:launchWithUEVR ipcMain.handle block in src/main.js
// with this version.
//
// Requires at top of main.js (add alongside other requires):
//   const { findUnrealShippingExe, isUnrealGame, waitForProcessAndInject } = require('../modules/gameEngineUtils');

ipcMain.handle('game:launchWithUEVR', async (event, { exePath }) => {
    if (!exePath) return { success: false, message: 'No executable path provided.' };
    if (!fs.existsSync(exePath)) {
        return { success: false, message: `Executable not found:\n${exePath}` };
    }

    const uevrDir      = path.join(__dirname, '..', 'resources', 'uevr');
    const injectorPath = path.join(uevrDir, 'UEVRInjector.exe');

    // ── Find the actual shipping exe if this is an Unreal launcher ──
    // e.g. user browses to Game.exe but the real target is
    // Game/Binaries/Win64/Game-Win64-Shipping.exe
    let targetExe = exePath;
    if (isUnrealGame(exePath)) {
        const shippingExe = findUnrealShippingExe(exePath);
        if (shippingExe !== exePath) {
            console.log(`[UEVR] Redirecting from launcher to shipping exe: ${shippingExe}`);
            targetExe = shippingExe;
        }
    }

    const exeBaseName = path.basename(targetExe);
    const exeDir      = path.dirname(targetExe);

    // ── Launch the game ──────────────────────────────────────
    try {
        const child = spawn(targetExe, [], {
            detached: true,
            stdio:    'ignore',
            cwd:      exeDir,
            shell:    false,
        });
        child.on('error', err => console.error('Game launch error:', err.message));
        child.unref();
    } catch (e) {
        return { success: false, message: `Failed to launch game:\n${e.message}` };
    }

    // ── Inject UEVR using Rai Pal watcher pattern ────────────
    if (!fs.existsSync(injectorPath)) {
        return {
            success:          true,
            injectorLaunched: false,
            shippingExe:      targetExe,
            message:          'Game launched. UEVRInjector.exe not found — run npm run setup to download it.',
        };
    }

    // Run injection watcher in background — don't await so launch returns immediately
    waitForProcessAndInject(exeBaseName, injectorPath, uevrDir, {
        timeoutMs:   60_000,   // wait up to 60s for process to appear
        stabilizeMs: 4_000,    // wait 4s after detection for game to finish loading
        onStatus: (msg) => {
            // Send progress updates to renderer during injection wait
            try { safeSend(event.sender, 'uevr:injectStatus', { message: msg }); } catch {}
        },
    }).then(result => {
        try {
            safeSend(event.sender, 'uevr:injectStatus', {
                message:  result.message,
                success:  result.success,
                done:     true,
            });
        } catch {}
    });

    return {
        success:          true,
        injectorLaunched: true,
        shippingExe:      targetExe,
        redirected:       targetExe !== exePath,
        message:          targetExe !== exePath
            ? `Launching ${exeBaseName} (redirected from launcher)`
            : `Launching ${exeBaseName}`,
    };
});

// ── Also add this IPC handler for the renderer to query shipping exe ──
// Used so the UI can show "will inject into Game-Win64-Shipping.exe"
// before the user clicks Launch.
ipcMain.handle('game:resolveShippingExe', async (_, { exePath }) => {
    if (!exePath || !fs.existsSync(exePath)) return { exePath, redirected: false };
    try {
        const shipping   = findUnrealShippingExe(exePath);
        const redirected = shipping !== exePath;
        return { exePath: shipping, redirected, original: exePath };
    } catch {
        return { exePath, redirected: false };
    }
});

// ── Ini editor ────────────────────────────────────────────────
ipcMain.handle('ini:getState', async (_, { fixId, iniPath }) => {
    try { return { success: true, ...getFullState(fixId, iniPath) }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('ini:apply', async (_, { fixId, iniPath, values }) => {
    try { applyAndSave(fixId, iniPath, values); return { success: true }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('ini:reset', async (_, { fixId, iniPath }) => {
    try { resetToDefaults(fixId, iniPath); return { success: true }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('ini:snapshot', async (_, { fixId, iniPath }) => {
    try { return { success: true, fields: snapshotDefaults(fixId, iniPath) }; }
    catch (e) { return { success: false, message: e.message }; }
});

// ── ReShade ───────────────────────────────────────────────────
ipcMain.handle('reshade:detect',       (_, { gamePath })              => detectReShadeInstall(gamePath));
ipcMain.handle('reshade:shadersForPipeline', (_, { steps })           => getShadersForPipeline(steps));
ipcMain.handle('reshade:status',       (_, { gamePath, profile })     => getReshadeStatus(gamePath, profile));
ipcMain.handle('reshade:updatePreset', (_, { gamePath, shaders })    => {
    try {
        const { writeReshadePreset } = require('../modules/reshade');
        writeReshadePreset(gamePath, shaders);
        return { success: true };
    } catch (e) {
        return { success: false, message: e.message };
    }
});
ipcMain.handle('reshade:detectApi',    (_, { gamePath, exePath, profile }) => detectGraphicsApi(gamePath, exePath, profile));
ipcMain.handle('reshade:install', async (event, { gamePath, exePath, profile, requiredShaders, geo11Installed }) => {
    // ReShade is installed on behalf of a fix, so its files join that fix's manifest.
    const session = (profile?.id && gamePath && fs.existsSync(gamePath))
        ? installManifest.begin(profile.id, gamePath) : null;
    try {
        const result = await installReshade({
            gamePath, exePath, profile,
            requiredShaders: requiredShaders || [],
            geo11Installed:  geo11Installed  || false,
            onProgress: data => safeSend(event.sender, 'reshade:progress', data),
        });
        if (session) installManifest.finish(session, { rollback: !result.success });
        return result;
    } catch (e) {
        if (session) installManifest.finish(session, { rollback: true });
        return { success: false, message: e.message };
    }
});

// ── Cache ─────────────────────────────────────────────────────
ipcMain.handle('install:cacheInfo',  ()  => getCacheInfo());
ipcMain.handle('install:clearCache', ()  => { clearCache(); return { success: true }; });

// ── Directory picker ──────────────────────────────────────────
ipcMain.handle('dialog:openDirectory', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return canceled ? null : filePaths[0];
});

// ── External URLs ─────────────────────────────────────────────
// Web pages, mail and Steam only: never files or other programs' schemes.
ipcMain.handle('shell:openExternal', (_, url) => /^(https?|mailto|steam|heroic):/i.test(String(url)) ? shell.openExternal(String(url)) : false);
// Reveal a local folder in Explorer/Finder. Used by the game-list right-
// click "Browse local files" action. Falls back to the parent directory if
// the exact path doesn't exist (e.g. user passed an exe that hasn't been
// downloaded yet).
ipcMain.handle('shell:openPath', async (_, p) => {
    if (!p) return { success: false, error: 'no path' };
    try {
        const stat = fs.existsSync(p) ? fs.statSync(p) : null;
        const target = (stat && stat.isFile()) ? path.dirname(p) : p;
        const result = await shell.openPath(target);
        return { success: result === '', error: result };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── Window controls ───────────────────────────────────────────
// Sender-based window lookup — getFocusedWindow() can return null if focus
// shifted during the click roundtrip (Windows reportedly drops focus briefly
// on frameless-window non-drag clicks), which was causing minimize/maximize
// to silently no-op while close still worked by accident.
function senderWindow(e) {
    return BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getFocusedWindow();
}
ipcMain.on('window:minimize', (e) => senderWindow(e)?.minimize());
ipcMain.on('window:maximize', (e) => {
    const w = senderWindow(e);
    if (!w) return;
    w.isMaximized() ? w.unmaximize() : w.maximize();
});
ipcMain.on('window:close', (e) => senderWindow(e)?.close());

// Launch the OpenTrack hub GUI directly so the user can fine-tune mappings.
// Looks in the standard locations the OpenTrack adapter also uses.
// App version — read from package.json so Settings shows the live build.
// Continues the Vireio Perception versioning lineage (v1-v4); Stereopticon
// is v5.0.0-alpha.X.
// ── wiz3D itself (downloaded from its GitHub releases) ──────────
const wiz3dManager = require('../modules/wiz3dManager');
ipcMain.handle('wiz3d:status', async (_, { checkOnline = true } = {}) => {
    try { return await wiz3dManager.status({ checkOnline }); }
    catch (e) { return { installed: null, latest: null, updateAvailable: false, error: e.message }; }
});
ipcMain.handle('wiz3d:update', async (event) => {
    try {
        const r = await wiz3dManager.installRelease(null, p => safeSend(event.sender, 'wiz3d:progress', p));
        logger.info('wiz3d', `Switched to wiz3D ${r.tag}`);
        return { success: true, tag: r.tag, name: r.name };
    } catch (e) {
        logger.warn('wiz3d', 'Update failed:', e.message);
        return { success: false, message: e.message };
    }
});
ipcMain.handle('wiz3d:listReleases', async () => {
    const current = (await wiz3dManager.status({ checkOnline: false })).installed;
    try {
        return { success: true, releases: await wiz3dManager.listReleases(), downloaded: wiz3dManager.downloadedVersions(),
                 custom: wiz3dManager.listCustom(), current };
    } catch (e) {
        return { success: false, message: e.message, releases: [], downloaded: wiz3dManager.downloadedVersions(),
                 custom: wiz3dManager.listCustom(), current };
    }
});
ipcMain.handle('wiz3d:addCustom', async (event, { kind, name }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, kind === 'zip'
        ? { title: 'Choose a wiz3D build (.zip)', properties: ['openFile'], filters: [{ name: 'Zip archives', extensions: ['zip'] }] }
        : { title: 'Choose a wiz3D build folder', properties: ['openDirectory'] });
    if (canceled || !filePaths[0]) return { success: false, canceled: true };
    try {
        const r = wiz3dManager.addCustom(filePaths[0], name);
        logger.info('wiz3d', `Added custom build ${r.tag} from ${filePaths[0]}`);
        return { success: true, ...r };
    } catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('wiz3d:removeCustom', (_, { tag }) => {
    try { wiz3dManager.removeCustom(tag); return { success: true }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('wiz3d:setDefault', (_, { tag }) => {
    try { const r = wiz3dManager.setCurrent(tag); logger.info('wiz3d', `Default is now ${tag}`); return { success: true, ...r }; }
    catch (e) { return { success: false, message: e.message }; }
});
// Everyone who has contributed to wiz3D on GitHub, for its fix credits.
// Cached for a day in ~/.stereopticon/cache/wiz3d-contributors.json.
ipcMain.handle('wiz3d:contributors', async () => {
    const file = path.join(appSettings.BASE, 'cache', 'wiz3d-contributors.json');
    try {
        const c = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (Date.now() - c.at < 24 * 60 * 60 * 1000) return c.people;
    } catch { /* not cached yet */ }
    try {
        const https = require('https');
        const people = await new Promise((resolve, reject) => {
            https.get('https://api.github.com/repos/Stereopticon-Org/wiz3D/contributors?per_page=50',
                { headers: { 'User-Agent': 'Stereopticon', Accept: 'application/vnd.github+json' } }, res => {
                let body = ''; res.setEncoding('utf8');
                res.on('data', d => { body += d; });
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(body).filter(p => p.type === 'User' && !p.login.endsWith('[bot]'))
                            .map(p => ({ login: p.login, url: p.html_url, contributions: p.contributions })));
                    } catch (e) { reject(e); }
                });
            }).on('error', reject);
        });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ at: Date.now(), people }));
        return people;
    } catch (e) {
        try { return JSON.parse(fs.readFileSync(file, 'utf8')).people; } catch { return []; }
    }
});
ipcMain.handle('wiz3d:paths', () => Object.entries(gamePrefs.WIZ3D_PATHS).map(([key, p]) => ({ key, label: p.label, type: p.type })));

// ── Settings that the main process needs ────────────────────────
ipcMain.handle('settings:get', () => {
    const s = appSettings.readAll();
    const sgdb = require('../modules/steamGridDb');
    return { ...s, steamGridDbKey: s.steamGridDbKey ? '••••' + String(s.steamGridDbKey).slice(-4) : '',
             steamGridDbAvailable: sgdb.isAvailable(), steamGridDbBuiltin: sgdb.hasBuiltinKey() };
});
ipcMain.handle('settings:set', (_, values) => {
    const next = appSettings.set(values || {});
    logger.setDetailed(next.detailedLogging);
    logger.info('settings', 'Settings changed:', JSON.stringify({ ...values, ...(values?.steamGridDbKey ? { steamGridDbKey: '(set)' } : {}) }));
    return next;
});

// ── Per-game choices (wiz3D version and render path) ────────────
ipcMain.handle('gamePrefs:get', (_, { gameId }) => gamePrefs.get(gameId));
ipcMain.handle('gamePrefs:set', (_, { gameId, values }) => {
    logger.info('gamePrefs', gameId, JSON.stringify(values));
    return gamePrefs.set(gameId, values);
});

// ── Games outside the catalogue ─────────────────────────────────
async function pickExe(event) {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: "Choose the game's .exe",
        properties: ['openFile'],
        filters: [{ name: 'Programs', extensions: ['exe'] }],
    });
    return canceled ? null : filePaths[0] || null;
}
ipcMain.handle('games:addFromExe', async (event) => {
    const exe = await pickExe(event);
    if (!exe) return { success: false, canceled: true };
    try {
        // What the launcher it came from calls it (Epic, Xbox, GOG and so on).
        const known = await gameLibraries.titleForExe(exe).catch(() => null);
        const isPort = !!require('../modules/vulkanPorts').forExe(exe);
        const game = userGames.addFromExe(exe, isPort ? undefined : known?.title);
        // Recognise it: the catalogue game with the same name gets matched, so
        // the added game uses its wiz3D profile and artwork straight away.
        const slug = s => String(s || '').toLowerCase().replace(/[™®©]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
        const all = loadAllGames();
        const match = (known?.steam_app_id && all.find(g => String(g.steam_app_id) === known.steam_app_id))
            || all.find(g => slug(g.title) === slug(game.title));
        if (match) {
            gamePrefs.set(game.id, { details: { match_id: match.id,
                ...(match.steam_app_id ? { steam_app_id: String(match.steam_app_id) } : {}) } });
        }
        gamePrefs.set(game.id, { exePath: exe });
        logger.info('games', `Added ${game.title} (${exe})${match ? `, matched to ${match.title}` : ''}`);
        const row = userGames.sidebarRows().find(r => r.id === game.id);
        return { success: true, game: loadOneGame(game.id) || game, matched: match?.title || null,
                 row: row && match?.steam_app_id ? { ...row, steam_app_id: String(match.steam_app_id) } : row };
    } catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('games:chooseExe', async (event, { gameId }) => {
    const exe = await pickExe(event);
    if (!exe) return { success: false, canceled: true };
    try { return { success: true, game: userGames.setExe(gameId, exe) }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('games:removeUser', (_, { gameId }) => { userGames.remove(gameId); return { success: true }; });

// ── Logs and reports ────────────────────────────────────────────
ipcMain.on('log:write', (_, { level, args } = {}) => logger.fromRenderer(level, args));
ipcMain.handle('logs:open', async () => {
    fs.mkdirSync(logger.LOG_DIR, { recursive: true });
    return shell.openPath(logger.LOG_DIR);
});
ipcMain.handle('report:create', async (_, ctx) => {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
        const record = ctx?.fixId ? getInstallRecord(ctx.fixId) : null;
        const r = await reporter.createReport({ ...ctx, record, appVersion: pkg.version });
        return { success: true, ...r };
    } catch (e) {
        logger.error('report', 'Report failed:', e.stack || e.message);
        return { success: false, message: e.message };
    }
});
// ── stereopticon.org data (statuses, news) ──────────────────────
ipcMain.handle('site:games', async (_, opts) => {
    try { const r = await siteData.games(opts); return { success: true, ...r }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('site:news', async (_, opts) => {
    try { const r = await siteData.news(opts); return { success: true, ...r }; }
    catch (e) { return { success: false, message: e.message }; }
});

// ── Stereo Loom ─────────────────────────────────────────────────
ipcMain.handle('loom:status', () => ({ installed: stereoLoom.installed() }));
ipcMain.handle('loom:open', async (event, display) => {
    if (display) await require('../modules/stereoLoom').setDisplayOutput(display);
    try {
        const r = await stereoLoom.open(pct => safeSend(event.sender, 'loom:progress', pct));
        logger.info('loom', `Started Stereo Loom ${r.tag}`);
        return { success: true, tag: r.tag };
    } catch (e) {
        logger.warn('loom', 'Could not start Stereo Loom:', e.message);
        return { success: false, message: e.message };
    }
});

// ── Stereopticon updates ────────────────────────────────────────
ipcMain.handle('appUpdate:check', async () => {
    try { return { success: true, ...(await appUpdater.check()) }; }
    catch (e) { return { success: false, message: e.message }; }
});
ipcMain.handle('appUpdate:install', async (event) => {
    try {
        const r = await appUpdater.downloadAndInstall(pct => safeSend(event.sender, 'appUpdate:progress', pct));
        logger.info('update', `Installing Stereopticon ${r.version}`);
        return { success: true, ...r };
    } catch (e) {
        logger.warn('update', 'Update failed:', e.stack || e.message);
        // Keep the message short; the full error is in the log.
        return { success: false, message: String(e.message || e).split('\n')[0].slice(0, 200) };
    }
});

// ── Game details (name, artwork, API, catalogue match) ──────────
ipcMain.handle('gameDetails:set', (_, { gameId, details }) => {
    const clean = {};
    for (const k of ['title', 'steam_app_id', 'api', 'match_id', 'art_poster', 'art_hero']) {
        const v = details?.[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') clean[k] = String(v).trim();
    }
    logger.info('games', `Details for ${gameId}:`, JSON.stringify(clean));
    gamePrefs.set(gameId, { details: Object.keys(clean).length ? clean : null });
    return { game: loadOneGame(gameId), row: applyDetailsToRow(
        loadSidebar().games.find(r => r.id === gameId) || {}, clean) };
});
const steamGridDb = require('../modules/steamGridDb');
ipcMain.handle('sgdb:search', async (_, { term }) => {
    try { return { success: true, items: await steamGridDb.search(term) }; }
    catch (e) { return { success: false, message: e.message, items: [] }; }
});
ipcMain.handle('sgdb:artwork', async (_, { id }) => {
    try { return { success: true, ...(await steamGridDb.artwork(id)) }; }
    catch (e) { return { success: false, message: e.message, posters: [], heroes: [] }; }
});
ipcMain.handle('steam:search', async (_, { term }) => {
    return new Promise(resolve => {
        const https = require('https');
        const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term || '')}&l=english&cc=GB`;
        https.get(url, { headers: { 'User-Agent': 'Stereopticon' } }, res => {
            let body = ''; res.setEncoding('utf8');
            res.on('data', c => { body += c; });
            res.on('end', () => {
                try {
                    const items = (JSON.parse(body).items || []).filter(i => i.type === 'app')
                        .map(i => ({ id: String(i.id), name: i.name, image: i.tiny_image }));
                    resolve({ success: true, items });
                } catch (e) { resolve({ success: false, message: e.message, items: [] }); }
            });
        }).on('error', e => resolve({ success: false, message: e.message, items: [] }));
    });
});

ipcMain.handle('games:steamLibraries', () => { try { return getSteamLibraries(); } catch { return []; } });
// ── A game's exe and any wiz3D already in its folder ───────────
// The exe comes from (in order) the one chosen on the game page, the path
// stereopticon.org gives (its game files' optional "exe" field), the
// catalogue's exe name found under the game folder, or a best guess.
const wiz3dDetect = require('../modules/wiz3dDetect');
async function resolveGameExe({ gameId, gamePath, exeName, siteExe, steamAppId }) {
    const { findGameExe } = require('../modules/installer');
    const steamLaunch = require('../modules/steamLaunch');
    const prefs = gamePrefs.get(gameId);
    const inFolder = p => isInside(p, gamePath);
    let exePath = null, source = null;
    // A recompilation, PS4 port or emulator wiz3D supports: wiz3D goes next to
    // its program, even when a launcher above it was picked.
    const port = require('../modules/vulkanPorts').detect(gamePath);
    // A program you chose yourself still wins, unless it is the port's launcher.
    // One outside this folder (another copy of the game) does not count.
    const chosen = prefs.exePath && fs.existsSync(prefs.exePath) && inFolder(prefs.exePath) ? prefs.exePath : null;
    if (port && (!chosen || /^play\b/i.test(path.basename(chosen)))) { exePath = port.exe; source = 'port'; }
    if (!exePath && chosen) { exePath = chosen; source = 'chosen'; }
    // stereopticon.org can say where the exe is, relative to the game folder ("Binaries/Win32/TheBall.exe").
    if (!exePath && siteExe && gamePath) {
        const p = path.join(gamePath, siteExe);
        if (fs.existsSync(p)) { exePath = p; source = 'website'; }
    }
    // The exe the game's launcher starts: Epic, GOG and the installed-programs
    // list from the last scan, or Steam's launch settings (looked up once).
    if (!exePath && gamePath) {
        const scan = gameLibraries.cached();
        const row = userGames.list().find(g => g.id === gameId);
        const reported = scan?.exes?.[gameId] || row?.exe_path;
        const best = reported && inFolder(reported) ? steamLaunch.bestGameExe([reported]) : null;
        if (best) { exePath = best; source = 'launcher'; }
        // The catalogue's exe, when it is there, beats Steam's launch entry,
        // which can be a launcher (DOOM Eternal lists only idTechLauncher.exe).
        if (!exePath && exeName) { exePath = findGameExe(gamePath, exeName); if (exePath) source = 'catalogue'; }
        const appId = steamAppId || scan?.steamIds?.[gameId] || row?.steam_app_id;
        if (!exePath && appId) {
            const fromSteam = await steamLaunch.findExe(appId, gamePath);
            if (fromSteam) { exePath = fromSteam; source = 'launcher'; }
        }
    }
    if (!exePath && exeName && gamePath) { exePath = findGameExe(gamePath, exeName); if (exePath) source = 'catalogue'; }
    if (!exePath && gamePath && fs.existsSync(gamePath)) { exePath = userGames.guessExe(gamePath); if (exePath) source = 'guess'; }
    return { exePath, source, port };
}
ipcMain.handle('game:inspect', async (_, args) => {
    const { gameId, gamePath } = args;
    const { exePath, source, port } = await resolveGameExe(args);
    const record = (() => {
        const game = loadOneGame(gameId);
        for (const f of game?.fixes || []) { const r = getInstallRecord(f.id); if (r) return r; }
        return getInstallRecord(`${gameId}__wiz3d_try`) || getInstallRecord(`${gameId}__wiz3d_vulkan`);
    })();
    const wiz3d = wiz3dDetect.detect([exePath && path.dirname(exePath), gamePath]);
    // Put there by Stereopticon itself, or by hand / another tool?
    if (wiz3d.found) wiz3d.byStereopticon = !!(record && record.installDir &&
        path.resolve(record.installDir).toLowerCase() === path.resolve(wiz3d.dir).toLowerCase());
    // wiz3D can drive a Zondision display itself only with these beside it.
    if (wiz3d.found) wiz3d.zondision = ['ZimoAdapter.dll', '3DS_SDK.dll'].every(f => fs.existsSync(path.join(wiz3d.dir, f)));
    return { exePath, source, wiz3d, port };
});
ipcMain.handle('game:chooseExeFor', async (event, { gameId, gamePath }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: "Choose the game's .exe (wiz3D goes next to it)",
        defaultPath: gamePath && fs.existsSync(gamePath) ? gamePath : undefined,
        properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }],
    });
    if (canceled || !filePaths[0]) return { success: false, canceled: true };
    if (gamePath && fs.existsSync(gamePath) && !isInside(filePaths[0], gamePath)) {
        return { success: false, message: `Choose an .exe inside the game folder:\n${gamePath}\n\nFor another copy of the game, change the Game Folder first.` };
    }
    gamePrefs.set(gameId, { exePath: filePaths[0] });
    if (/^(steam|user|epic|gog|ubisoft|xbox|windows)_/.test(gameId)) { try { userGames.setExe(gameId, filePaths[0]); } catch { /* not stored there */ } }
    logger.info('games', `${gameId}: exe set to ${filePaths[0]}`);
    return { success: true, exePath: filePaths[0] };
});
// The 3D displays plugged in, by the names the monitors report.
ipcMain.handle('display:connected', () => require('../modules/displayDetect').connected());
ipcMain.handle('fs:exists', (_, p) => !!p && fs.existsSync(p));
ipcMain.handle('shell:showItem', (_, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); return true; });

ipcMain.handle('app:version', () => {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
        return { version: pkg.version, name: pkg.name, productName: pkg.productName, isPackaged: app.isPackaged };
    } catch { return { version: '', name: 'stereopticon' }; }
});

ipcMain.handle('opentrack:open', () => {
    const candidates = [
        path.join(__dirname, '..', 'resources', 'opentrack', 'opentrack.exe'),
        path.join(__dirname, '..', 'lib', 'opentrack', 'opentrack.exe'),
        'C:\\Program Files\\opentrack\\opentrack.exe',
        'C:\\Program Files (x86)\\opentrack\\opentrack.exe',
    ];
    for (const p of candidates) {
        if (fs.existsSync(p)) {
            spawn(p, [], { detached: true, stdio: 'ignore', cwd: path.dirname(p) }).unref();
            return { success: true, path: p };
        }
    }
    return { success: false, message: 'OpenTrack not found — run setup or install OpenTrack manually.' };
});

// One taskbar button for the app, with its own icon, rather than Electron's.
if (process.platform === 'win32') app.setAppUserModelId('io.github.effcol.stereopticon');
app.whenReady().then(createWindow);

ipcMain.handle('game:scan', async (_, { title, exeName, steamAppId }) => {
    try { return await scanGame(title, exeName || null, steamAppId || null); }
    catch (e) { return { found: false, error: e.message }; }
});
// Every launcher is read once, asynchronously, and matched against the whole
// catalogue in memory (modules/gameLibraries.js). Returns the catalogue
// games' folders, rows for installed games the catalogue lacks, and the
// Steam libraries (with any that are not connected).
let _scanRunning = null;
ipcMain.handle('game:scanAll', async () => {
    if (_scanRunning) return _scanRunning;
    _scanRunning = (async () => {
        const started = Date.now();
        try {
            const targets = loadAllGames().map(g => ({
                id: g.id, title: g.title,
                exeName: g.exe_name || g.fixes?.[0]?.exe_name || null,
                steamAppId: g.steam_app_id || null,
            }));
            const r = await gameLibraries.scan(targets, { folderMatches });
            userGames.setDiscovered(r.extras);
            const prefs = gamePrefs.readAll();
            const rows = userGames.sidebarRows().map(row => prefs[row.id]?.details ? applyDetailsToRow(row, prefs[row.id].details) : row);
            logger.info('scan', `Found ${Object.keys(r.paths).length} catalogue games and ${r.extras.length} others in ${Date.now() - started} ms`);
            return { paths: r.paths, rows, steamLibraries: r.steamLibraries, sources: r.sources };
        } catch (e) {
            logger.error('scan', 'Library scan failed:', e.stack || e.message);
            return { paths: {}, rows: null, error: e.message };
        } finally { _scanRunning = null; }
    })();
    return _scanRunning;
});
ipcMain.handle('game:lastScan', () => {
    const c = gameLibraries.cached();
    return c ? { at: c.at, paths: c.paths, steamLibraries: c.steamLibraries, sources: c.sources } : null;
});

const EXTERNAL_SOFTWARE = {
    'newaxis': {
        name: 'NewAxis', url: 'https://github.com/marcussacana/NewAxis/releases',
        exeFile: 'NewAxis.exe',
        searchPaths: [
            '%PROGRAMFILES%\\NewAxis', '%PROGRAMFILES(X86)%\\NewAxis',
            '%LOCALAPPDATA%\\NewAxis', '%APPDATA%\\NewAxis',
        ],
        regKeys: [],
    },
    'vorpx': {
        name: 'vorpX', url: 'https://www.vorpx.com/',
        exeFile: 'vorpControl.exe',
        searchPaths: [
            '%PROGRAMFILES%\\Ralf Ostertag\\vorpX',
            '%PROGRAMFILES(X86)%\\Ralf Ostertag\\vorpX',
        ],
        regKeys: ['HKCU\\SOFTWARE\\Ralf Ostertag\\vorpX', 'HKLM\\SOFTWARE\\Ralf Ostertag\\vorpX'],
    },
};
function expandEnvVars(p) { return p.replace(/%([^%]+)%/g, (_, v) => process.env[v] || ''); }
function findExe(softwareId) {
    const def = EXTERNAL_SOFTWARE[softwareId]; if (!def) return null;
    for (const key of (def.regKeys || [])) {
        try {
            const out = execSync(`reg query "${key}" /v InstallDir`, { windowsHide: true, encoding: 'utf8', timeout: 2000 });
            const m = out.match(/InstallDir\s+REG_SZ\s+(.+)/i);
            if (m) { const c = path.join(m[1].trim(), def.exeFile); if (fs.existsSync(c)) return c; }
        } catch {}
    }
    for (const p of def.searchPaths) {
        const c = path.join(expandEnvVars(p), def.exeFile);
        if (fs.existsSync(c)) return c;
    }
    return null;
}
ipcMain.handle('software:check', (_, { softwareId }) => {
    const def = EXTERNAL_SOFTWARE[softwareId];
    if (!def) return { found: false, name: softwareId, url: null };
    const exePath = findExe(softwareId);
    return { found: !!exePath, exePath: exePath || null, name: def.name, url: def.url };
});
ipcMain.handle('software:checkForFixType', (_, { fixType }) => {
    const map = { 'geo12': 'newaxis', 'vorpx': 'vorpx' };
    const softwareId = map[fixType]; if (!softwareId) return { found: false };
    const def = EXTERNAL_SOFTWARE[softwareId]; const exePath = findExe(softwareId);
    return { found: !!exePath, softwareId, exePath: exePath || null, name: def?.name, url: def?.url };
});
ipcMain.handle('software:launch', (_, { softwareId, exePathOverride }) => {
    const exePath = exePathOverride || findExe(softwareId);
    if (!exePath) { const def = EXTERNAL_SOFTWARE[softwareId]; return { success: false, notFound: true, url: def?.url }; }
    try { spawn(exePath, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exePath) }).unref(); return { success: true }; }
    catch (e) { return { success: false, message: e.message }; }
});

// ─────────────────────────────────────────────────────────────────────────────
// Display & Profile IPC handlers
// ─────────────────────────────────────────────────────────────────────────────
// ── display:listFamilies ──────────────────────────────────────
// Returns all display family files as a flat list of family summaries.
// Used to populate the display family picker in the UI.
ipcMain.handle('display:listFamilies', async () => {
    try {
        if (!fs.existsSync(DISPLAYS_DIR)) return { success: true, families: [] };
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        const families = files.map(f => {
            try {
                const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
                return {
                    family_id:   data.family_id,
                    family_name: data.family_name,
                    summary:     data.summary || '',
                    native_input: data.native_input,
                    device_count: (data.devices || []).length,
                    file: f,
                };
            } catch { return null; }
        }).filter(Boolean);
        return { success: true, families };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── display:getFamily ─────────────────────────────────────────
// Returns the full family profile including all devices.
// Used to populate the device picker and show software/headtracking info.
ipcMain.handle('display:getFamily', async (_, { familyId }) => {
    try {
        if (!fs.existsSync(DISPLAYS_DIR)) return { success: false, error: 'Displays dir not found' };
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        for (const f of files) {
            const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
            if (data.family_id === familyId) return { success: true, family: data };
        }
        return { success: false, error: `Display family not found: ${familyId}` };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── display:getDevice ─────────────────────────────────────────
// Returns a single device's full merged profile (family defaults + device overrides).
// This is what the UI uses to show device-specific software, quirks, setup notes.
ipcMain.handle('display:getDevice', async (_, { familyId, deviceId }) => {
    try {
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        let familyData = null;
        for (const f of files) {
            const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
            if (data.family_id === familyId) { familyData = data; break; }
        }
        if (!familyData) return { success: false, error: `Family not found: ${familyId}` };
        const device = (familyData.devices || []).find(d => d.id === deviceId);
        if (!device) return { success: false, error: `Device not found: ${deviceId}` };
        const merged = {
            family_id:            familyData.family_id,
            family_name:          familyData.family_name,
            native_input:         familyData.native_input,
            accepted_fix_outputs: familyData.accepted_fix_outputs,
            vr_drivers:           familyData.vr_drivers,
            headtracking:         { ...familyData.headtracking, ...(device.headtracking_support || {}) },
            family_software:      familyData.family_software || [],
            ...device,
            vrto3d_config: {
                ...(familyData.vr_drivers?.vrto3d?.config_base || {}),
                ...(device.vrto3d_config || {}),
            },
        };
        return { success: true, device: merged };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── display:getAllDevices ─────────────────────────────────────
// Returns a flat list of all devices across all families.
// Used for a combined device picker if the UI doesn't group by family.
ipcMain.handle('display:getAllDevices', async () => {
    try {
        if (!fs.existsSync(DISPLAYS_DIR)) return { success: true, devices: [] };
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        const devices = [];
        for (const f of files) {
            const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
            for (const device of (data.devices || [])) {
                devices.push({
                    family_id:   data.family_id,
                    family_name: data.family_name,
                    id:          device.id,
                    name:        device.name,
                    vendor:      device.vendor,
                });
            }
        }
        return { success: true, devices };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── profile:preview ───────────────────────────────────────────
// Resolves the pipeline for a fix + display WITHOUT writing anything to disk.
// Used by the UI to show what steps will be applied before the user confirms.
//
// Returns:
// {
//   fixOutput:     string,       — format the fix produces (e.g. "sbs")
//   steps:         string[],     — intermediary software needed (e.g. ["3DGameBridge"])
//   vrDriver:      string|null,  — "vrto3d" | "xrgamebridge" | null
//   vrDriverConfig: object,      — config that would be written
//   warnings:      string[],     — non-fatal issues
//   incompatible:  bool,
//   displayNotes:  string|null,
// }
ipcMain.handle('profile:preview', async (_, { fix, familyId, deviceId, options = {} }) => {
    try {
        // Load and merge device profile
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        let familyData = null;
        for (const f of files) {
            const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
            if (data.family_id === familyId) { familyData = data; break; }
        }
        if (!familyData) return { success: false, error: `Family not found: ${familyId}` };

        const device = (familyData.devices || []).find(d => d.id === deviceId);
        if (!device) return { success: false, error: `Device not found: ${deviceId}` };

        // Build a flat display object that resolvePipeline expects
        const display = {
            id:                   device.id,
            name:                 device.name,
            accepted_fix_outputs: familyData.accepted_fix_outputs,
            vr_drivers:           familyData.vr_drivers,
            headtracking:         familyData.headtracking,
        };

        // Inject device VRto3D config into driver config
        if (display.vr_drivers?.vrto3d) {
            display.vr_drivers.vrto3d.config = {
                ...(familyData.vr_drivers.vrto3d.config_base || {}),
                ...(device.vrto3d_config || {}),
            };
        }

        const pipeline = profileManager.resolvePipeline(fix, display, {
            graphicsApi:    options.graphicsApi || fix.graphics_api || null,
            preferVrDriver: options.preferVrDriver || null,
        });

        return { success: true, ...pipeline };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── profile:apply ─────────────────────────────────────────────
// Resolves and APPLIES the pipeline — writes VRto3D config, UEVR profile, etc.
// Call this when the user confirms the launch setup.
//
// options: {
//   graphicsApi:             string|null,
//   preferVrDriver:          string|null,   — force "vrto3d" or "xrgamebridge"
//   enableHeadtracking:      bool,
//   headtrackingMethod:      string|null,   — "vertoxr" | "opentrack" | "leiatrack"
//   headtrackingLaunchScript: string|null,  — e.g. "start vertoxr://steamvr"
//   gameOverrides:           object,        — per-game override values
// }
ipcMain.handle('profile:apply', async (_, { fix, familyId, deviceId, options = {} }) => {
    try {
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        let familyData = null;
        for (const f of files) {
            const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
            if (data.family_id === familyId) { familyData = data; break; }
        }
        if (!familyData) return { success: false, error: `Family not found: ${familyId}` };

        const device = (familyData.devices || []).find(d => d.id === deviceId);
        if (!device) return { success: false, error: `Device not found: ${deviceId}` };

        const display = {
            id:                   device.id,
            name:                 device.name,
            accepted_fix_outputs: familyData.accepted_fix_outputs,
            vr_drivers:           familyData.vr_drivers,
            headtracking:         familyData.headtracking,
        };
        if (display.vr_drivers?.vrto3d) {
            display.vr_drivers.vrto3d.config = {
                ...(familyData.vr_drivers.vrto3d.config_base || {}),
                ...(device.vrto3d_config || {}),
            };
        }

        // Resolve pipeline
        const pipeline = profileManager.resolvePipeline(fix, display, {
            graphicsApi:    options.graphicsApi || fix.graphics_api || null,
            preferVrDriver: options.preferVrDriver || null,
        });

        if (pipeline.incompatible) {
            return { success: false, error: 'No compatible pipeline', warnings: pipeline.warnings };
        }

        const applied  = [];
        const errors   = [];
        const warnings = [...pipeline.warnings];

        // Apply VRto3D config
        if (pipeline.vrDriver === 'vrto3d') {
            const gameVROverrides = options.gameOverrides?.vrto3d || {};
            const r = profileManager.applyVRto3DConfig(pipeline.vrDriverConfig, gameVROverrides);
            if (r.success) applied.push(`VRto3D default config written → ${r.path}`);
            else errors.push(`VRto3D config: ${r.error}`);

            // Per-game VRto3D profile
            if (fix.exe_name) {
                const gameProfile = {
                    ...(fix.vrto3d_profile || {}),
                    ...(options.gameOverrides?.vrto3d_game || {}),
                };
                if (Object.keys(gameProfile).length > 0) {
                    const gp = profileManager.applyVRto3DGameProfile(fix.exe_name, gameProfile);
                    if (gp.success) applied.push(`VRto3D game profile written → ${gp.path}`);
                    else errors.push(`VRto3D game profile: ${gp.error}`);
                }
            }

            // Headtracking
            if (options.enableHeadtracking) {
                const port = familyData.headtracking?.open_track_port || 4242;
                const method = options.headtrackingMethod || familyData.headtracking?.default_method;
                if (['opentrack', 'vertoxr', 'leiatrack'].includes(method)) {
                    const ht = profileManager.enableVRto3DOpenTrack(port);
                    if (ht.success) applied.push('OpenTrack enabled in VRto3D config');
                }
                if (options.headtrackingLaunchScript) {
                    profileManager.setVRto3DLaunchScript(options.headtrackingLaunchScript);
                    applied.push(`Launch script set: ${options.headtrackingLaunchScript}`);
                }
            }
        }

        // Apply UEVR profile
        if (['uevr', 'reframework'].includes(fix.type) && fix.uevr_profile && fix.uevr_game_name) {
            const ur = profileManager.applyUEVRProfile(fix.uevr_game_name, fix.uevr_profile);
            if (ur.success) applied.push(`UEVR profile written → ${ur.path}`);
            else errors.push(`UEVR profile: ${ur.error}`);
        }

        return {
            success:  errors.length === 0,
            pipeline,
            applied,
            warnings,
            errors,
        };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// ── profile:getSoftwareStatus ─────────────────────────────────
// Checks which software items in a display profile are actually installed.
// Returns the software list with an `installed: bool` field on each.
// Used by the display settings panel to show a checklist.
ipcMain.handle('profile:getSoftwareStatus', async (_, { familyId, deviceId }) => {
    try {
        const files = fs.readdirSync(DISPLAYS_DIR).filter(f => f.endsWith('.json'));
        let familyData = null;
        for (const f of files) {
            const data = JSON.parse(fs.readFileSync(path.join(DISPLAYS_DIR, f), 'utf8'));
            if (data.family_id === familyId) { familyData = data; break; }
        }
        if (!familyData) return { success: false, error: `Family not found: ${familyId}` };

        const device = deviceId
            ? (familyData.devices || []).find(d => d.id === deviceId)
            : null;

        // Collect all relevant software entries
        const allSoftware = [
            ...(familyData.family_software || []),
            ...(device?.device_software || []),
        ];

        // Check installation for each entry using existing software:check infrastructure
        // This calls the same EXTERNAL_SOFTWARE / findExe logic already in main.js
        const results = await Promise.all(allSoftware.map(async sw => {
            // Map software id to something checkable — extend EXTERNAL_SOFTWARE as needed
            let installed = null;
            try {
                // Try to detect via known paths or registry
                installed = checkSoftwareInstalled(sw.id);
            } catch { installed = null; }
            return { ...sw, installed };
        }));

        return { success: true, software: results };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// Helper — extend this as you add more software detection
function checkSoftwareInstalled(softwareId) {
    const { execSync } = require('child_process');
    const checks = {
        'leiasr_platform': () => {
            const p = 'C:\\Program Files\\LeiaSR\\Platform\\bin';
            return require('fs').existsSync(p);
        },
        'acer_truegame': () => {
            const p = 'C:\\Program Files\\Acer\\TrueGame';
            return require('fs').existsSync(p);
        },
        'newaxis': () => {
            const p = 'C:\\Program Files\\NewAxis';
            return require('fs').existsSync(p);
        },
        '3dgamebridge': () => {
            // Installed as a ReShade addon — check resources dir
            const addonDir = require('path').join(__dirname, '..', 'resources', 'reshade', 'addons');
            return require('fs').readdirSync(addonDir).some(f => f.startsWith('srReshade'));
        },
        'vertoxr': () => {
            try { execSync('where vertoxr', { windowsHide: true, stdio: 'pipe' }); return true; } catch { return false; }
        },
    };
    return checks[softwareId] ? checks[softwareId]() : null;
}