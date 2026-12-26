/** Single delayed tap per microphone. Weighted recursive least squares
 * predicts late energy from two hops ago, never from synthesized audio. */
class Predictor {
    history;
    weights;
    constructor(bins) {
        this.history = new Float64Array(4 * bins);
        this.weights = new Float64Array(3 * bins);
    }
    x = 0;
    y = 0;
    step(k, slot, x, y) {
        const h = this.history, w = this.weights, i = k * 4 + slot, j = k * 3;
        const a = h[i], b = h[i + 1], u = w[j], v = w[j + 1];
        h[i] = x;
        h[i + 1] = y;
        const dx = u * a - v * b, dy = u * b + v * a;
        const limit = Math.min(1, .5 * Math.sqrt((x * x + y * y) / (dx * dx + dy * dy + 1e-12)));
        this.x = x - limit * dx;
        this.y = y - limit * dy;
        const variance = this.x * this.x + this.y * this.y + 1e-4;
        const precision = w[j + 2] = .98 * w[j + 2] + (a * a + b * b) / variance;
        const gain = 1 / (variance * (20 + precision));
        w[j] = u + gain * (a * this.x + b * this.y);
        w[j + 1] = v + gain * (a * this.y - b * this.x);
    }
}
/** Per-bin masked spatial covariance. Store only the Hermitian upper triangle. */
class Moment {
    data;
    constructor(bins) { this.data = new Float64Array(4 * bins); }
    update(i, share, p, q, r, s) {
        const c = this.data, t = .06 * share;
        c[i] = .94 * c[i] + t * p;
        c[i + 1] = .94 * c[i + 1] + t * q;
        c[i + 2] = .94 * c[i + 2] + t * r;
        c[i + 3] = .94 * c[i + 3] + t * s;
    }
}
/** Both moments are stored in their own focus-first order. Evaluate the
 * first column of inv(N) S / trace(inv(N) S) and inv(N+S) S together.
 * The adjugate expansion avoids complex matrix allocations in the hot loop. */
function project(k, out, a, b, target, other, floorA, floorB, share, clean) {
    const i = 4 * k, S = target.data, N = other.data;
    const p = S[i], q = S[i + 1], r = S[i + 2], s = S[i + 3];
    const load = .01 * (N[i] + N[i + 1] + floorA + floorB) + 1e-6;
    const A = N[i + 1] + floorA + load, B = N[i] + floorB + load, R = N[i + 2], I = -N[i + 3];
    const dot = R * r + I * s;
    const trace = Math.max(0, B * p + A * q - 2 * dot);
    const det = Math.max(0, p * q - r * r - s * s);
    const beam = share / (trace + 1e-12);
    const wiener = (1 - share) / (A * B - R * R - I * I + trace + det + 1e-12);
    const scale = beam + wiener;
    const ar = (B * p - dot) * scale + det * wiener, ai = (R * s - I * r) * scale;
    const br = (A * r - R * p) * scale, bi = (I * p - A * s) * scale;
    const x = ar * a.x + ai * a.y + br * b.x + bi * b.y;
    const y = ar * a.y - ai * a.x + br * b.y - bi * b.x;
    // Bound spatial recovery relative to the local cleaned power.
    const gain = Math.min(1, Math.sqrt(clean / (x * x + y * y + 1e-12)));
    out.x[k] = gain * x;
    out.y[k] = gain * y;
}
/** One active pair, no future samples or required silent calibration interval. */
export class Hybrid {
    powerLimit;
    left;
    right;
    local;
    remote;
    slot = 0;
    constructor(bins, powerLimit) {
        this.powerLimit = powerLimit;
        this.left = new Predictor(bins);
        this.right = new Predictor(bins);
        this.local = new Moment(bins);
        this.remote = new Moment(bins);
    }
    process(a, b, outA, outB) {
        if (!a.raw || !b.raw)
            throw new Error('Missing separation spectrum');
        const { left: l, right: r, local, remote } = this;
        const gain = Math.max(.5, Math.min(2, Math.sqrt(b.level / a.level)));
        for (let k = 0; k < a.power.length; k++) {
            l.step(k, this.slot, a.raw.x[k] * gain, a.raw.y[k] * gain);
            r.step(k, this.slot, b.raw.x[k] / gain, b.raw.y[k] / gain);
            const p = l.x * l.x + l.y * l.y, q = r.x * r.x + r.y * r.y;
            const fa = a.floor[k] * gain * gain, fb = b.floor[k] / (gain * gain);
            const u = Math.max(0, p - fa) ** 2, v = Math.max(0, q - fb) ** 2;
            const left = u / (u + v + 1e-18), right = v / (u + v + 1e-18);
            const re = l.x * r.x + l.y * r.y, im = l.y * r.x - l.x * r.y;
            local.update(4 * k, left, p, q, re, im);
            remote.update(4 * k, right, q, p, re, -im);
            project(k, outA, l, r, local, remote, fa, fb, left, this.powerLimit * (a.power[k] * gain * gain));
            project(k, outB, r, l, remote, local, fb, fa, right, this.powerLimit * (b.power[k] / (gain * gain)));
        }
        this.slot = 2 - this.slot;
    }
}
