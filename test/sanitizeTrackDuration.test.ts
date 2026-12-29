import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sanitizeTrackDuration } from '../src/utils/functions/sanitizeTrackDuration.js';

import type { Track } from 'lavashark';

const LONG_MAX_VALUE = Number(9_223_372_036_854_775_807n);

describe('sanitizeTrackDuration', () => {
    it('keeps a normal track duration unchanged', () => {
        const track = {
            isStream: false,
            duration: { label: '03:11', value: 191_000 },
        } as unknown as Track;

        sanitizeTrackDuration(track);

        assert.deepEqual(track.duration, { label: '03:11', value: 191_000 });
    });

    it('restores Spotify metadata duration when Lavalink returns Long.MAX_VALUE', () => {
        const track = {
            isStream: false,
            duration: { label: '106751991167d 07:12:56', value: LONG_MAX_VALUE },
            metadata: {
                duration: { label: '03:11', value: 191_000 },
            },
        } as unknown as Track;

        sanitizeTrackDuration(track);

        assert.deepEqual(track.duration, { label: '03:11', value: 191_000 });
    });

    it('falls back to --:-- when Long.MAX_VALUE has no valid metadata duration', () => {
        const track = {
            isStream: false,
            duration: { label: '106751991167d 07:12:56', value: LONG_MAX_VALUE },
        } as unknown as Track;

        sanitizeTrackDuration(track);

        assert.deepEqual(track.duration, { label: '--:--', value: 0 });
    });

    it('leaves live streams unchanged', () => {
        const track = {
            isStream: true,
            duration: { label: 'LIVE', value: 0 },
        } as unknown as Track;

        sanitizeTrackDuration(track);

        assert.deepEqual(track.duration, { label: 'LIVE', value: 0 });
    });
});
