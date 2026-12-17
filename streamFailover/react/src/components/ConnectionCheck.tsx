import { Button, Box, Chip, Typography } from '@mui/material';
import styled from '@mui/material/styles/styled';
import { TConnectionStatus } from '../hooks/useLocalCameraCheck';

type Props = {
    status: TConnectionStatus;
    check: () => void;
};

const LABELS: Record<TConnectionStatus, string> = {
    no_credentials: 'No credentials',
    checking: 'Checking...',
    ok: 'Successful',
    wrong_credentials: 'Wrong credentials',
    too_many_attempts: 'Too many failed logins, try again in 30 s',
    not_responding: 'Camera is not responding',
};

const getChipColor = (status: TConnectionStatus) => {
    switch (status) {
        case 'no_credentials':
        case 'checking':
            return 'default';
        case 'ok':
            return 'success';
        default:
            return 'error';
    }
};

export const ConnectionCheck = ({ status, check }: Props) => {
    return (
        <StyledBox>
            <Typography fontWeight={700}>Connection</Typography>
            <StyledConnectionChip color={getChipColor(status)} label={LABELS[status]} />
            <Button variant="outlined" onClick={check} disabled={status === 'checking'}>
                Check
            </Button>
        </StyledBox>
    );
};

const StyledBox = styled(Box)`
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 10px 0;
`;

const StyledConnectionChip = styled(Chip)`
    cursor: default;
    margin-right: 10px;
`;
