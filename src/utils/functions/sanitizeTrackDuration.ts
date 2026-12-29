import type { Track } from 'lavashark';

const MAX_VALID_DURATION_MS = 1_000_000_000_000;

type MutableTrackDuration = {
    duration: {
        label: string;
        value: number;
    };
};

export function sanitizeTrackDuration(track: Track | null | undefined): void {
    if (!track || !track.duration) {
        return;
    }

    if ('isStream' in track && track.isStream) {
        return;
    }

    const value = track.duration.value;
    if (Number.isFinite(value) && value >= 0 && value < MAX_VALID_DURATION_MS) {
        return;
    }

    const mutableTrack = track as unknown as MutableTrackDuration;
    const metaDuration = 'metadata' in track ? track.metadata?.duration : undefined;

    if (
        metaDuration &&
        Number.isFinite(metaDuration.value) &&
        metaDuration.value > 0 &&
        metaDuration.value < MAX_VALID_DURATION_MS
    ) {
        mutableTrack.duration = {
            label: metaDuration.label,
            value: metaDuration.value,
        };
        return;
    }

    mutableTrack.duration = {
        label: '--:--',
        value: 0,
    };
}
