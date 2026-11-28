'use strict';
/**
 * modules/adapters/wiz3d-vulkan.js
 *
 * Adapter for wiz3D's Vulkan Stereo-Injector. Same wiz3D_Config.xml as the
 * other wrappers, but it only presents SR weave or half side-by-side.
 */

const wiz3dConfig = require('../wiz3dConfig');

async function applyConfig(ctx) {
    if (ctx?.fix?.type !== 'wiz3d_vulkan') return { success: true, applied: [], errors: [], warnings: [] };
    const outputId = ctx.outputId === 'sr_weave' ? 'sr_weave' : ctx.outputId ? 'sbs_half' : ctx.outputId;
    return wiz3dConfig.applyLaunchConfig({ ...ctx, outputId });
}

module.exports = {
    id:   'wiz3d_vulkan',
    name: 'wiz3D Vulkan',
    applyConfig,
};
