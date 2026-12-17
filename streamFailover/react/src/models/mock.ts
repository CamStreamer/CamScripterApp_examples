import { TServerData } from './schema';

export const mockedSettings: TServerData = {
    local_camera: {
        protocol: 'http',
        ip: '127.0.0.1',
        port: 80,
        user: 'root',
        pass: '',
    },
    stream_id: '',
    remote_camera: {
        serial_number: '',
        domain: 'device-connect.net',
        access_token: '',
        stream_id: '',
    },
    check: {
        period_s: 5,
        timeout_s: 2,
        fails_to_start: 3,
        successes_to_stop: 3,
    },
};
