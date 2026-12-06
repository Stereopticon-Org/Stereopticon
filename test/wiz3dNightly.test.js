'use strict';
const test = require('node:test');
const assert = require('node:assert');
const wiz3d = require('../modules/wiz3dManager');

const release = (date, sha, updated) => ({
    tag_name: 'nightly-latest', prerelease: true, published_at: '2026-11-28T19:16:08Z',
    name: `wiz3D nightly 0.4.3-dev (${date} / ${sha})`,
    assets: [{ name: `wiz3D-nightly-${date}-${sha}.zip`, updated_at: updated, size: 10, browser_download_url: 'https://example.invalid/z.zip' }],
});

test("each rolling wiz3D nightly is its own version", () => {
    const a = wiz3d.toRelease(release('2026-11-28', '9ec09255', '2026-11-28T19:16:00Z'));
    const b = wiz3d.toRelease(release('2026-11-29', '0123abcd', '2026-11-29T02:10:00Z'));
    assert.strictEqual(a.tag, 'v0.4.3-nightly.2026-11-28-9ec09255');
    assert.ok(a.prerelease && wiz3d.isSupported(a.tag));
    assert.notStrictEqual(a.tag, b.tag);
    assert.ok(b.publishedAt > a.publishedAt, 'ordered by when the file was built');
});

// From December 2026 the zip is always wiz3D-nightly.zip; the date and commit
// are only in the title.
test("a nightly with a fixed zip name is still found", () => {
    const rel = {
        tag_name: 'nightly-latest', prerelease: true, published_at: '2026-11-28T19:16:08Z',
        target_commitish: '4b08b819b38e9ffdca73f8f9828fb4f0a3577473',
        name: 'wiz3D nightly 0.5.0-dev (2026-12-06 / 4b08b819)',
        assets: [{ name: 'wiz3D-nightly.zip', updated_at: '2026-12-06T14:59:13Z', size: 10, browser_download_url: 'https://example.invalid/z.zip' }],
    };
    const r = wiz3d.toRelease(rel);
    assert.strictEqual(r.tag, 'v0.5.0-nightly.2026-12-06-4b08b819');
    assert.strictEqual(r.publishedAt, '2026-12-06T14:59:13Z');
    // Without the stamp in the title, the file's date and the commit built.
    const bare = wiz3d.toRelease({ ...rel, name: 'wiz3D nightly 0.5.0-dev' });
    assert.strictEqual(bare.tag, 'v0.5.0-nightly.2026-12-06-4b08b819');
});
