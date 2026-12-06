'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const proton = require('../modules/proton');
const { heroicGames } = require('../modules/gameLibraries');

test('Proton overrides name only the DLLs wiz3D put in the game folder', () => {
    const files = ['d3d9.dll', 'S3DWrapperD3D9.dll', 'wiz3D_Config.xml', 'Binaries/Win64/dxgi.dll'];
    assert.deepStrictEqual(proton.overridesFor(files), ['d3d9', 'dxgi']);
    assert.strictEqual(proton.steamLaunchOptions(files), 'WINEDLLOVERRIDES="d3d9=n,b;dxgi=n,b" %command%');
    assert.strictEqual(proton.envOverride(['vulkan-1.dll', 'S3DWrapperVK.dll']), 'vulkan-1=n,b');
    assert.strictEqual(proton.steamLaunchOptions(['readme.txt']), null);
});

test("Heroic's Epic and GOG games are found, with a launch link", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heroic-'));
    const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), JSON.stringify(data)); };
    put('legendaryConfig/legendary/installed.json', {
        Fortnite: { app_name: 'Fortnite', title: 'Fortnite', install_path: '/games/Fortnite', executable: 'FortniteGame/Binaries/Win64/FortniteClient.exe' },
    });
    put('gog_store/installed.json', { installed: [
        { appName: '1207658930', install_path: '/games/Witcher 2', platform: 'windows' },
        { appName: '42', install_path: '/games/NativeLinux', platform: 'linux' },
    ] });
    put('store_cache/gog_library.json', { games: [{ app_name: '1207658930', title: 'The Witcher 2' }] });
    const games = await heroicGames([dir]);
    fs.rmSync(dir, { recursive: true, force: true });
    assert.strictEqual(games.length, 2, 'a native Linux build is skipped');
    assert.strictEqual(games[0].launchUrl, 'heroic://launch?appName=Fortnite&runner=legendary');
    assert.strictEqual(games[1].title, 'The Witcher 2');
    assert.strictEqual(games[1].launchUrl, 'heroic://launch?appName=1207658930&runner=gog');
});
