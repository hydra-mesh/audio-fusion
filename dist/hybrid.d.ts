type Complex = {
    x: Float64Array;
    y: Float64Array;
};
type Channel = {
    raw?: Complex;
    floor: Float64Array;
    power: Float64Array;
    level: number;
};
/** One active pair, no future samples or required silent calibration interval. */
export declare class Hybrid {
    private powerLimit;
    private left;
    private right;
    private local;
    private remote;
    private slot;
    constructor(bins: number, powerLimit: number);
    process(a: Channel, b: Channel, outA: Complex, outB: Complex): void;
}
export {};
