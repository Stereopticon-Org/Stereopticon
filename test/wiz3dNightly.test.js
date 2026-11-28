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
