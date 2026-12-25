const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
// Box integration at a fixed ratio, then interpolate fractional clock offsets.
function convert(input, rate) {
    if (rate === 16000)
        return input.slice();
    const out = new Float32Array(320);
    const ratio = rate / 16000;
    for (let i = 0; i < 320; i++) {
        const start = i * ratio, end = start + ratio;
        for (let k = Math.floor(start); k < end && k < input.length; k++)
            out[i] += input[k] * (Math.min(k + 1, end) - Math.max(k, start)) / ratio;
    }
    return out;
}
class Source {
    id;
    rate;
    queue = new Map();
    anchor = NaN;
    first = 0;
    latest = -1;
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
    constructor(id, rate) {
        this.id = id;
        this.rate = rate;
    }
    push({ seq, time, pcm }, naive) {
        if (!Number.isSafeInteger(seq) || seq < 0 || !Number.isFinite(time) || !(pcm instanceof Float32Array) || pcm.length !== this.rate / 50)
            throw new RangeError('Expected timestamped mono 20 ms PCM');
        // A suspended producer can resume far behind the running playout cursor.
        // Re-anchor before late rejection, only on newer capture timestamps.
        if (this.latest >= 0 && seq > this.latest && !naive &&
            Math.abs(time - this.anchor - seq * 20 - (seq - this.first) * 20 * this.driftPpm / 1e6) > 100) {
            this.queue.clear();
            this.cursor = -Infinity;
            this.latest = -1;
            this.driftPpm = 0;
            this.resets++;
        }
        if (this.queue.has(seq) || seq < this.cursor || !pcm.every(Number.isFinite)) {
            this.dropped++;
            return;
        }
        if (this.latest < 0) {
            this.first = seq;
            this.anchor = time - seq * 20;
        }
        const elapsed = (seq - this.first) * 20;
        if (seq > this.latest && elapsed >= 2000 && !naive) {
            const ppm = 1e6 * (time - this.anchor - seq * 20) / elapsed;
            this.driftPpm += 0.05 * (clamp(ppm, -1000, 1000) - this.driftPpm);
        }
        this.latest = Math.max(seq, this.latest);
        if (this.queue.size >= 128) {
            const oldest = Math.min(...this.queue.keys());
            this.dropped++;
            if (seq < oldest)
                return;
            this.queue.delete(oldest);
        }
        this.queue.set(seq, convert(pcm, this.rate));
    }
    read(t, naive) {
        if (!this.queue.size) {
            this.gain = this.rms = 0;
            this.missing++;
            return false;
        }
        const target = naive ? this.queue.keys().next().value * 320 :
            (t - this.anchor - this.first * 20) * 16 / (1 + this.driftPpm / 1e6) + this.first * 320;
        const base = Math.floor(target / 320);
        this.cursor = base;
        for (const k of this.queue.keys())
            if (k < base)
                this.queue.delete(k);
        const a = this.queue.get(base), b = this.queue.get(base + 1);
        if (naive)
            this.queue.delete(base);
        let energy = 0, count = 0;
        const offset = target - base * 320;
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
export function createAudioFusion({ mode = 'adaptive', latencyMs = 160 } = {}) {
    if (!Number.isFinite(latencyMs) || latencyMs < 0 || latencyMs > 2000)
        throw new RangeError('latencyMs');
    const sources = new Map();
    let stopped = false, last = -Infinity;
    function active() { if (stopped)
        throw new Error('Stopped'); }
    return {
        addSource(id, rate) {
            active();
            if (!id || sources.has(id) || !Number.isInteger(rate) || rate < 16000 || rate > 96000 || rate % 50)
                throw new RangeError('Source ID or rate');
            sources.set(id, new Source(id, rate));
        },
        removeSource(id) { sources.delete(id); },
        pushFrame(frame) {
            active();
            const s = sources.get(frame.id);
            if (!s)
                throw new Error('Unknown source');
            s.push(frame, mode === 'naive');
        },
        pull(time) {
            active();
            if (!Number.isFinite(time) || time <= last)
                throw new RangeError('Expected increasing time');
            last = time;
            const out = new Float32Array(320);
            const live = [...sources.values()].filter(s => s.read(time - latencyMs, mode === 'naive'));
            const weight = (s) => mode === 'adaptive' ? s.weight : 1;
            const sum = live.reduce((n, s) => n + weight(s), 0);
            for (const s of live) {
                s.gain = weight(s) / sum;
                for (let i = 0; i < 320; i++)
                    out[i] += s.gain * s.block[i];
            }
            for (let i = 0; i < 320; i++)
                out[i] = clamp(out[i], -1, 1);
            return out;
        },
        getStats() {
            return [...sources.values()].map(({ id, queue, gain, rms, dropped, missing, driftPpm, resets }) => ({ id, buffered: queue.size, gain, rms, dropped, missing, driftPpm, resets }));
        },
        stop() { stopped = true; sources.clear(); }
    };
}
export function createLiveFusion({ onAudioFrame, onStats, onError, ...options }) {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    let pending = 0, stopped = false;
    worker.onerror = e => onError?.(e.message);
    worker.onmessage = ({ data }) => {
        if (data.ack)
            pending--;
        if (data.error)
            onError?.(data.error);
        if (data.stats)
            onStats?.(data.stats);
        if (data.pcm) {
            worker.postMessage({ ack: true });
            onAudioFrame(data.pcm, data.time);
        }
    };
    worker.postMessage({ options, origin: performance.timeOrigin });
    return {
        addSource(id, rate) { worker.postMessage({ add: id, rate }); },
        removeSource(id) { worker.postMessage({ remove: id }); },
        pushFrame(frame) {
            if (stopped || pending >= 128)
                return false;
            worker.postMessage({ frame });
            pending++;
            return true;
        },
        stop() { stopped = true; worker.onmessage = null; worker.terminate(); }
    };
}
export async function capture(callback) {
    const ctx = new AudioContext();
    let stream, node;
    let timer;
    function stop() {
        if (node) {
            node.port.onmessage = null;
            node.disconnect();
            node.port.close();
        }
        stream?.getTracks().forEach(track => track.stop());
        if (ctx.state !== 'closed')
            void ctx.close();
    }
    try {
        await Promise.race([ctx.resume(), new Promise((_, reject) => {
                timer = window.setTimeout(() => reject(new Error('Audio clock stalled. Check output device and retry.')), 5000);
            })]);
        if (ctx.sampleRate % 50 || ctx.sampleRate < 16000 || ctx.sampleRate > 96000)
            throw new Error('Unsupported device rate');
        await ctx.audioWorklet.addModule(new URL('./meter.js', import.meta.url));
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
        node = new AudioWorkletNode(ctx, 'fusion-input', { channelCount: 1, channelCountMode: 'explicit' });
        ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
        let origin;
        node.port.onmessage = ({ data: { seq, pcm } }) => {
            const observed = performance.now() - (seq + 1) * 20;
            origin ??= observed;
            const error = observed - origin;
            // Track slow clock error while rejecting short main-thread scheduling spikes.
            origin += Math.abs(error) > 120 ? error : clamp(error * .02, -.05, .05);
            // Give callers independent ownership and return storage to the render thread.
            const copy = pcm.slice();
            node.port.postMessage(pcm, [pcm.buffer]);
            callback({ seq, pcm: copy, time: origin + seq * 20, sampleRate: ctx.sampleRate });
        };
        return stop;
    }
    catch (e) {
        stop();
        throw e;
    }
    finally {
        clearTimeout(timer);
    }
}
