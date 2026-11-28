'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ports = require('../modules/vulkanPorts');

function folder(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ports-'));
    for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
        fs.writeFileSync(path.join(root, f), '');
    }
    return root;
}

test('ports that share a program name are told apart by their folder', () => {
    const root = folder(['bbport-windows/Play Bloodborne.exe', 'bbport-windows/bin/bb-probe.exe',
                         'uncharted-windows/bin/bb-probe.exe']);
    const bb = ports.detect(path.join(root, 'bbport-windows'));
    assert.strictEqual(bb.title, 'Bloodborne (bbport)');
    assert.strictEqual(path.basename(bb.dir), 'bin');
    assert.strictEqual(path.basename(bb.launcher), 'Play Bloodborne.exe');
    assert.match(ports.detect(path.join(root, 'uncharted-windows')).title, /^Uncharted/);
});

test('picking a port launcher finds the program behind it', () => {
    const root = folder(['SotC-PC/Play SotC.exe', 'SotC-PC/bin/bb-probe.exe']);
    const got = ports.forExe(path.join(root, 'SotC-PC', 'Play SotC.exe'));
    assert.match(got.title, /^Shadow of the Colossus/);
    assert.match(got.note, /fog/);
});

test('emulators that need setting up by hand are marked, ordinary games ignored', () => {
    assert.strictEqual(ports.detect(folder(['rpcs3.exe'])).manual, true);
    assert.strictEqual(ports.detect(folder(['game.exe', 'bin/other.exe'])), null);
});
