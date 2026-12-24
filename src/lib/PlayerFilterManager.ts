import { filtersConfig } from '../utils/constants.js';

import type { Player } from 'lavashark';
import type { FilterOptions } from 'lavashark/typings/src/@types/index.js';
import type { Bot } from '../@types/index.js';

export type PresetFilterName = keyof typeof filtersConfig;
export type PluginFilterKey = 'normalization' | 'high-pass' | 'low-pass' | 'echo';

export type NormalizationFilterConfig = {
    maxAmplitude: number;
    adaptive: boolean;
};

export type PassFilterConfig = {
    cutoffFrequency: number;
    boostFactor: number;
};

export type EchoFilterConfig = {
    echoLength: number;
    decay: number;
};

export type PluginFilterMap = {
    normalization?: NormalizationFilterConfig;
    'high-pass'?: PassFilterConfig;
    'low-pass'?: PassFilterConfig;
    echo?: EchoFilterConfig;
};

export type GuildFilterState = FilterOptions & {
    equalizer?: number[];
    pluginFilters?: PluginFilterMap;
};

/**
 * Manages active audio filters per guild and synchronizes them with LavaShark's native player filters.
 */
export class PlayerFilterManager {
    readonly #activeFilters = new Map<string, GuildFilterState>();
    readonly #nodeFiltersCache = new Map<string, { filters: string[]; expiresAt: number }>();
    readonly #sessionInitialized = new Set<string>();
    static readonly #CACHE_TTL_MS = 60_000;

    /**
     * Return a shallow copy of the active filter state for a guild.
     */
    public getActiveFilters(guildId: string): GuildFilterState {
        const state = this.#activeFilters.get(guildId);
        if (!state) return {};

        return {
            ...state,
            pluginFilters: state.pluginFilters ? { ...state.pluginFilters } : undefined,
        };
    }

    /**
     * Check whether any standard or plugin filter is currently active for a guild.
     */
    public hasActiveFilters(guildId: string): boolean {
        const state = this.#activeFilters.get(guildId);
        if (!state) return false;

        const hasStandard = Object.entries(state).some(
            ([key, value]) => key !== 'pluginFilters' && value !== undefined,
        );
        const hasPlugin = state.pluginFilters ? Object.keys(state.pluginFilters).length > 0 : false;
        return hasStandard || hasPlugin;
    }

    /**
     * Fetch and cache the list of filter names supported by the player's current Lavalink node.
     */
    public async getSupportedFilters(player: Player): Promise<string[] | null> {
        const node = player.node;
        if (!node) return null;

        const cached = this.#nodeFiltersCache.get(node.identifier);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.filters;
        }

