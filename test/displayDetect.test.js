'use strict';
const test = require('node:test');
const assert = require('node:assert');
const detect = require('../modules/displayDetect');
const rules = require('../renderer/output-rules');

test('3D displays are told apart from ordinary monitors', () => {
    const got = detect.parse('ACR|PSV27-2\r\nAOC|AG276QZD\r\nZTD|ZLFD27001\r\nSAM|S95H\r\n');
    assert.deepStrictEqual(got.map(m => m.kind), ['sr_display', null, 'zondision', null]);
});

test('the only 3D display connected is chosen; with two you are asked', () => {
    assert.deepStrictEqual(rules.chooseDisplay(null, ['zondision']), { select: 'zondision' });
    assert.deepStrictEqual(rules.chooseDisplay('none', ['zondision', 'sr_display']), { ask: true });
    assert.deepStrictEqual(rules.chooseDisplay('sr_display', ['zondision']), { select: 'zondision' });
    assert.deepStrictEqual(rules.chooseDisplay('sr_display', ['zondision', 'sr_display']), {});
    assert.deepStrictEqual(rules.chooseDisplay('sbs_generic', ['zondision']), {}, 'a TV or glasses you chose stays');
    assert.deepStrictEqual(rules.chooseDisplay('zondision', []), {});
});

test('wiz3D drives a Zondision display itself when its build can', () => {
    assert.strictEqual(rules.loomPlan({ kind: 'wiz3d', display: 'zondision', outputId: 'sbs_half', wiz3dZondision: true }), null);
});
