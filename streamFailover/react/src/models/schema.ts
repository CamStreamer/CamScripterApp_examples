import { z } from 'zod';

export const connectionParamsSchema = z.object({
    protocol: z.union([z.literal('http'), z.literal('https'), z.literal('https_insecure')]),
    ip: z.union([z.string().ip(), z.literal('')]),
    port: z.number().int().positive().lte(65535),
    user: z.string(),
    pass: z.string(),
});
export type TConnectionParams = z.infer<typeof connectionParamsSchema>;

// Host name only - DeviceConnectClient always uses HTTPS on port 443, so no protocol, port or path
const HOSTNAME_REGEX = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i;

export const remoteCameraSchema = z.object({
    serial_number: z.string().trim(),
    domain: z
        .string()
        .trim()
        .refine((value) => value === '' || HOSTNAME_REGEX.test(value), {
            message: 'Enter a domain name only, e.g. device-connect.net (no https://, port or path)',
        }),
    access_token: z.string().trim(),
    // Optional - when set, camera A counts as available only when this stream is running on it
    stream_id: z.string().trim().default(''),
});
export type TRemoteCamera = z.infer<typeof remoteCameraSchema>;

export const serverDataSchema = z.object({
    local_camera: connectionParamsSchema,
    stream_id: z.string(),
    remote_camera: remoteCameraSchema,
    check: z
        .object({
            period_s: z.number().min(1).max(3600),
            timeout_s: z.number().min(0.5).max(60),
            fails_to_start: z.number().int().min(1).max(100),
            successes_to_stop: z.number().int().min(1).max(100),
        })
        .refine((check) => check.timeout_s <= check.period_s, {
            message: 'Response timeout must not be longer than the check period',
            path: ['timeout_s'],
        }),
});
export type TServerData = z.infer<typeof serverDataSchema>;

// Shared by backend and UI - settings which must be filled in before the watchdog can run
export const getMissingSettings = (data: TServerData) => {
    const missing: string[] = [];
    if (data.local_camera.ip === '' || data.local_camera.user === '' || data.local_camera.pass === '') {
        missing.push('IP address and credentials of camera B');
    }
    if (data.stream_id === '') {
        missing.push('stream B');
    }
    if (data.remote_camera.serial_number.trim() === '' || data.remote_camera.domain.trim() === '') {
        missing.push('serial number and domain of camera A');
    }
    if (data.remote_camera.access_token === '') {
        missing.push('device access token of camera A');
    }
    return missing;
};

// Result of a single availability check of the remote camera (camera A)
// stream_off = camera A responds, but the checked stream is not running on it (or does not exist)
export type TCheckState = 'online' | 'offline' | 'stream_off' | 'config_error';

export type TCheckResult = {
    state: TCheckState;
    message: string;
};

export type TStatus = {
    configured: boolean;
    lastCheck: (TCheckResult & { time: number }) | null;
    // Age of the last check measured on the camera, so it does not depend on the browser clock
    lastCheckAgeS: number | null;
    // The last check is too old - the watchdog is not checking camera A
    isStale: boolean;
    // Camera A checks or stream B writes are blocked by stuck requests - the package restarts itself if it lasts
    // (stream B reads do not block failover, they are not reported here)
    hasBlockedRequests: boolean;
    consecutiveFails: number;
    consecutiveSuccesses: number;
    backupStreamEnabled: boolean | null;
};

type TFlag = boolean | number | string;
const isTrue = (value: TFlag | undefined) => value === true || value === 1 || value === '1';

// Flags of a stream from the response of CamStreamer stream_list.cgi, undefined = stream not found.
// A CamStreamer stream runs only when it is both enabled and active (active = started trigger).
// Stream IDs are compared case-insensitively, a manually entered UUID may differ in letter case.
export const getStreamFlags = (streamListResponse: any, streamId: string) => {
    const streamList: { streamId: string; enabled?: TFlag; active?: TFlag }[] =
        streamListResponse?.data?.streamList ?? [];
    const wantedId = streamId.trim().toLowerCase();
    const stream = streamList.find((s) => String(s.streamId).toLowerCase() === wantedId);
    if (stream === undefined) {
        return undefined;
    }
    return { enabled: isTrue(stream.enabled), active: isTrue(stream.active) };
};
