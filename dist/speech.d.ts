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
    /** Fixed per-microphone sensitivity correction in dB, from -18 to +18. */
    inputGainDb?: Record<string, number>;
    suppression?: number;
    dominance?: number;
    /** Low-cut knee in Hz, 0 to 300. Default 93.75. Zero bypasses the low cut. */
    highpassHz?: number;
    /** Maximum pair release time in 20 ms steps, 0 to 1000. Default 340. */
    overlapHoldMs?: number;
    /** Maximum shared input gain for hybrid, 1 to 4. Default 4. */
    hybridMaxGain?: number;
    /** Hybrid output power relative to local cleaned power, 1 to 4. Default 2. */
    hybridPowerLimit?: number;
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
    highpassHz: number;
    overlapHoldMs: number;
    hybridMaxGain: number;
    hybridPowerLimit: number;
    inputGainDb: {
        [k: string]: number;
    };
};
/** Validate a standalone experiment configuration and fill all defaults.
 * Reject unknown keys so a misspelled override cannot silently run a baseline.
 */
export declare function resolveSpeechOptions(options?: SpeechOptions): Required<SpeechOptions>;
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
/** Gain in dB to apply to measured. Both clips must contain the same
 * steady calibration sound at the same acoustic level, mono at 16 kHz. */
export declare function estimateInputGainDb(reference: Float32Array, measured: Float32Array): number;
export {};