        try {
            const info = await node.getInfo();
            const filters = Array.isArray(info?.filters) ? info.filters : [];
            this.#nodeFiltersCache.set(node.identifier, {
                filters,
                expiresAt: Date.now() + PlayerFilterManager.#CACHE_TTL_MS,
            });
            return filters;
        } catch {
            return null;
        }
    }

    /**
     * Check whether the player's current Lavalink node supports the given plugin filter.
     */
    public async isPluginFilterSupported(player: Player, filterKey: PluginFilterKey): Promise<boolean> {
        const supported = await this.getSupportedFilters(player);
        if (supported === null) return true;
        return supported.includes(filterKey);
    }

    /**
     * Apply a named filter preset while preserving active normalization when the preset does not override it.
     * @returns The first unsupported plugin filter key, or `null` when applied successfully.
     */
    public async applyPreset(player: Player, presetName: PresetFilterName): Promise<PluginFilterKey | null> {
        const preset = filtersConfig[presetName] as GuildFilterState;

        if (preset.pluginFilters) {
            for (const key of Object.keys(preset.pluginFilters) as PluginFilterKey[]) {
                const supported = await this.isPluginFilterSupported(player, key);
                if (!supported) {
                    return key;
                }
            }
        }

        const current = this.getActiveFilters(player.guildId);
        const preservedNormalization = current.pluginFilters?.normalization;
        const nextPluginFilters = preset.pluginFilters ? structuredClone(preset.pluginFilters) : undefined;
        const mergedPluginFilters =
            preservedNormalization && !nextPluginFilters?.normalization
                ? { ...nextPluginFilters, normalization: { ...preservedNormalization } }
                : nextPluginFilters;

        const nextState: GuildFilterState = {
            ...preset,
            equalizer: preset.equalizer ? [...preset.equalizer] : undefined,
            pluginFilters: mergedPluginFilters,
        };

        this.#activeFilters.set(player.guildId, nextState);
        await this.#sendFilters(player, nextState);
        return null;
    }

    /**
     * Enable or update a single Lavalink plugin filter for the player.
     * @returns `false` if the current node does not support the plugin filter.
     */
    public async setPluginFilter<K extends PluginFilterKey>(
        player: Player,
        filterKey: K,
        config: NonNullable<PluginFilterMap[K]>,
    ): Promise<boolean> {
        const supported = await this.isPluginFilterSupported(player, filterKey);
        if (!supported) {
            return false;
        }

        const current = this.getActiveFilters(player.guildId);
        const nextState: GuildFilterState = {
            ...current,
            pluginFilters: {
                ...current.pluginFilters,
                [filterKey]: config,
            },
        };

        this.#activeFilters.set(player.guildId, nextState);
        await this.#sendFilters(player, nextState);
        return true;
    }

    /**
     * Remove a single plugin filter, clearing all filters if no other filters remain active.
     */
    public async removePluginFilter(player: Player, filterKey: PluginFilterKey): Promise<void> {
        const current = this.getActiveFilters(player.guildId);
        if (!current.pluginFilters || !(filterKey in current.pluginFilters)) {
            return;
        }

        const nextPluginFilters = { ...current.pluginFilters };
        delete nextPluginFilters[filterKey];

        const hasRemainingPlugin = Object.keys(nextPluginFilters).length > 0;
        const nextState: GuildFilterState = {
            ...current,
            pluginFilters: hasRemainingPlugin ? nextPluginFilters : undefined,
        };

        const hasRemainingStandard = Object.entries(nextState).some(
            ([key, value]) => key !== 'pluginFilters' && value !== undefined,
        );
        if (!hasRemainingPlugin && !hasRemainingStandard) {
            await this.clearFilters(player, false);
            return;
        }

        this.#activeFilters.set(player.guildId, nextState);
        await this.#sendFilters(player, nextState);
    }

    /**
     * Apply the guild's default normalization filter once per playback session when configured.
     */
    public async ensureDefaultNormalization(bot: Bot, player: Player): Promise<void> {
        if (this.#sessionInitialized.has(player.guildId)) {
            return;
        }
        this.#sessionInitialized.add(player.guildId);

        const defaultConfig = bot.guildNormalizationManager?.get(player.guildId);
        if (!defaultConfig) {
            return;
        }

        const current = this.getActiveFilters(player.guildId);
        if (current.pluginFilters?.normalization) {
            return;
        }

        await this.setPluginFilter(player, 'normalization', defaultConfig);
    }

    /**
     * Clear all active filters on the player, optionally keeping the active normalization filter.
     */
    public async clearFilters(player: Player, preserveNormalization = false): Promise<void> {
        const current = this.getActiveFilters(player.guildId);
        const preservedNormalization = preserveNormalization ? current.pluginFilters?.normalization : undefined;

        if (preservedNormalization) {
            const nextState: GuildFilterState = {
                pluginFilters: {
                    normalization: { ...preservedNormalization },
                },
            };
            this.#activeFilters.set(player.guildId, nextState);
            await this.#sendFilters(player, nextState);
            return;
        }

        this.#activeFilters.delete(player.guildId);
        await player.filters.clear();
    }

    /**
     * Discard cached filter and session state when a player is destroyed.
     */
    public clearState(guildId: string): void {
        this.#activeFilters.delete(guildId);
        this.#sessionInitialized.delete(guildId);
    }

    // Delegate to LavaShark's native Filters API so node failover (moveNode) restores active filters automatically.
    async #sendFilters(player: Player, state: GuildFilterState): Promise<void> {
        await player.filters.set(state);
    }
}

export const playerFilterManager = new PlayerFilterManager();
export default PlayerFilterManager;
