import { type SpeechOptions, type SpeechBlock } from './speech.js';
export { resolveSpeechOptions, estimateInputGainDb } from './speech.js';
export type { SpeechOptions, SpeechBlock, Voice } from './speech.js';
export type Options = {
    mode?: 'adaptive' | 'equal' | 'naive';
    latencyMs?: number;
};
export type Frame = {
    id: string;
    seq: number;
    time: number;
    pcm: Float32Array;
};
export type Stats = {
    id: string;
    gain: number;
    rms: number;
    buffered: number;
    dropped: number;
    missing: number;
    driftPpm: number;
    resets: number;
};
/** Create an independent mixer with caller-paced 20 ms playout. */
export declare function createAudioFusion(options?: Options): {
    /** Open a source with a unique ID and sample rate in Hz. */
    addSource(id: string, rate: number): void;
    /** Forget the source and its queued audio. */
    removeSource(id: string): void;
    /** Submit a mono packet with a capture timestamp in milliseconds. */
    pushFrame(frame: Frame): void;
    /** Return 320 mono samples at 16 kHz for mixer time minus latency. */
    pull(time: number): Float32Array<ArrayBuffer>;
    /** Snapshot source levels, clocks and queue counters. */
    getStats(): Stats[];
    /** Release all sources and end this mixer. */
    stop(): void;
};
/** Process speech with a 20 ms analysis delay and optional two-channel overlap output. */
export declare function createSpeechFusion(options?: SpeechOptions): {
    /** Open a source with a unique ID and sample rate in Hz. */
    addSource(id: string, rate: number): void;
    /** Forget the source and its queued audio. */
    removeSource(id: string): void;
    /** Submit a mono packet with a capture timestamp in milliseconds. */
    pushFrame(frame: Frame): void;
    /** Return 320 mono samples at 16 kHz for mixer time minus latency. */
    pull(time: number): SpeechBlock;
    /** Snapshot source levels, clocks and queue counters. */
    getStats(): Stats[];
    /** Release all sources and end this mixer. */
    stop(): void;
};
/** Start a worker that delivers 20 ms blocks until stopped. */
export declare function createLiveFusion({ onAudioFrame, onStats, onError, ...options }: Options & {
    onAudioFrame: (pcm: Float32Array, time: number) => void;
    onStats?: (stats: Stats[]) => void;
    onError?: (error: string) => void;
}): {
    /** Open a source with a unique ID and sample rate in Hz. */
    addSource(id: string, rate: number): void;
    /** Forget the source and its queued audio. */
    removeSource(id: string): void;
    /** Submit a mono packet with a capture timestamp in milliseconds. */
    pushFrame(frame: Frame): boolean;
    /** Terminate the worker and detach its callbacks. */
    stop: () => void;
};
/** Deliver processed speech blocks from the same bounded module worker. */
export declare function createLiveSpeechFusion({ onBlock, onStats, onError, ...options }: SpeechOptions & {
    onBlock: (block: SpeechBlock) => void;
    onStats?: (stats: Stats[]) => void;
    onError?: (error: string) => void;
}): {
    /** Register a source for normal playback and possible worker recovery. */
    addSource(id: string, rate: number): void;
    /** Forget the source in both the driver and the active engine. */
    removeSource(id: string): void;
    /** Submit audio to the active engine, or return false on backpressure or stop. */
    pushFrame(frame: Frame): boolean;
    /** Terminate the active driver and erase registrations. */
    stop: () => void;
};
/** Start mono capture. Abort during setup or call the returned function to release the device. */
export declare function capture(callback: (frame: Omit<Frame, 'id'> & {
    sampleRate: number;
}) => void, signal?: AbortSignal, onError?: (error: Error) => void): Promise<() => void>;
