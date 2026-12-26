import { createAudioFusion, createSpeechFusion } from './index.js';
let engine;
let outstanding = 0;
self.onmessage = ({ data }) => {
    try {
        if (data.options) {
            engine = 'output' in data.options ? createSpeechFusion(data.options) : createAudioFusion(data.options);
            const now = () => performance.now() + (performance.timeOrigin - data.origin);
            let tick = now(), count = 0;
            setInterval(() => {
                const n = now();
                if (n - tick > 200)
                    tick = n;
                while (tick <= n) {
                    const pcm = engine.pull(tick);
                    if (outstanding < 10) {
                        if (pcm instanceof Float32Array) {
                            postMessage({ pcm, time: tick - (data.options.latencyMs ?? 160) }, { transfer: [pcm.buffer] });
                        }
                        else {
                            postMessage({ block: pcm }, { transfer: pcm.channels.map(v => v.pcm.buffer) });
                        }
                        outstanding++;
                    }
                    tick += 20;
                    if (++count % 25 === 0 && outstanding < 10)
                        postMessage({ stats: engine.getStats() });
                }
            }, 10);
        }
        else if (data.ack)
            outstanding--;
        else if (data.add !== undefined)
            engine.addSource(data.add, data.rate);
        else if (data.remove !== undefined)
            engine.removeSource(data.remove);
        else
            engine.pushFrame(data.frame);
    }
    catch (e) {
        postMessage({ error: String(e) });
    }
    finally {
        if ('frame' in data)
            postMessage({ ack: true });
    }
};
