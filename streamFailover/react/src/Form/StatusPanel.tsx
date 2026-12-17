import { useEffect, useState } from 'react';
import { Alert, Chip, Typography } from '@mui/material';
import styled from '@mui/material/styles/styled';
import { TStatus } from '../models/schema';
import { fetchStatus } from '../utils';
import { CHECK_STATE_COLORS, CHECK_STATE_LABELS } from './constants';

const REFRESH_PERIOD_MS = 2000;

const formatAge = (ageS: number) => {
    if (ageS < 120) {
        return `${ageS} s`;
    }
    if (ageS < 2 * 3600) {
        return `${Math.round(ageS / 60)} min`;
    }
    return `${Math.round(ageS / 3600)} h`;
};

export const StatusPanel = () => {
    const [status, setStatus] = useState<TStatus | null>(null);
    const [isAvailable, setIsAvailable] = useState(true);

    useEffect(() => {
        let isMounted = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        // The next refresh is planned after the previous one ends, so requests do not pile up
        const refresh = async () => {
            try {
                const data = await fetchStatus();
                if (isMounted) {
                    setStatus(data);
                    setIsAvailable(true);
                }
            } catch {
                if (isMounted) {
                    setIsAvailable(false);
                }
            }
            if (isMounted) {
                timer = setTimeout(() => void refresh(), REFRESH_PERIOD_MS);
            }
        };
        void refresh();
        return () => {
            isMounted = false;
            clearTimeout(timer);
        };
    }, []);

    if (!isAvailable) {
        return (
            <StyledPanel>
                <Chip color="error" label="Application is not running or not responding" />
            </StyledPanel>
        );
    }
    if (status === null) {
        return null;
    }
    if (!status.configured) {
        return (
            <StyledPanel>
                <Chip color="warning" label="Not configured" />
                <Typography>Fill in the settings below and save them.</Typography>
            </StyledPanel>
        );
    }

    const lastCheck = status.lastCheck;
    return (
        <StyledPanel>
            <Typography fontWeight={700}>Camera A</Typography>
            {lastCheck === null ? (
                <Chip label="Waiting for first check" />
            ) : (
                <Chip
                    color={CHECK_STATE_COLORS[lastCheck.state]}
                    label={CHECK_STATE_LABELS[lastCheck.state]}
                    title={lastCheck.message}
                />
            )}
            {lastCheck !== null && <Typography variant="body2">{lastCheck.message}</Typography>}
            {status.lastCheckAgeS !== null && (
                <Typography variant="body2" color={status.isStale ? 'error' : 'text.secondary'}>
                    checked {formatAge(status.lastCheckAgeS)} ago
                </Typography>
            )}
            {status.hasBlockedRequests && (
                <StyledAlert severity="error">
                    Requests to the cameras do not finish, so the watchdog may not check camera A or control stream B.
                    The package restarts itself if it lasts 5 minutes.
                </StyledAlert>
            )}
            {status.isStale && (
                <StyledAlert severity="error">
                    Watchdog is not checking camera A - the state above is outdated. The package restarts itself if it
                    lasts 5 minutes.
                </StyledAlert>
            )}
            <Typography fontWeight={700}>Stream B</Typography>
            {status.backupStreamEnabled === null ? (
                <Chip label="unknown" />
            ) : (
                <Chip
                    color={status.backupStreamEnabled ? 'warning' : 'default'}
                    label={status.backupStreamEnabled ? 'enabled' : 'disabled'}
                />
            )}
            <Typography variant="body2">
                Fails in a row: {status.consecutiveFails}, successes in a row: {status.consecutiveSuccesses}
            </Typography>
        </StyledPanel>
    );
};

const StyledPanel = styled('div')`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 16px;
    background-color: white;
    border-bottom: 1px solid #e0e0e0;
`;

const StyledAlert = styled(Alert)`
    flex-basis: 100%;
`;
