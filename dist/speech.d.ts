/** A null focus denotes a combined block. A focus is a microphone, never a person ID. */
export type Voice = {
    focus: string | null;
    pcm: Float32Array;
};
export type SpeechBlock = {
    time: number;
    speech: boolean;
    overlap: boolean;
    channels: Voice[];
};
export type SpeechOptions = {
    output?: 'mixed' | 'separated';
    separation?: 'mask' | 'hybrid';
    latencyMs?: number;
    suppression?: number;
    dominance?: number;
};
type Input = {
    id: string;
    block: Float32Array;
    gain: number;
    resets: number;
    rms: number;
};
/** Resolve defaults once, before allocating a worker or signal state. */
export declare function speechSettings(options: SpeechOptions): {
    output: "mixed" | "separated";
    separation: "hybrid" | "mask";
    latencyMs: number;
    suppression: number;
    dominance: number;
};
/** Own only the current source epochs, overlap decision and reconstruction history. */
export declare class SpeechProcessor {
    private options;
    private spectra;
    private mixed;
    private split;
    private hybrid?;
    private pair?;
    private hang;
    private envelope;
    private activity;
    private pitchHold;
    private priorBand;
    private talking;
    private last;
    constructor(options: Required<SpeechOptions>);
    /** Discard tails on a timeline discontinuity or input replacement. */
    clear(id?: string): void;
    /** Render one timestamped block. Keep individual microphone buffers private. */
    process(inputs: Input[], time: number): SpeechBlock;
}
export {};
