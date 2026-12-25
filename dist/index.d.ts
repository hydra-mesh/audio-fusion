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
export declare function createAudioFusion({ mode, latencyMs }?: Options): {
    addSource(id: string, rate: number): void;
    removeSource(id: string): void;
    pushFrame(frame: Frame): void;
    pull(time: number): Float32Array<ArrayBuffer>;
    getStats(): Stats[];
    stop(): void;
};
export declare function createLiveFusion({ onAudioFrame, onStats, onError, ...options }: Options & {
    onAudioFrame: (pcm: Float32Array, time: number) => void;
    onStats?: (stats: Stats[]) => void;
    onError?: (error: string) => void;
}): {
    addSource(id: string, rate: number): void;
    removeSource(id: string): void;
    pushFrame(frame: Frame): boolean;
    stop(): void;
};
export declare function capture(callback: (frame: Omit<Frame, 'id'> & {
    sampleRate: number;
}) => void): Promise<() => void>;
