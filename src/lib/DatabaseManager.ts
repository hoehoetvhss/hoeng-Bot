import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'fs';
import { dirname } from 'path';

import type { BaseBot } from '../@types/index.js';

const SCHEMA_VERSION = 1;

type DatabaseTransaction<T extends unknown[], R> = (db: DatabaseSync, ...args: T) => R;

const GUILD_TABLES = [
    'queues',
    'guild_volumes',
    'guild_languages',
    'guild_normalization',
    'playlists',
    'radio_stations',
] as const;

export class DatabaseManager {
    private readonly bot: BaseBot;
    private readonly dbPath: string;
    private db: DatabaseSync | null = null;

    constructor(bot: BaseBot) {
        this.bot = bot;
        this.dbPath = bot.config.database.path;
    }

    public initialize(): void {
        try {
            const dir = dirname(this.dbPath);
            if (!existsSync(dir)) {
                mkdirSync(dir, { recursive: true });
            }

            this.db = new DatabaseSync(this.dbPath);
            this.configureConnection(this.db);
            this.initializeSchema();

            this.bot.logger.child('Database').info('Database opened', { path: this.dbPath });
        } catch (error) {
            this.close();
            throw new Error(`Failed to initialize database at ${this.dbPath}: ${error}`, { cause: error });
        }
    }

    public getDatabase(): DatabaseSync {
        if (!this.db) {
            throw new Error('The database is not open');
        }

        return this.db;
    }

    public executeTransaction<T extends unknown[], R = void>(operation: DatabaseTransaction<T, R>, ...args: T): R {
        const db = this.getDatabase();
        db.exec('BEGIN IMMEDIATE');
        try {
            const result = operation(db, ...args);
            db.exec('COMMIT');
            return result;
        } catch (error) {
            try {
                db.exec('ROLLBACK');
            } catch (_) {}
            throw error;
        }
    }

    public deleteGuildData(guildId: string): void {
        this.executeTransaction((db, id: string) => {
            for (const table of GUILD_TABLES) {
                db.prepare(`DELETE FROM ${table} WHERE guild_id = ?`).run(id);
            }
        }, guildId);
    }

    public close(): void {
        if (!this.db) {
            return;
        }

        try {
            this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        } catch (_) {}

        this.db.close();
        this.db = null;
        this.bot.logger.child('Database').info('Database closed');
    }

    private configureConnection(db: DatabaseSync): void {
        db.exec(`
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA temp_store = MEMORY;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;
        `);
    }

    private initializeSchema(): void {
        this.executeTransaction((txDb) => {
            const row = txDb.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
            const version = Number(row?.user_version ?? 0);
            if (version === SCHEMA_VERSION) {
                txDb.exec(`
                    CREATE TABLE IF NOT EXISTS guild_normalization (
                        guild_id TEXT PRIMARY KEY,
                        max_amplitude REAL NOT NULL,
                        adaptive INTEGER NOT NULL
                    );
                `);
                return;
            }

            if (txDb.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table'").get()) {
                throw new Error(
                    `The database has schema version ${version}, but this bot needs version ${SCHEMA_VERSION}. ` +
                        'Move the file away to start with an empty database.',
                );
            }

            txDb.exec(`
                CREATE TABLE queues (
                    guild_id TEXT PRIMARY KEY,
                    voice_channel_id TEXT NOT NULL,
                    text_channel_id TEXT NOT NULL,
                    tracks TEXT NOT NULL
                );

                CREATE TABLE queue_playback (
                    guild_id TEXT PRIMARY KEY,
                    volume INTEGER NOT NULL,
                    repeat_mode INTEGER NOT NULL,
                    paused INTEGER NOT NULL,
                    position INTEGER NOT NULL,
                    FOREIGN KEY (guild_id) REFERENCES queues(guild_id) ON DELETE CASCADE
                );

                CREATE TABLE guild_volumes (
                    guild_id TEXT PRIMARY KEY,
                    volume INTEGER NOT NULL
                );

                CREATE TABLE guild_languages (
                    guild_id TEXT PRIMARY KEY,
                    language TEXT NOT NULL
                );

                CREATE TABLE guild_normalization (
                    guild_id TEXT PRIMARY KEY,
                    max_amplitude REAL NOT NULL,
                    adaptive INTEGER NOT NULL
                );

                CREATE TABLE blacklisted_users (
                    user_id TEXT PRIMARY KEY,
                    created_by TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                );

                CREATE TABLE bot_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE playlists (
                    id INTEGER PRIMARY KEY,
                    guild_id TEXT NOT NULL,
                    name TEXT NOT NULL COLLATE NOCASE,
                    created_by TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    UNIQUE(guild_id, name)
                );

                CREATE TABLE playlist_tracks (
                    id INTEGER PRIMARY KEY,
                    playlist_id INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    url TEXT NOT NULL,
                    encoded TEXT,
                    author TEXT,
                    duration INTEGER,
                    position INTEGER NOT NULL,
                    added_by TEXT NOT NULL,
                    added_at INTEGER NOT NULL,
                    FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
                );

                CREATE INDEX idx_playlist_tracks_playlist_position
                    ON playlist_tracks(playlist_id, position);

                CREATE TABLE radio_stations (
                    id INTEGER PRIMARY KEY,
                    guild_id TEXT NOT NULL,
                    name TEXT NOT NULL COLLATE NOCASE,
                    url TEXT NOT NULL,
                    created_by TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    UNIQUE(guild_id, name),
                    UNIQUE(guild_id, url)
                );
            `);
            txDb.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
        });
    }
}
