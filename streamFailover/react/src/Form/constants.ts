import { TCheckState, TConnectionParams } from '../models/schema';

export const CHECK_STATE_COLORS: Record<TCheckState, 'success' | 'error' | 'warning'> = {
    online: 'success',
    offline: 'error',
    stream_off: 'error',
    config_error: 'warning',
};

export const CHECK_STATE_LABELS: Record<TCheckState, string> = {
    online: 'online',
    offline: 'offline',
    stream_off: 'stream off',
    config_error: 'config error',
};

export const PROTOCOL_LABELS: Record<TConnectionParams['protocol'], string> = {
    http: 'HTTP',
    https: 'HTTPS',
    https_insecure: 'HTTPS (not trusted cert)',
};

export const PROTOCOLS = Object.keys(PROTOCOL_LABELS) as TConnectionParams['protocol'][];
