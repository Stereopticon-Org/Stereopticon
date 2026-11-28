/**
 * renderer/output-rules.js
 *
 * The decisions behind the Monitors settings and launching, kept free of the
 * page so they can be tested:
 *
 *   - which output a game gets: the selected display's own, unless the user
 *     has changed it for that display;
 *   - when Stereo Loom has to run beside a game, and what to pick in it;
 *   - when a remembered game folder belongs to a different game.
 */
(function (root) {
    'use strict';

    // Output names differ only in spacing and case between the data files and
    // the code ("Red / Cyan", "Red/Cyan").
    const loose = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    /** The option in `options` (strings) that means the same as `wanted`. */
    function matchName(options, wanted) {
        if (!wanted) return null;
        return options.find(o => loose(o) === loose(wanted)) || null;
    }

    /**
     * The global output to use.
     *   display      selected display card id, or null / 'none'
     *   displayMode  { output, sub } that display takes, or null
     *   stored       what was saved: { primary, sub, display }
     * Returns { primary, sub, custom } or null when there is nothing to apply.
     * With a display selected, a saved output only counts when it was chosen
     * for that same display.
     */
    function globalOutput(display, displayMode, stored) {
        const has = display && display !== 'none' && displayMode;
        if (!has) return stored?.primary ? { primary: stored.primary, sub: stored.sub || null, custom: false } : null;
        if (stored?.primary && stored.display === display) {
            const same = stored.primary === displayMode.output &&
                         (!displayMode.sub || !stored.sub || loose(stored.sub) === loose(displayMode.sub));
            if (!same) return { primary: stored.primary, sub: stored.sub || null, custom: true };
        }
        return { primary: displayMode.output, sub: displayMode.sub || null, custom: false };
    }

    // ── Stereo Loom ──────────────────────────────────────────────
    // Displays Stereopticon cannot be fed directly by a game's side-by-side.
    const LOOM_DISPLAYS = { sr_display: 'Leia SR', zondision: 'Zondision' };

    // Formats Stereo Loom can take from a game, best first, with the name its
    // "Stereo 3D Input" list uses.
    const LOOM_INPUTS = [
        ['sbs', 'Side-by-Side'], ['tab', 'Top-and-Bottom'], ['interlaced', 'Interleaved'],
        ['checkerboard', 'Checkerboard'], ['frame_packing', 'Frame Packing'],
        ['frame_sequential', 'Frame Sequential'], ['anaglyph', 'Anaglyph'],
    ];

    // The output selected on screen, as one of the formats above.
    function formatOfOutput(outputId) {
        const id = String(outputId || '');
        if (id.startsWith('sbs')) return 'sbs';
        if (id.startsWith('tab')) return 'tab';
        if (id === 'interleaved_checkerboard') return 'checkerboard';
        if (id.startsWith('interleaved')) return 'interlaced';
        if (id.startsWith('anaglyph')) return 'anaglyph';
        if (id === 'sr_weave') return 'sr';
        if (id === 'frame_packing' || id === 'frame_sequential') return id;
        return null;    // VR, quilt: Stereo Loom has nothing to offer here
    }

    /**
     * Does Stereo Loom need to run with this game?
     *   kind     'native' (the game's own 3D mode) or 'wiz3d'
     *   formats  what a native game can output; empty when unknown
     *   exclusive  the native mode only works with one maker's software
     * Returns null, or { input, output } naming what to choose in Stereo Loom.
     */
    function loomPlan({ kind, formats = [], exclusive = null, display, outputId, wiz3dZondision = false }) {
        const want = formatOfOutput(outputId);
        const loomDisplay = LOOM_DISPLAYS[display] || (want === 'sr' ? LOOM_DISPLAYS.sr_display : null);

        if (kind === 'wiz3d') {
            // wiz3D weaves for SR itself. For a Zondision display it needs
            // Stereo Loom, unless the installed build has Zondision's files.
            return display === 'zondision' && !wiz3dZondision ? { input: want === 'tab' ? 'Top-and-Bottom' : 'Side-by-Side', output: 'Zondision' } : null;
        }
        if (kind !== 'native' || exclusive || (!want && !loomDisplay)) return null;
        // The game can drive the display by itself.
        if (loomDisplay === LOOM_DISPLAYS.sr_display && formats.includes('sr')) return null;
        if (!loomDisplay && (!formats.length || formats.includes(want))) return null;

        const input = formats.length
            ? LOOM_INPUTS.find(([f]) => formats.includes(f))
            : LOOM_INPUTS[0];
        if (!input) return null;    // only driver modes (HD3D, 3D Vision, quad-buffer)
        const outputs = { sbs: 'Side-by-Side', tab: 'Top-and-Bottom', interlaced: 'Row Interleaved', checkerboard: 'Checkerboard',
                          anaglyph: 'Anaglyph', frame_packing: 'HDMI Frame Packing', frame_sequential: '3D Vision' };
        return { input: input[1], output: loomDisplay || outputs[want] };
    }

    // ── Remembered game folders ──────────────────────────────────
    const folderKey = p => String(p || '').replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();

    /**
     * True when `saved` is not where the scan found this game but is where it
     * found another one. An older build remembered whatever the folder box
     * showed when you changed games, which left entries like that behind.
     */
    function isAnotherGamesFolder(saved, gameId, scanned = {}) {
        const s = folderKey(saved), own = folderKey(scanned[gameId]);
        if (!s || !own || s === own) return false;
        return Object.entries(scanned).some(([id, p]) => id !== gameId && folderKey(p) === s);
    }

    // ── Which display to use ─────────────────────────────────────
    const GLASSES_FREE = ['sr_display', 'zondision'];
    /**
     * Given the chosen display and the 3D displays plugged in:
     * { select } to switch to one, { ask: true } to let the user pick, or {}.
     * A TV or glasses the user chose is never overridden (they cannot be
     * detected).
     */
    function chooseDisplay(current, connected = []) {
        const found = [...new Set(connected)].filter(k => GLASSES_FREE.includes(k));
        const none = !current || current === 'none';
        if (none) return found.length === 1 ? { select: found[0] } : found.length > 1 ? { ask: true } : {};
        if (!GLASSES_FREE.includes(current) || found.includes(current)) return {};
        return found.length === 1 ? { select: found[0] } : {};
    }

    // ── Library filters ──────────────────────────────────────────
    /**
     * Whether a game passes the selected filters. Choices within one group
     * widen the list (DirectX 9 or DirectX 11); different groups narrow it
     * (own 3D mode, and on this PC). Groups marked `all` narrow even within
     * themselves.
     *   selected: [{ group, all, test(game) }]
     */
    function passesFilters(game, selected) {
        const any = new Map();
        for (const f of selected) {
            if (f.all) { if (!f.test(game)) return false; }
            else any.set(f.group, any.get(f.group) || !!f.test(game));
        }
        return [...any.values()].every(Boolean);
    }

    const api = { chooseDisplay, passesFilters, matchName, globalOutput, loomPlan, formatOfOutput, isAnotherGamesFolder };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.OutputRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
