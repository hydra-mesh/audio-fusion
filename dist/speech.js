import { Hybrid } from './hybrid.js';
const hop = 320, size = 1024, bins = size / 2 + 1;
const vector = (n) => new Float64Array(n);
const window = vector(2 * hop).map((_, i) => Math.sin(Math.PI * (i + .5) / (2 * hop)));
const cos = vector(size).map((_, i) => Math.cos(2 * Math.PI * i / size));
const sin = vector(size).map((_, i) => Math.sin(2 * Math.PI * i / size));
const reverse = Int32Array.from({ length: size }, (_, i) => {
    let j = 0;
    for (let n = 1; n < size; n *= 2) {
        j = 2 * j + (i & 1);
        i >>= 1;
    }
    return j;
});
/** In-place radix-two transform. Synthesis applies the inverse scale. */
function fft(x, y, inverse = false) {
    // Forward samples arrive in bit-reversed order during windowing.
    if (inverse)
        for (let i = 0; i < size; i++) {
            const j = reverse[i];
            if (j > i) {
                const a = x[i], b = y[i];
                x[i] = x[j];
                y[i] = y[j];
                x[j] = a;
                y[j] = b;
            }
        }
    for (let step = 1; step < size; step *= 2) {
        const stride = size / (2 * step);
        for (let i = 0; i < size; i += 2 * step) {
            for (let j = i, k = 0; j < i + step; j++, k += stride) {
                const l = j + step;
                const c = cos[k], s = inverse ? sin[k] : -sin[k];
                const a = c * x[l] - s * y[l], b = c * y[l] + s * x[l];
                x[l] = x[j] - a;
                y[l] = y[j] - b;
                x[j] += a;
                y[j] += b;
            }
        }
    }
}
/** Per-device spectrum, background estimate and short reverberation tail. */
class Spectrum {
    id;
    resets;
    samples = vector(2 * hop);
    x = vector(size);
    y = vector(size);
    power = vector(bins);
    floor = vector(bins);
    tail = vector(bins);
    level = 1;
    age = 0;
    energy = 0;
    band = 0;
    candidate = false;
    pitchHold = 0;
    voiced = false;
    periodic = false;
    // Only separated output may need to synthesize the previous hop with a new mask.
    raw;
    previous;
    constructor(id, resets, separated) {
        this.id = id;
        this.resets = resets;
        if (separated) {
            this.raw = { x: vector(bins), y: vector(bins) };
            this.previous = { x: vector(bins), y: vector(bins), power: vector(bins) };
        }
    }
    /** Learn relative microphone sensitivity only from shared voiced arrivals. */
    calibrate() {
        const rms = Math.sqrt(this.energy / 240);
        this.level += .025 * (rms - this.level);
    }
    /** Use the previous and current packets to analyze one 40 ms window. */
    update(input, strength, boost, expanded, cutoffBin) {
        const { samples, x, y, power, floor, tail } = this;
        if (this.previous) {
            this.previous.x.set(x.subarray(0, bins));
            this.previous.y.set(y.subarray(0, bins));
            this.previous.power.set(power);
        }
        samples.copyWithin(0, hop);
        if (input.gain) {
            samples.set(input.block, hop);
            if (boost !== 1)
                for (let i = hop; i < 2 * hop; i++)
                    samples[i] *= boost;
        }
        else
            samples.fill(0, hop);
        y.fill(0);
        x.fill(0);
        for (let i = 0; i < window.length; i++)
            x[reverse[i]] = window[i] * samples[i];
        fft(x, y);
        let energy = 0, peak = 0, total = 0, residual = 0;
        for (let k = 0; k < bins; k++) {
            if (this.raw) {
                this.raw.x[k] = x[k];
                this.raw.y[k] = y[k];
            }
            const p = x[k] * x[k] + y[k] * y[k];
            total += p;
            if (k >= 7 && k <= 240) {
                energy += p;
                peak = Math.max(peak, p);
            }
            // Follow minima faster than rises. Limit learning on a loud start.
            if (!this.age)
                floor[k] = Math.min(p, .002);
            floor[k] += (p - floor[k]) * (p < floor[k] ? .25 : p < 4 * floor[k] ? .055 : .0015);
            const interference = 2.2 * floor[k] + .055 * tail[k];
            tail[k] = Math.max(p, tail[k] * .62);
            const clean = Math.max(0, 1 - interference / (p + 1e-12));
            const highpass = cutoffBin === 0 ? 1 : Math.min(1, (k / cutoffBin) ** 2);
            const gain = highpass * (1 - strength * (1 - clean));
            x[k] *= gain;
            y[k] *= gain;
            power[k] = p * gain * gain;
            if (k >= 7 && k <= 240)
                residual += p * clean;
        }
        // A soft knee limits quiet room noise without replacing speech by digital silence.
        const attenuation = 1 - strength * 28 / (28 + residual);
        for (let k = 0; k < bins; k++) {
            x[k] *= attenuation;
            y[k] *= attenuation;
            power[k] *= attenuation * attenuation;
        }
        this.age++;
        this.energy = residual;
        this.voiced = residual > 9 && residual > .39 * energy && energy > .38 * total && peak > .023 * energy;
        this.periodic = this.voiced && peak > .055 * energy && periodic(samples);
        if (expanded) {
            // Discount shared gain at moderate levels. Keep some of its benefit
            // when the gain approaches its maximum on very quiet microphones.
            this.band = energy / Math.min(boost, 6 / boost) ** 2;
            this.pitchHold = 0;
            this.candidate = false;
            if (residual <= .25)
                return;
            // A sharp impact can ring periodically for a few milliseconds.
            // Compare the squared peak to mean power over this analysis window.
            let sum = 0, max = 0;
            for (let j = 0; j < samples.length; j++) {
                const v = samples[j] * samples[j];
                sum += v;
                max = Math.max(max, v);
            }
            if (max * samples.length > 24 * sum)
                return;
            this.candidate = residual > .5 && residual > .15 * energy && energy > .5 * total && peak > .05 * energy;
            if (this.periodic)
                this.pitchHold = 4;
            else if (!this.voiced && residual > .45 * energy && energy > .55 * total &&
                peak > .08 * energy && periodic(samples))
                this.pitchHold = 6;
        }
    }
}
/** Reject isolated impacts by looking for repeated pitch periods from 80–400 Hz. */
function periodic(samples) {
    for (let d = 40; d <= 200; d++) {
        let aa = 0, bb = 0, ab = 0;
        for (let i = d; i < samples.length; i += 3) {
            const x = samples[i], y = samples[i - d];
            aa += x * x;
            bb += y * y;
            ab += x * y;
        }
        if (ab > .48 * Math.sqrt(aa * bb + 1e-16))
            return true;
    }
    return false;
}
/** Positive lag means the other microphone heard the same sound later. */
function match(a, b) {
    let lag = 0, correlation = 0;
    // The reference energy is identical at all 161 candidate delays.
    let aa = 0;
    for (let i = 80; i < 2 * hop - 80; i += 3)
        aa += a.samples[i] * a.samples[i];
    if (aa === 0)
        return { lag, correlation };
    for (let d = -80; d <= 80; d++) {
        let ab = 0, bb = 0;
        for (let i = 80; i < 2 * hop - 80; i += 3) {
            const x = a.samples[i], y = b.samples[i + d];
            ab += x * y;
            bb += y * y;
        }
        const score = ab / Math.sqrt(aa * bb + 1e-16);
        if (score > correlation) {
            correlation = score;
            lag = d;
        }
    }
    return { lag, correlation };
}
/** Require speech-band regions dominated by each source, even after allowing for level differences. */
function distinct(a, b, ratio) {
    let left = 0, right = 0;
    for (let k = 7; k <= 240; k++) {
        const x = a.power[k], y = b.power[k];
        if (x > ratio * y)
            left += x;
        if (y > ratio * x)
            right += y;
    }
    return Math.min(left / (a.energy + 1e-8), right / (b.energy + 1e-8));
}
/** Reject apparent dominance caused by a delayed, low-pass copy of a bright signal. */
function filteredCopy(a, b, lag, correlation) {
    if (correlation < .45)
        return false;
    let ax = 0, ay = 0, bx = 0, by = 0;
    for (let k = 7; k <= 240; k++) {
        ax += a.power[k];
        ay += k * a.power[k];
        bx += b.power[k];
        by += k * b.power[k];
    }
    // A shift in spectral centroid alone can also be two different voices.
    if (ay * bx <= 1.5 * by * ax)
        return false;
    let aa = 0, ab = 0, bb = 0;
    for (let i = 81; i < 2 * hop - 80; i++) {
        const x = a.samples[i] - .95 * a.samples[i - 1], y = b.samples[i + lag] - .95 * b.samples[i + lag - 1];
        aa += x * x;
        ab += x * y;
        bb += y * y;
    }
    return ab < (correlation - .2) * Math.sqrt(aa * bb + 1e-16);
}
/** Reconstruct real samples by sine-window overlap-add, retaining one hop. */
class Synthesis {
    x = vector(size);
    y = vector(size);
    tail = vector(hop);
    emit() {
        const { x, y, tail } = this;
        for (let k = 1; k < size / 2; k++) {
            x[size - k] = x[k];
            y[size - k] = -y[k];
        }
        y[0] = y[size / 2] = 0;
        fft(x, y, true);
        const pcm = new Float32Array(hop);
        for (let i = 0; i < hop; i++) {
            pcm[i] = Math.max(-1, Math.min(1, tail[i] + x[i] * window[i] / size));
            tail[i] = x[i + hop] * window[i + hop] / size;
        }
        return pcm;
    }
}
/** Combine coherent arrivals after phase correction. Favor the stronger signal in each bin. */
function combine(out, inputs) {
    for (let k = 0; k < bins; k++) {
        let x = 0, y = 0, sum = 0;
        for (const { source, lag } of inputs) {
            const phase = (k * lag) & (size - 1), c = cos[phase], s = sin[phase];
            const w = Math.sqrt(source.power[k]) + 1e-10;
            x += w * (c * source.x[k] - s * source.y[k]);
            y += w * (c * source.y[k] + s * source.x[k]);
            sum += w;
        }
        out.x[k] = sum ? x / sum : 0;
        out.y[k] = sum ? y / sum : 0;
    }
    return out.emit();
}
/** Soft spatial masks suppress bins dominated by the other seat. */
function isolate(out, a, b) {
    for (let k = 0; k < bins; k++) {
        const gain = a.power[k] / (a.power[k] + b.power[k] + 1e-12);
        out.x[k] = a.x[k] * gain;
        out.y[k] = a.y[k] * gain;
    }
    return out.emit();
}
/** Estimate the complex transfer from the other seat during bins it dominates.
 * Use unattenuated spectra so changing noise gains cannot train a false path.
 * Each direction owns three fixed arrays for the lifetime of this pair.
 */
