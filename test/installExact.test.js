'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Backups go under the home folder: point that somewhere throwaway first.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'st-home-'));
process.env.USERPROFILE = home;
process.env.HOME = home;
const manifest = require('../modules/installManifest');
const { isInside } = require('../modules/appPaths');

function game(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-game-'));
    for (const [rel, body] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), body);
    }
    return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
function write(session, root, rel, body) {
    const p = path.join(root, rel);
    session.beforeWrite(p);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
}

test('only the files an install wrote are removed again', () => {
    const root = game({ 'game.exe': 'exe', 'bin/d3d9.dll': 'the game own' });
    const session = manifest.begin('exact_a', root, { exact: true });
    write(session, root, 'bin/d3d9.dll', 'wiz3d');
    write(session, root, 'bin/new/added.dll', 'wiz3d');
    fs.writeFileSync(path.join(root, 'save.dat'), 'written while installing');   // not ours
    manifest.finish(session);
    assert.strictEqual(manifest.uninstall('exact_a', 'wiz3d_wrapper').success, true);
    assert.strictEqual(read(root, 'bin/d3d9.dll'), 'the game own');
    assert.ok(!fs.existsSync(path.join(root, 'bin/new')));
    assert.strictEqual(read(root, 'save.dat'), 'written while installing');
});

test('a game file whose name differs only in capitals is put back, not deleted', { skip: process.platform !== 'win32' }, () => {
    const root = game({ 'D3D9.DLL': 'the game own' });
    const session = manifest.begin('exact_b', root, { exact: true });
    write(session, root, 'd3d9.dll', 'wiz3d');
    manifest.finish(session);
    manifest.uninstall('exact_b', 'wiz3d_wrapper');
    assert.strictEqual(read(root, 'D3D9.DLL'), 'the game own');
});

test('a failed install leaves other changes in the folder alone', () => {
    const root = game({ 'settings.ini': 'old' });
    const session = manifest.begin('exact_c', root, { exact: true });
    write(session, root, 'wrapper.dll', 'wiz3d');
    fs.writeFileSync(path.join(root, 'settings.ini'), 'changed by the game');
    fs.writeFileSync(path.join(root, 'save.dat'), 'save');
    manifest.finish(session, { rollback: true });
    assert.ok(!fs.existsSync(path.join(root, 'wrapper.dll')));
    assert.strictEqual(read(root, 'settings.ini'), 'changed by the game');
    assert.strictEqual(read(root, 'save.dat'), 'save');
});

test('inside means below the folder, not beside it', () => {
    assert.ok(isInside('C:/Games/Doom/bin/doom.exe', 'C:/Games/Doom'));
    assert.ok(!isInside('C:/Games/Doom Eternal/doom.exe', 'C:/Games/Doom'));
    assert.ok(!isInside('C:/Games/doom.exe', 'C:/Games/Doom'));
});
