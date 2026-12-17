import { DefaultClient } from 'camstreamerlib/cjs/node';
import { TConnectionParams, getStreamFlags } from './schema';

export const REQUEST_TIMEOUT_MS = 5000;
// The read is local and quick, a short timeout keeps a slow one from being dropped by its deadline
// (see FailoverWatchdog) while still running - the state of stream B would be unknown for good then
export const READ_TIMEOUT_MS = 2000;
// Every call below can send its request twice because of the digest authentication
export const MAX_ATTEMPTS_PER_CALL = 2;

// Controls the backup stream (stream B) in CamStreamer App running on this camera.
// A stream runs only when it is both enabled and active (active = started trigger, e.g. manual start).
export class LocalCamStreamer {
    private client: DefaultClient;

    constructor(camera: TConnectionParams, private streamId: string) {
        this.client = new DefaultClient({
            tls: camera.protocol !== 'http',
            tlsInsecure: camera.protocol === 'https_insecure',
            ip: camera.ip,
            port: camera.port,
            user: camera.user,
            pass: camera.pass,
            keepAlive: true,
        });
    }

    async isStreamOn(): Promise<boolean> {
        const res = await this.client.get({
            path: '/local/camstreamer/stream_list.cgi',
            parameters: { action: 'get' },
            timeout: READ_TIMEOUT_MS,
        });
        if (!res.ok) {
            // Release the connection, the body is not needed
            await res.body?.cancel();
            throw new Error(`Get stream list: HTTP ${res.status}`);
        }

        const data: any = await res.json();
        if (data?.status !== 200) {
            throw new Error(`Get stream list: CamStreamer status ${data?.status}: ${data?.message}`);
        }
        const flags = getStreamFlags(data, this.streamId);
        if (flags === undefined) {
            throw new Error(`Stream ${this.streamId} not found in CamStreamer`);
        }
        return flags.enabled && flags.active;
    }

    // Turning on needs both setActive() and setEnabled(true), turning off only setEnabled(false)
    // (active stays set for the next failover). Separate calls, so each of them gets its own deadline.
    async setActive() {
        await this.callCgi('set_stream_active.cgi', { stream_id: this.streamId, active: 1 });
    }

    async setEnabled(enabled: boolean) {
        await this.callCgi('set_stream_enabled.cgi', { stream_id: this.streamId, enabled: enabled ? 1 : 0 });
    }

    private async callCgi(cgi: string, parameters: Record<string, string | number>) {
        const res = await this.client.get({
            path: `/local/camstreamer/${cgi}`,
            parameters,
            timeout: REQUEST_TIMEOUT_MS,
        });
        const body = await res.text();
        if (!res.ok) {
            // The body is an HTML error page here, it is not worth logging
            throw new Error(`${cgi}: HTTP ${res.status}`);
        }
        // CamStreamer can report an error in the body even with HTTP 200
        let status: unknown;
        try {
            status = JSON.parse(body).status;
        } catch {
            status = undefined;
        }
        if (status !== undefined && status !== 200) {
            throw new Error(`${cgi}: ${body}`);
        }
    }
}
