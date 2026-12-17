import { DeviceConnectClient } from 'camstreamerlib/cjs/node';
import { TCheckResult, TRemoteCamera, getStreamFlags } from './schema';

const CHECK_PATH = '/local/camstreamer/stream_list.cgi';

// undici reports network errors only as "fetch failed", the real reason (DNS, TLS, refused...) is in the cause
const getErrorMessage = (err: unknown) => {
    if (!(err instanceof Error)) {
        return 'Unknown error';
    }
    const cause = (err as Error & { cause?: { message?: string; code?: string } }).cause;
    const causeText = cause?.code ?? cause?.message;
    return causeText !== undefined && causeText !== '' ? `${err.message} (${causeText})` : err.message;
};

// Checks availability of camera A through CamStreamer / Netrex cloud (device-connect proxy)
// and optionally whether the given stream is running on it
export class RemoteCamera {
    private client: DeviceConnectClient;
    private host: string;
    private isConfigured: boolean;
    private streamId: string;

    constructor(settings: TRemoteCamera, private timeoutMs: number) {
        const serialNumber = settings.serial_number.trim().toLowerCase().replace(/:/g, '');
        const domain = settings.domain
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, '')
            .replace(/^\.+|\/+$/g, '');
        this.host = `${serialNumber}.${domain}`;
        const accessToken = settings.access_token.trim();
        this.isConfigured = serialNumber !== '' && domain !== '' && accessToken !== '';
        this.streamId = settings.stream_id.trim();
        // Device access token is sent as a Bearer header, so it does not appear in URLs
        this.client = new DeviceConnectClient(accessToken, this.host);
    }

    getHost() {
        return this.host;
    }

    async check(): Promise<TCheckResult> {
        if (!this.isConfigured) {
            return { state: 'config_error', message: 'Serial number, domain or device access token is missing' };
        }

        try {
            const res = await this.client.get({
                path: CHECK_PATH,
                parameters: { action: 'get' },
                // A new connection for every check - a kept-alive connection stays bound to one cloud server,
                // which would hide a change of the camera state seen by the other servers
                headers: { connection: 'close' },
                timeout: this.timeoutMs,
            });
            // Read the whole body within the same timeout (the abort signal covers it too)
            const body = await res.text();

            // Cloud is reachable, but the access token is wrong - never treat this as camera outage
            if (res.status === 401 || res.status === 403) {
                return {
                    state: 'config_error',
                    message: `Access denied (HTTP ${res.status}), check device access token`,
                };
            }
            if (!res.ok) {
                return { state: 'offline', message: `HTTP ${res.status}` };
            }

            const data: any = JSON.parse(body);
            if (data.status !== 200) {
                return { state: 'offline', message: `CamStreamer response status ${data.status}: ${data.message}` };
            }
            if (this.streamId === '') {
                return { state: 'online', message: 'Camera is responding' };
            }
            return this.checkStream(data);
        } catch (err) {
            if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
                return { state: 'offline', message: `No response within ${this.timeoutMs} ms` };
            }
            return { state: 'offline', message: getErrorMessage(err) };
        }
    }

    // Camera A is responding, but it counts as available only when the stream is running (e.g. the stream
    // is disabled by a GPS geofence script while the tram is in the depot)
    private checkStream(streamListResponse: unknown): TCheckResult {
        const flags = getStreamFlags(streamListResponse, this.streamId);
        if (flags === undefined) {
            return { state: 'stream_off', message: `Stream ${this.streamId} not found on camera A` };
        }
        if (!flags.enabled || !flags.active) {
            const reasons = [!flags.enabled && 'disabled', !flags.active && 'not active'].filter(Boolean);
            return { state: 'stream_off', message: `Stream ${this.streamId} is ${reasons.join(' and ')}` };
        }
        return { state: 'online', message: `Camera is responding, stream ${this.streamId} is running` };
    }
}