class Focus extends Synthesis {
    partner;
    real = vector(bins);
    imag = vector(bins);
    reference = vector(bins);
    constructor(partner) {
        super();
        this.partner = partner;
    }
    separate(source) {
        const a = source.raw, b = this.partner.raw;
        if (!a || !b)
            throw new Error('Missing separation spectrum');
        for (let k = 0; k < bins; k++) {
            const ax = a.x[k], ay = a.y[k], bx = b.x[k], by = b.y[k];
            const p = ax * ax + ay * ay, q = bx * bx + by * by;
            const share = p / (p + q + 1e-10);
            const weight = Math.max(0, 1 - 2 * share) ** 2;
            // Exponentially weighted least squares, roughly 320 ms of memory.
            const re = this.real[k] = .94 * this.real[k] + weight * (ax * bx + ay * by);
            const im = this.imag[k] = .94 * this.imag[k] + weight * (ay * bx - ax * by);
            const power = this.reference[k] = .94 * this.reference[k] + weight * q;
            // Regularize quiet bins and limit subtraction to half the other amplitude.
            const divisor = Math.max(power + .002, 2 * Math.sqrt(re * re + im * im));
            const hr = re / divisor, hi = im / divisor;
            // Apply a softer mask using cleaned powers to avoid amplifying lost bins.
            const local = source.power[k];
            const mask = local / (local + this.partner.power[k] + 1e-12);
            const gain = Math.sqrt(local / (p + 1e-12)) * Math.sqrt(mask);
            this.x[k] = (ax - hr * bx + hi * by) * gain;
            this.y[k] = (ay - hr * by - hi * bx) * gain;
        }
        return this.emit();
    }
}
/** Resolve defaults once, before allocating a worker or signal state. */
export function speechSettings(options) {
    if (!options || typeof options !== 'object' || Array.isArray(options))
        throw new TypeError('Expected speech options');
    const { output = 'mixed', separation = 'mask', latencyMs = 160, suppression = .8, dominance = 3, highpassHz = 93.75, overlapHoldMs = 340, hybridMaxGain = 4, hybridPowerLimit = 2 } = options;
    if (output !== 'mixed' && output !== 'separated')
        throw new RangeError('output');
    if (separation !== 'mask' && !(separation === 'hybrid' && output === 'separated'))
        throw new RangeError('separation');
    if (!Number.isFinite(suppression) || suppression < 0 || suppression > 1)
        throw new RangeError('suppression');
    if (!Number.isFinite(dominance) || dominance < 1 || dominance > 16)
        throw new RangeError('dominance');
    if (!Number.isFinite(latencyMs) || latencyMs < 0 || latencyMs > 2000)
        throw new RangeError('latencyMs');
    if (!Number.isFinite(highpassHz) || highpassHz < 0 || highpassHz > 300)
        throw new RangeError('highpassHz');
    if (!Number.isInteger(overlapHoldMs) || overlapHoldMs < 0 || overlapHoldMs > 1000 || overlapHoldMs % 20)
        throw new RangeError('overlapHoldMs');
    if (!Number.isFinite(hybridMaxGain) || hybridMaxGain < 1 || hybridMaxGain > 4 ||
        (separation !== 'hybrid' && hybridMaxGain !== 4))
        throw new RangeError('hybridMaxGain');
    if (!Number.isFinite(hybridPowerLimit) || hybridPowerLimit < 1 || hybridPowerLimit > 4 ||
        (separation !== 'hybrid' && hybridPowerLimit !== 2))
        throw new RangeError('hybridPowerLimit');
    const { inputGainDb: gains = {} } = options;
    if (!gains || typeof gains !== 'object' || Array.isArray(gains) ||
        (Object.getPrototypeOf(gains) !== null && Object.getPrototypeOf(gains) !== Object.prototype))
        throw new TypeError('Expected inputGainDb keyed by source ID');
    const entries = Object.entries(gains);
    for (const [id, db] of entries) {
        if (!id || !Number.isFinite(db) || Math.abs(db) > 18)
            throw new RangeError('inputGainDb');
    }
    // Snapshot own keys, including valid microphone IDs such as "__proto__".
    const inputGainDb = Object.fromEntries(entries);
    return { output, separation, latencyMs, suppression, dominance, highpassHz, overlapHoldMs, hybridMaxGain, hybridPowerLimit, inputGainDb };
}
/** Validate a standalone experiment configuration and fill all defaults.
 * Reject unknown keys so a misspelled override cannot silently run a baseline.
 */
