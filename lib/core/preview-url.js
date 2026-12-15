import { request } from 'node:http';
export const PREVIEW_HOST = /^ac-[0-9a-f]{32}\.localhost$/;
export function parsePreviewUrl(value, port) {
    const url = new URL(value);
    if (url.protocol !== 'http:' || (!PREVIEW_HOST.test(url.hostname) && url.hostname !== '127.0.0.1')
        || url.username || url.password || (port !== undefined && Number(url.port || 80) !== port))
        throw new Error('Invalid local preview URL');
    return url;
}
export function previewRequest(value) {
    const logical = parsePreviewUrl(value), target = new URL(logical);
    target.hostname = '127.0.0.1';
    return { url: target.href, headers: { Host: logical.host } };
}
export function fetchPreview(value, init = {}) {
    const { url, headers } = previewRequest(value);
    const requestHeaders = new Headers(init.headers);
    requestHeaders.set('Host', headers.Host);
    return new Promise((resolve, reject) => {
        const req = request(url, { headers: Object.fromEntries(requestHeaders), ...(init.signal ? { signal: init.signal } : {}) }, res => {
            const responseHeaders = new Headers();
            for (const [key, value] of Object.entries(res.headers))
                if (value !== undefined) {
                    for (const part of Array.isArray(value) ? value : [value])
                        responseHeaders.append(key, part);
                }
            const status = res.statusCode ?? 500;
            if ([204, 205, 304].includes(status)) {
                res.destroy();
                resolve(new Response(null, { status, headers: responseHeaders }));
                return;
            }
            let finished = false;
            const stream = new ReadableStream({
                start(controller) {
                    res.on('data', (chunk) => { if (!finished) {
                        controller.enqueue(chunk);
                        if ((controller.desiredSize ?? 0) <= 0)
                            res.pause();
                    } });
                    res.on('end', () => { if (!finished) {
                        finished = true;
                        controller.close();
                    } });
                    res.on('error', error => { if (!finished) {
                        finished = true;
                        controller.error(error);
                    } });
                    res.on('close', () => { if (!finished) {
                        finished = true;
                        controller.error(new Error('Preview response closed before completion'));
                    } });
                },
                pull() { res.resume(); },
                cancel() { finished = true; res.destroy(); },
            });
            resolve(new Response(stream, { status, headers: responseHeaders }));
        });
        req.on('error', reject);
        req.on('upgrade', (_response, socket) => { socket.destroy(); reject(new Error('Preview returned a protocol upgrade')); });
        req.end();
    });
}
