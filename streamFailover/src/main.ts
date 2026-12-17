import * as fs from 'fs';
import * as http from 'http';
import { HttpServer } from 'camstreamerlib/cjs/node';
import { TServerData, TStatus, getMissingSettings, serverDataSchema } from './schema';
import { FailoverWatchdog } from './FailoverWatchdog';
import { RemoteCamera } from './RemoteCamera';
import { RestartState } from './RestartState';

let settings: TServerData;
let watchdog: FailoverWatchdog | undefined;
let httpServer: HttpServer | undefined;

function readSettings() {
    try {
        const data = fs.readFileSync(process.env.PERSISTENT_DATA_PATH + 'settings.json');
        return serverDataSchema.parse(JSON.parse(data.toString()));
    } catch (err) {
        console.log('Read settings error:', err instanceof Error ? err.message : 'unknown');
        process.exit(1);
    }
}

function sendJson(res: http.ServerResponse, statusCode: number, data: unknown) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(JSON.stringify(data));
}

function startHttpServer() {
    httpServer = new HttpServer();
    httpServer.on('error', (err) => {
        console.error('HTTP server:', err instanceof Error ? err.message : err);
    });

    // Current watchdog state for the UI
    httpServer.onRequest('/status', (req, res) => {
        const status: TStatus = watchdog?.getStatus() ?? {
            configured: false,
            lastCheck: null,
            lastCheckAgeS: null,
            isStale: false,
            hasBlockedRequests: false,
            consecutiveFails: 0,
            consecutiveSuccesses: 0,
            backupStreamEnabled: null,
        };
        sendJson(res, 200, status);
    });

    // One-shot check of camera A with parameters from the (unsaved) form
    httpServer.onRequest('/checkRemoteCamera', async (req, res) => {
        try {
            const query = new URL(req.url ?? '', 'http://localhost').searchParams;
            const timeoutS = Number(query.get('timeout_s'));
            const remoteCamera = new RemoteCamera(
                {
                    serial_number: query.get('serial_number') ?? '',
                    domain: query.get('domain') ?? '',
                    access_token: query.get('access_token') ?? '',
                    stream_id: query.get('stream_id') ?? '',
                },
                (timeoutS > 0 ? timeoutS : settings.check.timeout_s) * 1000
            );
            sendJson(res, 200, await remoteCamera.check());
        } catch (err) {
            sendJson(res, 500, { message: err instanceof Error ? err.message : 'unknown' });
        }
    });
}

function main() {
    settings = readSettings();
    startHttpServer();

    const missing = getMissingSettings(settings);
    if (missing.length > 0) {
        console.log(`Application is not configured, missing: ${missing.join(', ')}`);
        return;
    }

    watchdog = new FailoverWatchdog(
        settings,
        new RestartState(process.env.PERSISTENT_DATA_PATH + 'restartState.json', settings)
    );
    watchdog.start();
}

process.on('uncaughtException', (err: Error) => {
    console.error('Uncaught exception:', err);
});

process.on('unhandledRejection', (err: Error) => {
    console.error('Unhandled rejection:', err);
});

process.on('SIGTERM', () => {
    console.log('SIGTERM signal received');
    watchdog?.stop();
    httpServer?.close();
    process.exit(0);
});

process.on('SIGINT', () => {
    console.log('SIGINT signal received');
    watchdog?.stop();
    httpServer?.close();
    process.exit(0);
});

main();
