import { SpeechProcessor, speechSettings } from './speech.js';
export { resolveSpeechOptions, estimateInputGainDb } from './speech.js';
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
// Leave enough precision for sample positions on a 16 kHz timeline.
const validTime = (ms) => Number.isFinite(ms) && Math.abs(ms) <= Number.MAX_SAFE_INTEGER / 16;
/** Apply the same defaults and validation before opening either kind of mixer. */
function settings(options) {
    if (!options || typeof options !== 'object' || Array.isArray(options))
        throw new TypeError('Expected mixer options');
    const { mode = 'equal', latencyMs = 160 } = options;
    if (!['equal', 'adaptive', 'naive'].includes(mode))
        throw new RangeError('mode');
    if (!Number.isFinite(latencyMs) || latencyMs < 0 || latencyMs > 2000)
        throw new RangeError('latencyMs');
    return { mode, latencyMs };
}
/** Take a bounded snapshot before conversion so an overdriven input cannot overflow. */
function normalize(pcm, copy = new Float32Array(pcm.length)) {
    for (let i = 0; i < copy.length; i++) {
        const sample = pcm[i];
        if (!Number.isFinite(sample))
            return;
        copy[i] = clamp(sample, -1, 1);
    }
    return copy;
}
// Box integration at a fixed ratio, then interpolate fractional clock offsets.
function boxConvert(input, rate, out) {
    out.fill(0);
    const ratio = rate / 16000;
    for (let i = 0; i < 320; i++) {
        const start = i * ratio, end = start + ratio;
        for (let k = Math.floor(start); k < end && k < input.length; k++)
            out[i] += input[k] * (Math.min(k + 1, end) - Math.max(k, start)) / ratio;
    }
}
// A Hann-windowed sinc low-pass for the speech path. One set of weights
// per distinct fractional position. 16 kHz packets bypass this filter.
function speechResampler(rate) {
    const length = rate / 50, span = 8;
    // The fractional position repeats after 320 / gcd(length, 320) samples.
    let a = length, b = 320;
    while (b) {
        const remainder = a % b;
        a = b;
        b = remainder;
    }
    const phases = 320 / a, ratio = rate / 16000;
    const radius = Math.ceil(span * ratio), width = 2 * radius;
    const weights = new Float64Array(phases * width);
    for (let phase = 0; phase < phases; phase++) {
        const fraction = (phase * length % 320) / 320;
        let sum = 0;
        for (let j = 0; j < width; j++) {
            const d = (j - radius + 1 - fraction) / ratio;
            const x = Math.PI * .91 * d;
            const window = .5 + .5 * Math.cos(Math.PI * d / span);
            const weight = Math.abs(d) >= span ? 0 : window * (x === 0 ? 1 : Math.sin(x) / x);
            weights[phase * width + j] = weight;
            sum += weight;
        }
        for (let j = 0; j < width; j++)
            weights[phase * width + j] /= sum;
    }
    // Keep the original edge samples after the 320 converted samples.
    // A missing neighbour uses reflection. When consecutive packets meet
    // (in either arrival order), replace both edges with the full FIR.
    function join(left, right) {
        for (let i = 320 - span; i < 320 + span; i++) {
            const index = i % 320, offset = (index % phases) * width;
            const start = Math.floor((i - 320) * length / 320) - radius + 1;
            let value = 0;
            for (let j = 0; j < width; j++) {
                const k = start + j;
                value += (k < 0 ? left[320 + 2 * width + k] : right[320 + k]) * weights[offset + j];
            }
            if (i < 320)
                left[index] = clamp(value, -1, 1);
            else
                right[index] = clamp(value, -1, 1);
        }
    }
    function convertPacket(input, out) {
        for (let i = 0; i < width; i++) {
            out[320 + i] = input[i];
            out[320 + width + i] = input[length - width + i];
        }
        for (let i = 0; i < 320; i++) {
            const start = Math.floor(i * length / 320) - radius + 1, offset = (i % phases) * width;
            let value = 0;
            if (start >= 0 && start + width <= length) {
                for (let j = 0; j < width; j++)
                    value += input[start + j] * weights[offset + j];
            }
            else {
                for (let j = 0; j < width; j++) {
                    const k = start + j;
                    value += input[k < 0 ? -k - 1 : k >= length ? 2 * length - 1 - k : k] * weights[offset + j];
                }
            }
            out[i] = clamp(value, -1, 1);
        }
    }
    return { convertPacket, join, packetSize: 320 + 2 * width };
}
class Source {
    id;
    rate;
    speech;
    trim;
    queue = new Map();
    // Only recycle a private packet after it leaves the interpolation window.
    spare;
    scratch;
    release(seq) {
        this.spare ??= this.queue.get(seq);
        this.queue.delete(seq);
    }
    anchor = NaN;
    first = 0;
    latest = -1;
    latestTime = -Infinity;
    cursor = -Infinity;
    resets = 0;
    dropped = 0;
    missing = 0;
    driftPpm = 0;
    gain = 0;
    rms = 0;
    level = 0;
    noise = 0.001;
    weight = 1;
    block = new Float32Array(320);
    resample;
    constructor(id, rate, speech, trim) {
        this.id = id;
        this.rate = rate;
        this.speech = speech;
        this.trim = trim;
    }
    /** Validate a packet before changing the clock or replacing queued audio. */
    push({ seq, time, pcm }, naive) {
        if (!Number.isSafeInteger(seq) || seq < 0 || !validTime(time) ||
            !ArrayBuffer.isView(pcm) || !(pcm instanceof Float32Array) || pcm.length !== this.rate / 50)
            throw new RangeError('Expected timestamped mono 20 ms PCM');
        if (this.speech && this.rate !== 16000)
            this.resample ??= speechResampler(this.rate);
        const packet = this.spare ??= new Float32Array(this.resample?.packetSize ?? 320);
        const input = this.rate === 16000 ? packet : (this.scratch ??= new Float32Array(this.rate / 50));
        const samples = normalize(pcm, input);
        if (!samples || (!naive && seq > this.latest && time < this.latestTime - 100)) {
            this.dropped++;
            return;
        }
        // A suspended producer can resume far behind the running playout cursor.
        // Re-anchor before late rejection, only on newer capture timestamps.
        if (this.latest >= 0 && seq > this.latest && !naive &&
            Math.abs(time - this.anchor - (seq - this.first) * 20 - (seq - this.first) * 20 * this.driftPpm / 1e6) > 100) {
            this.queue.clear();
            this.cursor = -Infinity;
            this.latest = -1;
            this.driftPpm = 0;
            this.resets++;
        }
        if (this.queue.has(seq) || seq < this.cursor) {
            this.dropped++;
            return;
        }
        if (this.latest < 0) {
            this.first = seq;
            this.anchor = time;
        }
        const elapsed = (seq - this.first) * 20;
        if (seq > this.latest && elapsed >= 2000 && !naive) {
            const ppm = 1e6 * (time - this.anchor - (seq - this.first) * 20) / elapsed;
            this.driftPpm += 0.05 * (clamp(ppm, -1000, 1000) - this.driftPpm);
        }
        if (seq > this.latest) {
            this.latest = seq;
            this.latestTime = time;
        }
        if (this.queue.size >= 128) {
            const oldest = Math.min(...this.queue.keys());
            this.dropped++;
            if (seq < oldest)
                return;
            this.release(oldest);
        }
        // Correct known microphone sensitivity after capture clipping, before
        // filtering and level estimation. Never normalize by a speaker's loudness.
        if (this.trim !== 1) {
            for (let i = 0; i < samples.length; i++)
                samples[i] = clamp(samples[i] * this.trim, -1, 1);
        }
        if (this.resample) {
            this.resample.convertPacket(samples, packet);
            const previous = this.queue.get(seq - 1), next = this.queue.get(seq + 1);
            if (previous)
                this.resample.join(previous, packet);
            if (next)
                this.resample.join(packet, next);
        }
        else if (this.rate !== 16000)
            boxConvert(samples, this.rate, packet);
        this.queue.set(seq, packet);
        this.spare = undefined;
    }
    /** Convert mixer milliseconds to a fractional sample in this source's clock. */
    position(t) {
        return (t - this.anchor) * 16 / (1 + this.driftPpm / 1e6);
    }
    /** Read one playout block, advancing the aligned cursor even during silence. */
    read(t, naive) {
        if (!this.queue.size) {
            if (!naive && this.latest >= 0)
                this.cursor = this.first + Math.floor(this.position(t) / 320);
            this.gain = this.rms = 0;
            this.missing++;
            return false;
        }
        const target = naive ? 0 : this.position(t);
        const relative = Math.floor(target / 320);
        const base = naive ? this.queue.keys().next().value : this.first + relative;
        if (!naive) {
            this.cursor = base;
            for (const k of this.queue.keys())
                if (k < base)
                    this.release(k);
        }
        const a = this.queue.get(base), b = this.queue.get(base + 1);
        let energy = 0, count = 0;
        const offset = target - relative * 320;
        for (let i = 0; i < 320; i++) {
            const p = offset + i, j = Math.floor(p), f = p - j;
            const x = j < 320 ? a?.[j] : b?.[j - 320];
            const y = j < 319 ? a?.[j + 1] : b?.[j - 319];
            if (x !== undefined)
                count++;
            const v = x === undefined ? 0 : x + f * ((y ?? x) - x);
            this.block[i] = v;
            energy += v * v;
        }
        if (naive)
            this.release(base);
        if (count < 320)
            this.missing++;
        this.rms = Math.sqrt(energy / 320);
        if (!count) {
            this.gain = 0;
            return false;
        }
        this.level += (this.rms - this.level) * (this.rms > this.level ? .35 : .04);
        this.noise += (this.rms - this.noise) * (this.rms < this.noise ? .2 : .002);
        // Slow level compensation, soft background attenuation, no hard gate.
        const confidence = clamp((this.level - this.noise) / (this.noise * 3 + .002), 0, 1);
        const desired = clamp(Math.sqrt(.06 / (this.level + .001)), .65, 2.4) * (.22 + .78 * confidence);
        this.weight += .15 * (desired - this.weight);
        return true;
    }
}
/** Reject invalid or duplicate registrations before changing either engine. */
function validateSource(id, rate, exists) {
    if (typeof id !== 'string' || !id || exists || !Number.isInteger(rate) || rate < 16000 || rate > 96000 || rate % 50)
        throw new RangeError('Source ID or rate');
}
/** Create an independent mixer with caller-paced 20 ms playout. */
export function createAudioFusion(options = {}) {
    return engine(settings(options), (_sources, live) => {
        const out = new Float32Array(320);
        for (const s of live)
            for (let i = 0; i < 320; i++)
                out[i] += s.gain * s.block[i];
        for (let i = 0; i < 320; i++)
            out[i] = clamp(out[i], -1, 1);
        return out;
    });
}
/** Process speech with a 20 ms analysis delay and optional two-channel overlap output. */
export function createSpeechFusion(options = {}) {
    const config = speechSettings(options);
    const processor = new SpeechProcessor(config);
    return engine(settings({ latencyMs: config.latencyMs }), (sources, _live, time) => processor.process(sources, time), (id) => processor.clear(id), config.inputGainDb);
}
/** Share clock recovery and buffering without exposing aligned recordings. */
function engine({ mode, latencyMs }, render, reset, gains) {
    const sources = new Map();
    let stopped = false, last = -Infinity, requested = -Infinity;
    function active() { if (stopped)
        throw new Error('Stopped'); }
    return {
        /** Open a source with a unique ID and sample rate in Hz. */
        addSource(id, rate) {
            active();
            validateSource(id, rate, sources.has(id));
            const db = gains && Object.hasOwn(gains, id) ? gains[id] : 0;
            sources.set(id, new Source(id, rate, !!reset, 10 ** (db / 20)));
        },
        /** Forget the source and its queued audio. */
        removeSource(id) { if (sources.delete(id))
            reset?.(id); },
        /** Submit a mono packet with a capture timestamp in milliseconds. */
        pushFrame(frame) {
            active();
            if (typeof frame?.id !== 'string' || !frame.id)
                throw new TypeError('Expected frame with source ID');
            const s = sources.get(frame.id);
            if (!s)
                throw new Error('Unknown source');
            s.push(frame, mode === 'naive');
        },
        /** Return 320 mono samples at 16 kHz for mixer time minus latency. */
        pull(time) {
            active();
            if (!validTime(time) || time <= requested || time <= last)
                throw new RangeError('Expected increasing time');
            requested = time;
            // Avoid moving a speech window for small changes in the caller's timer.
            if (reset && Math.abs(time - last - 20) < 10)
                time = last + 20;
            last = time;
            const all = [...sources.values()];
            const live = all.filter(s => s.read(time - latencyMs, mode === 'naive'));
            const weight = (s) => mode === 'adaptive' ? s.weight : 1;
            const sum = live.reduce((n, s) => n + weight(s), 0);
            for (const s of live)
                s.gain = weight(s) / sum;
            return render(all, live, time - latencyMs);
        },
        /** Snapshot source levels, clocks and queue counters. */
        getStats() {
            return [...sources.values()].map(({ id, queue, gain, rms, dropped, missing, driftPpm, resets }) => ({ id, buffered: queue.size, gain, rms, dropped, missing, driftPpm, resets }));
        },
        /** Release all sources and end this mixer. */
        stop() { stopped = true; sources.clear(); reset?.(); }
    };
}
/** Start a worker that delivers 20 ms blocks until stopped. */
export function createLiveFusion({ onAudioFrame, onStats, onError, ...options }) {
    return startWorker(settings(options), onAudioFrame, onStats, onError);
}
/** Deliver processed speech blocks from the same bounded module worker. */
export function createLiveSpeechFusion({ onBlock, onStats, onError, ...options }) {
    const config = speechSettings(options);
    validateCallbacks(onBlock, onStats, onError);
    const rates = new Map();
    // Mirror the playout buffer and at most 400 ms of watchdog delay.
    const history = new Map();
    const capacity = Math.ceil(config.latencyMs / 20) + 22;
    let usingWorker = true;
    let endpoint;
    let stopped = false, last = -Infinity;
    function stop() {
        if (stopped)
            return;
        stopped = true;
        history.clear();
        rates.clear();
        endpoint?.stop();
    }
    function deliver(block) {
        if (stopped)
            return;
        if (block.time <= last) {
            endpoint.stop();
            recover('Non-increasing speech timestamp');
            return;
        }
        last = block.time;
        try {
            onBlock(block);
        }
        catch (e) {
            stop();
            throw e;
        }
    }
    /** Rebuild the pending analysis window from privately copied input. */
    function recover(reason) {
        if (stopped)
            return;
        usingWorker = false;
        const local = createSpeechFusion(config);
        for (const [id, rate] of rates)
            local.addSource(id, rate);
        for (const frames of history.values())
            for (const frame of frames)
                local.pushFrame(frame);
        history.clear();
        const warm = last + config.latencyMs + 20;
        const start = performance.now();
        const resume = start - warm <= 400 && warm <= start;
        let tick = resume ? warm + 20 : Math.max(start, warm + 20), count = 0;
        if (resume)
            local.pull(warm);
        let catchingUp = resume;
        const timer = setInterval(() => {
            try {
                const now = performance.now();
                if (!validTime(now))
                    throw new Error('Invalid browser clock');
                if (now - tick > (catchingUp ? 400 : 200))
                    tick = now;
                catchingUp = false;
                while (!stopped && tick <= now) {
                    deliver(local.pull(tick));
                    tick += 20;
                    if (!stopped && ++count % 25 === 0)
                        onStats?.(local.getStats());
                }
            }
            catch (e) {
                stop();
                notify(onError, String(e));
            }
        }, 10);
        endpoint = {
            addSource: local.addSource,
            removeSource: local.removeSource,
            pushFrame(frame) {
                try {
                    local.pushFrame(frame);
                    return true;
                }
                catch (e) {
                    notify(onError, String(e));
                    return false;
                }
            },
            stop() { clearInterval(timer); local.stop(); }
        };
        queueMicrotask(() => { if (!stopped)
            notify(onError, 'Continuing speech processing on main thread: ' + reason); });
    }
    /** An exception in a caller's stats handler also closes the public handle. */
    function deliverStats(stats) {
        try {
            onStats?.(stats);
        }
        catch (e) {
            stop();
            throw e;
        }
    }
    try {
        endpoint = startWorker(config, deliver, deliverStats, onError, recover);
    }
    catch (e) {
        recover(String(e));
    }
    return {
        /** Register a source for normal playback and possible worker recovery. */
        addSource(id, rate) {
            if (stopped)
                throw new Error('Stopped');
            validateSource(id, rate, rates.has(id));
            endpoint.addSource(id, rate);
            rates.set(id, rate);
        },
        /** Forget the source in both the driver and the active engine. */
        removeSource(id) {
            history.delete(id);
            if (rates.delete(id))
                endpoint.removeSource(id);
        },
        /** Submit audio to the active engine, or return false on backpressure or stop. */
        pushFrame(frame) {
            if (stopped)
                return false;
            if (!usingWorker || !frame)
                return endpoint.pushFrame(frame);
            const { id, time, seq, pcm } = frame;
            const rate = rates.get(id);
            if (!rate || !validTime(time) || !Number.isSafeInteger(seq) || seq < 0 ||
                !ArrayBuffer.isView(pcm) || !(pcm instanceof Float32Array) || pcm.length !== rate / 50)
                return endpoint.pushFrame(frame);
            const snapshot = { id, time, seq, pcm: new Float32Array(pcm) };
            if (!endpoint.pushFrame(snapshot))
                return false;
            const frames = history.get(id) ?? [];
            if (frames.length === capacity)
                frames.shift();
            frames.push(snapshot);
            history.set(id, frames);
            return true;
        },
        /** Terminate the active driver and erase registrations. */
        stop
    };
}
/** Protect audio cleanup from errors thrown by a reporting callback. */
function notify(onError, message) {
    try {
        (onError ?? console.error)(message);
    }
    catch (cause) {
        console.error('Worker error handler failed', cause);
    }
}
/** Reject missing handlers before allocating a driver. */
function validateCallbacks(consume, onStats, onError) {
    if (typeof consume !== 'function' || (onStats !== undefined && typeof onStats !== 'function') ||
        (onError !== undefined && typeof onError !== 'function'))
        throw new TypeError('Expected mixer callbacks');
}
/** Require one normalized, finite hop from either worker path. */
function isPcm(pcm) {
    return pcm instanceof Float32Array && pcm.length === 320 && pcm.every(x => Math.abs(x) <= 1);
}
/** Reject malformed snapshots before exposing any row to UI code. */
function isStats(stats) {
    const ids = new Set();
    for (const s of stats) {
        if (!s || typeof s.id !== 'string' || !s.id || ids.has(s.id))
            return false;
        ids.add(s.id);
        if (![s.gain, s.rms].every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
            !Number.isFinite(s.driftPpm) || Math.abs(s.driftPpm) > 1000 ||
            ![s.buffered, s.missing, s.dropped, s.resets].every(x => Number.isSafeInteger(x) && x >= 0) ||
            s.buffered > 128)
            return false;
    }
    return true;
}
/** Check the worker envelope before delivering any buffers to callers. */
function isBlock(block, output) {
    if (!block || !validTime(block.time) || typeof block.speech !== 'boolean' ||
        typeof block.overlap !== 'boolean' || !Array.isArray(block.channels))
        return false;
    const split = output === 'separated' && block.overlap;
    if (block.channels.length !== (split ? 2 : 1))
        return false;
    // Iteration visits holes in sparse arrays, unlike Array.every.
    for (const channel of block.channels) {
        if (!isPcm(channel?.pcm))
            return false;
        if (split ? typeof channel.focus !== 'string' || !channel.focus : channel.focus !== null)
            return false;
    }
    const [a, b] = block.channels;
    return !split || (block.speech && a.focus < b.focus);
}
function startWorker(config, consume, onStats, onError, recover) {
    validateCallbacks(consume, onStats, onError);
    if (typeof Worker !== 'function')
        throw new DOMException('Module workers unavailable', 'NotSupportedError');
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    let pending = 0, stopped = false;
    let watchdog;
    let lastOutput = performance.now(), lastPoll = lastOutput;
    let timeoutMs = 2000, grace = false;
    /** Detach all handlers before terminating, including on failed startup. */
    function stop() {
        if (stopped)
            return;
        stopped = true;
        if (watchdog !== undefined)
            clearInterval(watchdog);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
    }
    /** Device-side failure permits failover. Consumer exceptions end delivery. */
    function fail(message) {
        if (stopped)
            return;
        stop();
        if (recover)
            recover(message);
        else
            notify(onError, message);
    }
    /** A closed message port is a transport failure, not a consumer exception. */
    function acknowledge() {
        try {
            worker.postMessage({ ack: true });
            return true;
        }
        catch (e) {
            fail('Could not acknowledge audio: ' + String(e));
            return false;
        }
    }
    worker.onerror = e => {
        e.preventDefault();
        fail(e.message || 'Audio worker failed to load or run');
    };
    worker.onmessageerror = () => fail('Audio worker message could not be decoded');
    worker.onmessage = ({ data }) => {
        if (stopped)
            return;
        if (data?.ack === true && pending > 0) {
            pending--;
            return;
        }
        if (typeof data?.error === 'string') {
            notify(onError, data.error);
            return;
        }
        try {
            if (Array.isArray(data?.stats) && isStats(data.stats))
                onStats?.(data.stats);
            else if ('output' in config && isBlock(data?.block, config.output)) {
                // A future timestamp would also postpone the fallback clock indefinitely.
                const now = performance.now();
                if (data.block.time > now + 100)
                    return fail('Future speech timestamp');
                if (!acknowledge())
                    return;
                lastOutput = now;
                timeoutMs = 220;
                grace = false;
                const receive = consume;
                receive(data.block);
            }
            else if ('mode' in config && isPcm(data?.pcm) && validTime(data.time)) {
                if (!acknowledge())
                    return;
                const receive = consume;
                receive(data.pcm, data.time);
            }
            else
                fail('Invalid audio worker message');
        }
        catch (e) {
            stop();
            notify(onError, String(e));
        }
    };
    try {
        worker.postMessage({ options: config, origin: performance.timeOrigin });
        // Even with no microphones the worker owes one silent block every 20 ms.
        if (recover)
            watchdog = setInterval(() => {
                const now = performance.now();
                const delayed = now - lastPoll > 125;
                lastPoll = now;
                if (now - lastOutput <= timeoutMs)
                    return;
                // Allow queued messages one turn after a blocked UI resumes. A throttled
                // interval must not keep granting grace without any new worker output.
                if (delayed && !grace) {
                    grace = true;
                    return;
                }
                fail('Audio worker stopped delivering blocks');
            }, 50);
    }
    catch (e) {
        stop();
        throw e;
    }
    return {
        /** Open a source with a unique ID and sample rate in Hz. */
        addSource(id, rate) { worker.postMessage({ add: id, rate }); },
        /** Forget the source and its queued audio. */
        removeSource(id) { worker.postMessage({ remove: id }); },
        /** Submit a mono packet with a capture timestamp in milliseconds. */
        pushFrame(frame) {
            if (stopped || pending >= 128)
                return false;
            worker.postMessage({ frame });
            pending++;
            return true;
        },
        /** Terminate the worker and detach its callbacks. */
        stop
    };
}
/** Start mono capture. Abort during setup or call the returned function to release the device. */
export async function capture(callback, signal, onError = console.error) {
    if (typeof callback !== 'function' || typeof onError !== 'function')
        throw new TypeError('Expected capture callbacks');
    if (signal !== undefined && (typeof signal?.addEventListener !== 'function' ||
        typeof signal.removeEventListener !== 'function'))
        throw new TypeError('Expected AbortSignal');
    signal?.throwIfAborted();
    if (typeof AudioContext !== 'function' || typeof AudioWorkletNode !== 'function' ||
        typeof globalThis.navigator?.mediaDevices?.getUserMedia !== 'function')
        throw new DOMException('Microphone capture requires Web Audio and media devices in a secure context', 'NotSupportedError');
    const ctx = new AudioContext();
    let stream, node;
    let timer;
    let stopped = false;
    let cancel;
    const cancelled = new Promise((_, reject) => {
        cancel = () => { stop(); reject(signal?.reason); };
    });
    /** Keep cleanup running even if the application's error handler fails. */
    function report(e) {
        try {
            onError(e instanceof Error ? e : new Error(String(e)));
        }
        catch (cause) {
            console.error('Capture error handler failed', cause);
        }
    }
    /** A failed release must not prevent the remaining resources from closing. */
    function release(action) {
        try {
            action();
        }
        catch (e) {
            report(e);
        }
    }
    /** Release every track, including a stream granted after cancellation. */
    function endTracks(device) {
        for (const track of device.getTracks()) {
            release(() => track.removeEventListener('ended', unplugged));
            release(() => track.stop());
        }
    }
    function stop() {
        if (stopped)
            return;
        stopped = true;
        release(() => signal?.removeEventListener('abort', cancel));
        if (node) {
            const current = node;
            release(() => { current.onprocessorerror = null; });
            release(() => { current.port.onmessage = current.port.onmessageerror = null; });
            release(() => current.disconnect());
            release(() => current.port.close());
        }
        if (stream)
            release(() => endTracks(stream));
        release(() => { if (ctx.state !== 'closed')
            void ctx.close().catch(report); });
    }
    function fail(error) {
        if (stopped)
            return;
        stop();
        report(error);
    }
    function unplugged() { fail(new Error('Microphone track ended')); }
    /** Open the worklet and device while checking for cancellation between stages. */
    async function start() {
        await Promise.race([ctx.resume(), new Promise((_, reject) => {
                timer = window.setTimeout(() => reject(new Error('Audio clock stalled. Check output device and retry.')), 5000);
            })]);
        clearTimeout(timer);
        signal?.throwIfAborted();
        if (!Number.isInteger(ctx.sampleRate) || ctx.sampleRate % 50 || ctx.sampleRate < 16000 || ctx.sampleRate > 96000)
            throw new Error('Unsupported device rate');
        if (!ctx.audioWorklet?.addModule)
            throw new DOMException('Audio worklet unavailable', 'NotSupportedError');
        await ctx.audioWorklet.addModule(new URL('./meter.js', import.meta.url));
        signal?.throwIfAborted();
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
        // getUserMedia cannot be cancelled. A late permission grant still owns tracks.
        if (stopped) {
            endTracks(stream);
            throw signal?.reason;
        }
        const tracks = stream.getAudioTracks();
        if (!tracks.length || tracks.some(track => track.readyState !== 'live'))
            throw new DOMException('No live microphone track', 'NotReadableError');
        for (const track of tracks)
            track.addEventListener('ended', unplugged);
        node = new AudioWorkletNode(ctx, 'fusion-input', { channelCount: 1, channelCountMode: 'explicit' });
        ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
        let origin, lastSeq = -1, lastTime = -Infinity;
        let aheadSince;
        node.onprocessorerror = () => fail(new Error('Audio worklet processor failed'));
        node.port.onmessageerror = () => fail(new Error('Audio worklet message could not be decoded'));
        node.port.onmessage = ({ data }) => {
            if (stopped)
                return;
            const { seq, pcm } = data ?? {};
            if (!Number.isSafeInteger(seq) || seq < 0 || !(pcm instanceof Float32Array) || pcm.length !== ctx.sampleRate / 50) {
                report(new RangeError('Invalid worklet packet'));
                return;
            }
            const copy = normalize(pcm);
            try {
                node.port.postMessage(pcm, [pcm.buffer]);
            }
            catch (e) {
                fail(e);
                return;
            }
            if (!copy) {
                report(new RangeError('Nonfinite microphone samples'));
                return;
            }
            // Arrival can lag by multiple hops when the UI is blocked. Worklet
            // frames and AudioContext.currentTime share the device render clock.
            const endFrame = data.endFrame;
            let clock, now;
            try {
                clock = ctx.currentTime;
                now = performance.now();
            }
            catch (e) {
                fail(e);
                return;
            }
            const end = typeof endFrame === 'number' ? endFrame / ctx.sampleRate : NaN;
            if (seq <= lastSeq || !validTime(now) || !validTime((seq + 1) * 20) ||
                (endFrame !== undefined && (!Number.isSafeInteger(endFrame) ||
                    endFrame < (seq + 1) * copy.length || !Number.isFinite(clock) || end > clock + .125))) {
                report(new RangeError('Invalid worklet clock or sequence'));
                return;
            }
            // An older cached processor may still send packets without endFrame.
            const age = endFrame === undefined ? 0 : Math.max(0, clock - end) * 1000;
            const observed = now - age - (seq + 1) * 20;
            const error = observed - (origin ?? observed);
            // Some render threads catch up in bursts after a UI stall. Wait for
            // persistent evidence before moving a continuous sample clock forward.
            if (error > 120 && seq === lastSeq + 1)
                aheadSince ??= now;
            else
                aheadSince = undefined;
            const confirming = aheadSince !== undefined && now - aheadSince < 100;
            const correction = confirming ? 0 : Math.abs(error) > 120 ? error : clamp(error * .02, -.05, .05);
            // Some engines update the device clock in bursts. A completed block
            // cannot start in the future, even while the clock estimate converges.
            const next = Math.min((origin ?? observed) + correction, now - seq * 20);
            const time = next + seq * 20;
            if (!validTime(time) || time <= lastTime) {
                report(new RangeError('Non-increasing capture clock'));
                return;
            }
            origin = next;
            lastTime = time;
            lastSeq = seq;
            try {
                callback({ seq, pcm: copy, time, sampleRate: ctx.sampleRate });
            }
            catch (e) {
                fail(e);
            }
        };
        return stop;
    }
    try {
        signal?.addEventListener('abort', cancel);
        return await Promise.race([start(), cancelled]);
    }
    catch (e) {
        stop();
        throw e;
    }
    finally {
        clearTimeout(timer);
    }
}
