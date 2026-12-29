import type { Bot, GuildNormalizationTableRow } from '../@types/index.js';
import type { Logger } from './logger/Logger.js';
import type { NormalizationFilterConfig } from './PlayerFilterManager.js';

export class GuildNormalizationManager {
    readonly #log: Logger;
    private readonly bot: Bot;
    private readonly guildNormalization: Map<string, NormalizationFilterConfig> = new Map();

    constructor(bot: Bot) {
        this.bot = bot;
        this.#log = bot.logger.child('Normalization');
    }

    public initialize(): void {
        try {
            const db = this.bot.databaseManager.getDatabase();
            const rows = db
                .prepare('SELECT guild_id, max_amplitude, adaptive FROM guild_normalization')
                .all() as unknown as GuildNormalizationTableRow[];
            for (const row of rows) {
                this.guildNormalization.set(row.guild_id, {
                    maxAmplitude: row.max_amplitude,
                    adaptive: row.adaptive === 1,
                });
            }

            this.#log.info('Loaded server normalization settings', { count: this.guildNormalization.size });
        } catch (error) {
            this.#log.error('Failed to initialize', error);
        }
    }

    public get(guildId: string): NormalizationFilterConfig | null {
        const config = this.guildNormalization.get(guildId);
        return config ? { ...config } : null;
    }

    public set(guildId: string, config: NormalizationFilterConfig): void {
        try {
            this.bot.databaseManager.executeTransaction(
                (db, id: string, maxAmplitude: number, adaptive: number) => {
                    db.prepare(
                        'INSERT OR REPLACE INTO guild_normalization (guild_id, max_amplitude, adaptive) VALUES (?, ?, ?)',
                    ).run(id, maxAmplitude, adaptive);
                },
                guildId,
                config.maxAmplitude,
                config.adaptive ? 1 : 0,
            );
            this.guildNormalization.set(guildId, { ...config });
        } catch (error) {
            this.#log.error('Failed to set normalization', error, { guildId });
        }
    }

    public clear(guildId: string): void {
        try {
            this.bot.databaseManager.executeTransaction((db, id: string) => {
                db.prepare('DELETE FROM guild_normalization WHERE guild_id = ?').run(id);
            }, guildId);
            this.guildNormalization.delete(guildId);
        } catch (error) {
            this.#log.error('Failed to clear normalization', error, { guildId });
        }
    }

    public evict(guildId: string): void {
        this.guildNormalization.delete(guildId);
    }

    public close(): void {
        this.guildNormalization.clear();
    }
}

export default GuildNormalizationManager;
