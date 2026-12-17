import { useState } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Box, Button, Chip, FormHelperText, IconButton, InputAdornment, Typography } from '@mui/material';
import styled from '@mui/material/styles/styled';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { TCheckResult, TServerData } from '../models/schema';
import { StyledForm, StyledRow, StyledTextField } from '../components/FormInputs';
import { CollapsibleFormSection } from '../components/CollapsibleFormSection';
import { checkRemoteCamera } from '../utils';
import { CHECK_STATE_COLORS, CHECK_STATE_LABELS } from './constants';

export const PrimaryCamera = () => {
    const { control, getValues } = useFormContext<TServerData>();
    const [showToken, setShowToken] = useState(false);
    const [isChecking, setIsChecking] = useState(false);
    const [checkResult, setCheckResult] = useState<TCheckResult | null>(null);

    const check = async () => {
        setIsChecking(true);
        try {
            setCheckResult(await checkRemoteCamera(getValues('remote_camera'), getValues('check.timeout_s')));
        } catch (err) {
            console.error('Check camera A:', err);
            setCheckResult({ state: 'config_error', message: 'Check failed, is the application running?' });
        } finally {
            setIsChecking(false);
        }
    };

    return (
        <CollapsibleFormSection label="Camera A - primary stream (via cloud)" defaultExpanded={true}>
            <StyledForm>
                <FormHelperText>
                    Camera A must be connected to CamStreamer / Netrex cloud. It is considered unavailable when it does
                    not respond within the timeout or the cloud returns an error. When a stream ID is entered, camera A
                    is also considered unavailable when this stream is not running on it (disabled, not active or not
                    found). The stream on camera A should use the manual trigger - with a schedule trigger it is not
                    active outside the scheduled time and stream B is started.
                </FormHelperText>
                <StyledRow>
                    <StyledForm>
                        <Controller
                            name="remote_camera.serial_number"
                            control={control}
                            render={({ field, formState }) => (
                                <StyledTextField
                                    {...field}
                                    fullWidth
                                    label="Serial number"
                                    placeholder="e.g. ACCC8E000000"
                                    error={!!formState.errors.remote_camera?.serial_number}
                                    helperText={formState.errors.remote_camera?.serial_number?.message}
                                />
                            )}
                        />
                        <Controller
                            name="remote_camera.domain"
                            control={control}
                            render={({ field, formState }) => (
                                <StyledTextField
                                    {...field}
                                    fullWidth
                                    label="Domain"
                                    error={!!formState.errors.remote_camera?.domain}
                                    helperText={formState.errors.remote_camera?.domain?.message}
                                />
                            )}
                        />
                        <Controller
                            name="remote_camera.stream_id"
                            control={control}
                            render={({ field, formState }) => (
                                <StyledTextField
                                    {...field}
                                    fullWidth
                                    label="Stream ID on camera A (optional)"
                                    placeholder="e.g. e4aa32bd-01c6-4e13-a217-7b712778b792"
                                    error={!!formState.errors.remote_camera?.stream_id}
                                    helperText={
                                        formState.errors.remote_camera?.stream_id?.message ??
                                        'Leave empty to check only that camera A responds'
                                    }
                                />
                            )}
                        />
                    </StyledForm>
                    <StyledForm>
                        <Controller
                            name="remote_camera.access_token"
                            control={control}
                            render={({ field, formState }) => (
                                <StyledTextField
                                    {...field}
                                    fullWidth
                                    type={showToken ? 'text' : 'password'}
                                    label="Device access token"
                                    autoComplete="off"
                                    InputProps={{
                                        endAdornment: (
                                            <InputAdornment position="end">
                                                <IconButton
                                                    aria-label="toggle token visibility"
                                                    onClick={() => setShowToken((show) => !show)}
                                                    onMouseDown={(e) => e.preventDefault()}
                                                    edge="end"
                                                >
                                                    {showToken ? <Visibility /> : <VisibilityOff />}
                                                </IconButton>
                                            </InputAdornment>
                                        ),
                                    }}
                                    error={!!formState.errors.remote_camera?.access_token}
                                    helperText={formState.errors.remote_camera?.access_token?.message}
                                />
                            )}
                        />
                        <StyledBox>
                            <Typography fontWeight={700}>Camera A</Typography>
                            {checkResult !== null && !isChecking && (
                                <Chip
                                    color={CHECK_STATE_COLORS[checkResult.state]}
                                    label={CHECK_STATE_LABELS[checkResult.state]}
                                />
                            )}
                            {isChecking && <Chip label="Checking..." />}
                            <Button variant="outlined" onClick={() => void check()} disabled={isChecking}>
                                Check
                            </Button>
                        </StyledBox>
                        {checkResult !== null && !isChecking && <FormHelperText>{checkResult.message}</FormHelperText>}
                    </StyledForm>
                </StyledRow>
            </StyledForm>
        </CollapsibleFormSection>
    );
};

const StyledBox = styled(Box)`
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 10px 0;
`;
