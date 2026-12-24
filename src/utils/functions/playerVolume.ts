import type { Player } from 'lavashark';

import type { Bot } from '../../@types/index.js';

/**
 * Resolve the target volume for a player from player state, guild default, or bot config.
 */
export function getTargetVolume(bot: Bot, player: Player): number {
    return player.setting?.volume ?? bot.guildVolumeManager?.get(player.guildId) ?? bot.config.bot.volume.default;
}

/**
 * Resolve the effective volume from player settings or configured defaults
 * without falling back to LavaShark's hardcoded 100 default.
 */
export function getEffectiveVolume(bot: Bot, player: Player): number {
    return player.setting?.volume ?? getTargetVolume(bot, player);
}

/**
 * Persist the target volume in player settings and send it to the Lavalink node when assigned.
 *
 * LavaShark 2.4 requires an integer volume and throws if `player.setVolume` is called before a node is assigned,
 * so the value is rounded and sent only when `player.node` is available.
 */
export async function applyPlayerVolume(bot: Bot, player: Player, volume?: number): Promise<number> {
    const targetVolume = Math.round(volume ?? getTargetVolume(bot, player));

    if (player.setting) {
        player.setting.volume = targetVolume;
    }

    if (player.node) {
        await player.setVolume(targetVolume);
    }

    return targetVolume;
}
