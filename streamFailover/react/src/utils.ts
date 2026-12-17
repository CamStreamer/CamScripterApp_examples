import { TCheckResult, TRemoteCamera, TStatus } from './models/schema';

export const PACKAGE_NAME = 'stream_failover';

export const getBaseUrl = () => (process.env!.NODE_ENV === 'development' ? 'http://localhost:52520' : '');

export const parseValueAsInt = (value: string) => {
    const parsedValue = parseInt(value);
    if (isNaN(parsedValue)) {
        return value;
    } else {
        return parsedValue;
    }
};

export const parseValueAsFloat = (value: string) => {
    const parsedValue = parseFloat(value);
    if (isNaN(parsedValue)) {
        return value;
    } else {
        return parsedValue;
    }
};

export type TWatches = {
    protocol: string;
    ip: string;
    port: number;
    user: string;
    pass: string;
};

const getProxyHeaders = (proxy: TWatches, path: string) => ({
    'x-target-camera-protocol': proxy.protocol,
    'x-target-camera-path': path,
    'x-target-camera-ip': proxy.ip,
    'x-target-camera-port': proxy.port.toString(),
    'x-target-camera-user': proxy.user,
    'x-target-camera-pass': proxy.pass,
});

// HTTP status of an authenticated request to camera B: 200 = OK, 400/401 = wrong credentials,
// 403 = too many failed logins (the camera blocks the source address for a while)
export const validateCredentials = async (proxy: TWatches, signal: AbortSignal): Promise<number> => {
    const res = await fetch(window.location.origin + '/local/camscripter/proxy.cgi', {
        headers: getProxyHeaders(proxy, '/axis-cgi/param.cgi'),
        signal,
    });
    return res.status;
};

export type TStreamOption = {
    streamId: string;
    title: string;
    platform: string;
    enabled: boolean;
};

const parseStreamList = (data: any): TStreamOption[] => {
    const streamList: any[] = data?.data?.streamList ?? [];
    return streamList.map((stream) => ({
        streamId: String(stream.streamId),
        title: String(stream.title ?? ''),
        platform: String(stream.platform ?? ''),
        enabled: stream.enabled === true || stream.enabled === 1 || stream.enabled === '1',
    }));
};

// Stream list of CamStreamer App on camera B, loaded with the entered credentials (same as the backend uses)
export const fetchStreamList = async (proxy: TWatches, signal: AbortSignal): Promise<TStreamOption[]> => {
    const res = await fetch(window.location.origin + '/local/camscripter/proxy.cgi', {
        headers: getProxyHeaders(proxy, '/local/camstreamer/stream_list.cgi?action=get'),
        signal,
    });
    if (!res.ok) {
        throw new Error(`${res.status}: ${res.statusText}`);
    }
    return parseStreamList(await res.json());
};

export const checkRemoteCamera = async (remoteCamera: TRemoteCamera, timeoutS: number): Promise<TCheckResult> => {
    const params = new URLSearchParams({ ...remoteCamera, timeout_s: String(timeoutS) }).toString();
    const res = await fetch(`${getBaseUrl()}/local/camscripter/proxy/${PACKAGE_NAME}/checkRemoteCamera?${params}`);
    if (!res.ok) {
        throw new Error(`${res.status}: ${res.statusText}`);
    }
    return res.json();
};

// A backend which does not respond must show up as not responding, not as its last status
const STATUS_TIMEOUT_MS = 5000;

export const fetchStatus = async (): Promise<TStatus> => {
    // AbortController instead of AbortSignal.timeout(), which older browsers do not have
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS);
    try {
        const res = await fetch(`${getBaseUrl()}/local/camscripter/proxy/${PACKAGE_NAME}/status`, {
            signal: controller.signal,
        });
        if (!res.ok) {
            throw new Error(`${res.status}: ${res.statusText}`);
        }
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
};