export function resolveSpeechOptions(options = {}) {
    const config = speechSettings(options);
    for (const key of Object.keys(options)) {
        if (!Object.hasOwn(config, key))
            throw new TypeError('Unknown speech option: ' + key);
    }
    return config;
}
/** Own only the current source epochs, overlap decision and reconstruction history. */
export class SpeechProcessor {
    options;
    spectra = new Map();
    mixed = new Synthesis();
    split = new Map();
    hybrid;
    pair;
    hang = 0;
    envelope = 0;
    activity = 0;
    pitchHold = 0;
    priorBand = 0;
    talking = 0;
    last = -Infinity;
    constructor(options) {
        this.options = options;
    }
    /** Discard tails on a timeline discontinuity or input replacement. */
    clear(id) {
        if (id === undefined)
            this.spectra.clear();
        else if (!this.spectra.delete(id))
            return;
        this.activity = this.pitchHold = this.priorBand = 0;
        if (!this.spectra.size) {
            this.talking = 0;
            this.envelope = 0;
        }
        if (!this.pair || id === undefined || this.pair.some(s => s.id === id)) {
            this.pair = undefined;
            this.hang = 0;
            this.hybrid = undefined;
            this.split.clear();
        }
        // Rebuild the pending half-window without samples from the removed epoch.
        this.mixed = new Synthesis();
        if (this.spectra.size)
            combine(this.mixed, [...this.spectra.values()].map(source => ({ source, lag: 0 })));
    }
    /** Render one timestamped block. Keep individual microphone buffers private. */
    process(inputs, time) {
        if (time - this.last >= 40)
            this.clear();
        for (const input of inputs) {
            const old = this.spectra.get(input.id);
            if (old && old.resets !== input.resets)
                this.clear(input.id);
        }
        this.last = time;
        // A common peak envelope raises quiet tables without flattening seat differences.
        let boost = 1;
        if (this.options.separation === 'hybrid') {
            this.envelope *= .99;
            for (const input of inputs)
                if (input.gain)
                    this.envelope = Math.max(this.envelope, input.rms);
            boost = Math.max(1, Math.min(this.options.hybridMaxGain, .12 / (this.envelope + 1e-6)));
        }
        const expanded = this.options.separation === 'hybrid' && inputs.length > 1;
        const sources = inputs.map(input => {
            let s = this.spectra.get(input.id);
            if (!s) {
                s = new Spectrum(input.id, input.resets, this.options.output === 'separated');
                this.spectra.set(input.id, s);
            }
            s.update(input, this.options.suppression, boost, expanded, this.options.highpassHz * size / 16000);
            return s;
        }).sort((a, b) => b.energy - a.energy);
        const main = sources[0];
        if (sources.some(s => s.periodic))
            this.talking = 9;
        else if (this.talking)
            this.talking--;
        let other, best = .29, correlated = false;
        let shared = false, support = 0;
        // Screen only new splits. Preserve evidence that sustains an active pair.
        const checkCopies = !this.pair && this.options.separation === 'hybrid' && sources.length >= 3;
        const aligned = sources.map(source => {
            if (source === main)
                return { source, lag: 0, correlation: 1, offset: 0 };
            const { lag, correlation } = match(main, source);
            if (checkCopies && source.voiced && correlation > .6)
                support++;
            if (this.options.separation === 'hybrid' && main.periodic && source.voiced && correlation > .88) {
                shared = true;
                source.calibrate();
            }
            return { source, lag: correlation > .62 ? lag : 0, correlation, offset: lag };
        });
        // If every microphone hears a strong, correlated copy of the main
        // arrival, a filter difference alone can mimic two distinct voices.
        const common = checkCopies && aligned.every(({ source, correlation }) => source.voiced && correlation > .7) &&
            sources[sources.length - 1].energy >= main.energy * .25;
        if (this.talking && main.voiced && !common) {
            for (const { source, correlation, offset } of aligned) {
                if (!source.voiced || correlation >= .83)
                    continue;
                const score = distinct(main, source, this.options.dominance);
                if (score <= best)
                    continue;
                // A third voiced input must independently corroborate the main arrival.
                const corroborated = support > (correlation > .6 ? 1 : 0);
                if (corroborated && filteredCopy(main, source, offset, correlation))
                    continue;
                best = score;
                other = source;
                correlated = correlation > .62;
            }
        }
        if (shared)
            main.calibrate();
        // A held pair cannot carry a solo voice on a different microphone.
        const outsidePair = main && main.energy > 0 && !this.pair?.includes(main);
        if (other) {
            const a = main, b = other;
            // A single correlated window may be a reflection. Confirm the
            // pair a second time before granting the full overlap hold.
            const provisional = expanded && correlated &&
                !(this.pair?.includes(a) && this.pair.includes(b));
            this.pair = a.id < b.id ? [a, b] : [b, a];
            const hold = this.options.overlapHoldMs / 20;
            this.hang = provisional ? Math.min(5, hold) : hold;
        }
        else if (this.hang && !outsidePair)
            this.hang--;
        else {
            this.hang = 0;
            this.pair = undefined;
        }
        const pcm = combine(this.mixed, aligned);
        // The emitted hop is shared by the previous and current analysis windows.
        // Extend pitch evidence to unvoiced syllables only while band energy persists.
        let speech = this.talking > 0;
        if (expanded) {
            let band = 0;
            this.activity = Math.max(0, this.activity - 1);
            this.pitchHold = Math.max(0, this.pitchHold - 1);
            for (const s of sources) {
                if (s.candidate)
                    this.activity = 8;
                this.pitchHold = Math.max(this.pitchHold, s.pitchHold);
                band = Math.max(band, s.band);
            }
            speech = this.pitchHold > 0 || (this.activity > 0 && this.priorBand + band > 6);
            this.priorBand = band;
        }
        const base = { time: time - 20, speech: speech || !!this.pair, overlap: !!this.pair };
        if (this.options.output === 'separated' && this.pair) {
            const [a, b] = this.pair;
            const focus = (x, y) => {
                let state = this.split.get(x.id);
                if (!state || state.partner !== y) {
                    this.hybrid = undefined;
                    state = new Focus(y);
                    // The first half of this block needs the preceding window's tail.
                    if (x.previous && y.previous)
                        isolate(state, x.previous, y.previous);
                    this.split.set(x.id, state);
                }
                return state;
            };
            const left = focus(a, b), right = focus(b, a);
            if (this.options.separation === 'hybrid') {
                this.hybrid ??= new Hybrid(bins, this.options.hybridPowerLimit);
                this.hybrid.process(a, b, left, right);
            }
            const channels = [
                { focus: a.id, pcm: this.hybrid ? left.emit() : left.separate(a) },
                { focus: b.id, pcm: this.hybrid ? right.emit() : right.separate(b) }
            ];
            for (const id of this.split.keys())
                if (id !== a.id && id !== b.id)
                    this.split.delete(id);
            return { ...base, channels };
        }
        this.hybrid = undefined;
        this.split.clear();
        return { ...base, channels: [{ focus: null, pcm }] };
    }
}
/** Gain in dB to apply to measured. Both clips must contain the same
 * steady calibration sound at the same acoustic level, mono at 16 kHz. */
