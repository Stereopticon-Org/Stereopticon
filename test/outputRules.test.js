'use strict';
const test = require('node:test');
const assert = require('node:assert');
const rules = require('../renderer/output-rules');

const SR = { output: 'sr_weave', sub: null };

test('a display uses its own output, whatever was saved before', () => {
    // The old build saved an output with no display beside it.
    const got = rules.globalOutput('sr_display', SR, { primary: 'anaglyph', sub: 'Red / Cyan' });
    assert.deepStrictEqual(got, { primary: 'sr_weave', sub: null, custom: false });
});

test('an output chosen for this display is kept, and marked as changed', () => {
    const got = rules.globalOutput('sr_display', SR, { primary: 'sbs', sub: 'Half SBS', display: 'sr_display' });
    assert.deepStrictEqual(got, { primary: 'sbs', sub: 'Half SBS', custom: true });
    assert.strictEqual(rules.globalOutput('anaglyph', { output: 'anaglyph', sub: 'Red/Cyan' },
        { primary: 'anaglyph', sub: 'Red / Cyan', display: 'anaglyph' }).custom, false);
});

test('an anaglyph-only game starts Stereo Loom on a glasses-free display', () => {
    const fez = { kind: 'native', formats: ['anaglyph'] };
    assert.deepStrictEqual(rules.loomPlan({ ...fez, display: 'sr_display', outputId: 'sr_weave' }),
        { input: 'Anaglyph', output: 'Leia SR' });
    assert.deepStrictEqual(rules.loomPlan({ ...fez, display: 'sbs_generic', outputId: 'sbs_half' }),
        { input: 'Anaglyph', output: 'Side-by-Side' });
    assert.strictEqual(rules.loomPlan({ ...fez, display: 'anaglyph', outputId: 'anaglyph_red_cyan' }), null);
});

test('Stereo Loom is left alone when it is not needed or cannot help', () => {
    assert.strictEqual(rules.loomPlan({ kind: 'native', formats: ['sr'], display: 'sr_display', outputId: 'sr_weave' }), null);
    assert.strictEqual(rules.loomPlan({ kind: 'native', formats: ['hd3d'], display: 'sr_display', outputId: 'sr_weave' }), null);
    assert.strictEqual(rules.loomPlan({ kind: 'native', formats: ['sbs'], exclusive: 'Acer SpatialLabs', display: 'sr_display', outputId: 'sr_weave' }), null);
    assert.strictEqual(rules.loomPlan({ kind: 'wiz3d', display: 'sr_display', outputId: 'sr_weave' }), null);
});

test('a Zondision display needs Stereo Loom for wiz3D too', () => {
    assert.deepStrictEqual(rules.loomPlan({ kind: 'wiz3d', display: 'zondision', outputId: 'sbs_half' }),
        { input: 'Side-by-Side', output: 'Zondision' });
});

test("another game's folder is not believed", () => {
    const scanned = { hr: 'D:\\Games\\Deus Ex - Human Revolution', md: 'D:\\Games\\Deus Ex Mankind Divided' };
    assert.ok(rules.isAnotherGamesFolder('D:\\Games\\Deus Ex Mankind Divided\\', 'hr', scanned));
    assert.ok(!rules.isAnotherGamesFolder('E:\\Copies\\Human Revolution', 'hr', scanned), 'a folder of your own choosing stays');
    assert.ok(!rules.isAnotherGamesFolder(scanned.hr, 'hr', scanned));
    assert.ok(!rules.isAnotherGamesFolder(scanned.md, 'unscanned', scanned));
});

test('filters widen within a group and narrow across groups', () => {
    const on = (group, test, all = false) => ({ group, all, test });
    const dx9 = on('Injector', g => g.api === 'dx9'), dx11 = on('Injector', g => g.api === 'dx11');
    const installed = on('Library', g => g.installed, true), onPc = on('Library', g => g.onPc, true);
    const game = { api: 'dx11', installed: false, onPc: true };
    assert.ok(rules.passesFilters(game, []));
    assert.ok(rules.passesFilters(game, [dx9, dx11]));
    assert.ok(rules.passesFilters(game, [dx11, onPc]));
    assert.ok(!rules.passesFilters(game, [dx9, onPc]));
    assert.ok(!rules.passesFilters(game, [onPc, installed]));
});
