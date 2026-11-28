'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const libs = require('../modules/gameLibraries');

test('an added .exe is named from its Xbox config or its launcher entry', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-xbox-'));
    const content = path.join(root, 'XboxGames', 'Some Folder', 'Content');
    fs.mkdirSync(path.join(content, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(content, 'MicrosoftGame.config'), '<Game><ShellVisuals DefaultDisplayName="Forza Horizon 5"/></Game>');
    assert.deepStrictEqual(await libs.titleForExe(path.join(content, 'bin', 'game.exe'), []), { title: 'Forza Horizon 5' });

    const entries = [{ source: 'epic', title: 'MudRunner', dir: path.join(root, 'Epic', 'MudRunner') }];
    assert.deepStrictEqual(await libs.titleForExe(path.join(root, 'Epic', 'MudRunner', 'x', 'mud.exe'), entries), { title: 'MudRunner' });
    assert.strictEqual(await libs.titleForExe(path.join(root, 'Elsewhere', 'a.exe'), entries), null);
});

test("the Xbox library folder is read from a drive's .GamingRoot", () => {
    // As written by the Xbox app: "RGBX", 1, "XboxGames\0" in UTF-16.
    const real = Buffer.from(
        '5247425801000000' + Buffer.from('XboxGames\0', 'utf16le').toString('hex'), 'hex');
    assert.deepStrictEqual(libs.parseGamingRoot(real), ['XboxGames']);
    assert.deepStrictEqual(libs.parseGamingRoot(Buffer.concat([real.subarray(0, 8), Buffer.from('My Xbox Games\0', 'utf16le')])), ['My Xbox Games']);
    assert.deepStrictEqual(libs.parseGamingRoot(Buffer.from('nonsense....')), []);
});