export function estimateInputGainDb(reference, measured) {
    if (!ArrayBuffer.isView(reference) || !ArrayBuffer.isView(measured) ||
        !(reference instanceof Float32Array) || !(measured instanceof Float32Array))
        throw new TypeError('Expected Float32Array recordings');
    // A typed array may have its own misleading length property. Read the
    // intrinsic once so validation and estimation always inspect the same span.
    const lengthOf = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float32Array.prototype), 'length').get;
    const length = lengthOf.call(reference);
    if (length !== lengthOf.call(measured) || length < 16000)
        throw new RangeError('Expected matching recordings of at least one second');
    for (const clip of [reference, measured]) {
        for (let i = 0; i < length; i++)
            if (!Number.isFinite(clip[i]) || Math.abs(clip[i]) >= .999)
                throw new RangeError('Invalid or clipped calibration recording');
    }
    const frames = Math.floor(length / 320);
    const ratios = [], lags = [];
    // Bound the lag search cost for long recordings. Check up to 200
    // evenly spaced frames, allowing 5 ms delay in either direction.
    const count = Math.min(frames, 200);
    for (let f = 0; f < count; f++) {
        const start = 320 * Math.floor(f * (frames - 1) / (count - 1));
        let sum = 0;
        for (let i = start + 80; i < start + 240; i++)
            sum += reference[i];
        const mean = sum / 160;
        let best = .64, ratio = 0, delay = 0;
        for (let lag = -80; lag <= 80; lag++) {
            let total = 0;
            for (let i = start + 80; i < start + 240; i++)
                total += measured[i + lag];
            const offset = total / 160;
            let aa = 0, bb = 0, ab = 0;
            for (let i = start + 80; i < start + 240; i++) {
                const a = reference[i] - mean, b = measured[i + lag] - offset;
                aa += a * a;
                bb += b * b;
                ab += a * b;
            }
            if (Math.min(aa, bb) < 160 * 1e-8)
                continue;
            const score = ab * ab / (aa * bb);
            if (score > best) {
                best = score;
                ratio = aa / bb;
                delay = lag;
            }
        }
        if (ratio) {
            ratios.push(10 * Math.log10(ratio));
            lags.push(delay);
        }
    }
    if (ratios.length < count * .8)
        throw new RangeError('Insufficient shared calibration signal');
    ratios.sort((a, b) => a - b);
    const n = ratios.length, middle = Math.floor(n / 2);
    // Unrelated hum can match in each short window at wildly different lags.
    // Allow 2 ms of drift across the central 80% of matched windows.
    lags.sort((a, b) => a - b);
    if (lags[Math.floor(.9 * n)] - lags[Math.floor(.1 * n)] > 32)
        throw new RangeError('Unstable calibration delay');
    const gain = (ratios[middle] + ratios[n - 1 - middle]) / 2;
    if (ratios[Math.floor(.9 * n)] - ratios[Math.floor(.1 * n)] > 2)
        throw new RangeError('Inconsistent calibration levels');
    if (Math.abs(gain) > 18 + 1e-6)
        throw new RangeError('Calibration gain exceeds 18 dB');
    return Math.max(-18, Math.min(18, gain));
}
