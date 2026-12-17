import { useEffect, useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { TServerData } from '../models/schema';
import { TStreamOption, TWatches, fetchStreamList, validateCredentials } from '../utils';

export type TConnectionStatus =
    | 'no_credentials'
    | 'checking'
    | 'ok'
    | 'wrong_credentials'
    | 'too_many_attempts'
    | 'not_responding';

const isFilled = (proxy: TWatches) => !!proxy.protocol && !!proxy.ip && !!proxy.port && !!proxy.user && !!proxy.pass;

// Checks the credentials of camera B and loads the stream list of CamStreamer App with them.
// Only on request (Check / Reload button, a field left after a change), never while typing: every wrong password
// counts as a failed login, and after 5 of them the camera blocks the source address for 30 s. With 127.0.0.1,
// that blocks this camera itself - the correct password then fails too, and so do the requests of the backend.
export const useLocalCameraCheck = () => {
    const { getValues } = useFormContext<TServerData>();
    const [status, setStatus] = useState<TConnectionStatus>('no_credentials');
    const [streamList, setStreamList] = useState<TStreamOption[]>([]);
    const [isFetchingList, setIsFetchingList] = useState(false);
    const [streamListError, setStreamListError] = useState<string | null>(null);
    const aborterRef = useRef<AbortController | null>(null);
    // Values of the last check - leaving a field without a change does not send the same request again
    const lastCheckedRef = useRef<string | null>(null);

    // force = check even when the values did not change (buttons)
    const check = async (force: boolean) => {
        const proxy: TWatches = { ...getValues('local_camera') };
        const key = JSON.stringify(proxy);
        if (!force && key === lastCheckedRef.current) {
            return;
        }
        lastCheckedRef.current = key;
        aborterRef.current?.abort();

        if (!isFilled(proxy)) {
            aborterRef.current = null;
            setStatus('no_credentials');
            setIsFetchingList(false);
            setStreamList([]);
            setStreamListError('Fill in IP address and credentials of camera B');
            return;
        }

        const aborter = new AbortController();
        aborterRef.current = aborter;
        setStatus('checking');
        try {
            const httpStatus = await validateCredentials(proxy, aborter.signal);
            if (aborter.signal.aborted) {
                return;
            }
            if (httpStatus === 403) {
                setStatus('too_many_attempts');
            } else if (httpStatus === 400 || httpStatus === 401) {
                setStatus('wrong_credentials');
            } else if (httpStatus !== 200) {
                setStatus('not_responding');
            } else {
                setStatus('ok');
            }
            if (httpStatus !== 200) {
                setStreamList([]);
                setStreamListError('Unable to load stream list, check the connection to camera B');
                return;
            }

            setIsFetchingList(true);
            try {
                const list = await fetchStreamList(proxy, aborter.signal);
                if (!aborter.signal.aborted) {
                    setStreamList(list);
                    setStreamListError(null);
                }
            } catch (err) {
                if (!aborter.signal.aborted) {
                    console.error('Fetch stream list:', err);
                    setStreamList([]);
                    setStreamListError('Unable to load stream list from CamStreamer App, check camera B settings');
                }
            } finally {
                if (!aborter.signal.aborted) {
                    setIsFetchingList(false);
                }
            }
        } catch (err) {
            if (!aborter.signal.aborted) {
                console.error('Check camera B:', err);
                setStatus('not_responding');
                setStreamList([]);
                setStreamListError('Unable to load stream list, check the connection to camera B');
            }
        }
    };

    // Saved settings are checked once when the page is opened
    useEffect(() => {
        void check(false);
        return () => aborterRef.current?.abort();
    }, []);

    return { status, check, streamList, isFetchingList, streamListError } as const;
};

export type TLocalCameraCheck = ReturnType<typeof useLocalCameraCheck>;
