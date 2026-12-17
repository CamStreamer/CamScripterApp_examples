import { Controller, useFormContext } from 'react-hook-form';
import { Button, FormHelperText, MenuItem } from '@mui/material';
import styled from '@mui/material/styles/styled';
import { TServerData } from '../models/schema';
import { StyledForm, StyledSelect } from '../components/FormInputs';
import { CollapsibleFormSection } from '../components/CollapsibleFormSection';
import { useLocalCameraCheck } from '../hooks/useLocalCameraCheck';
import { FormConnectParams } from './FormConnectParams';

export const BackupStream = () => {
    const { control } = useFormContext<TServerData>();
    const connection = useLocalCameraCheck();
    const { streamList, streamListError: error } = connection;
    const isFetching = connection.status === 'checking' || connection.isFetchingList;

    return (
        <CollapsibleFormSection label="Camera B - backup stream (this camera)" defaultExpanded={true}>
            <StyledForm>
                <FormHelperText>
                    Credentials of this camera. The application uses them to enable and disable the backup stream in
                    CamStreamer App.
                </FormHelperText>
                <FormConnectParams name="local_camera" connection={connection} />

                <FormHelperText>
                    Select the stream which is started when camera A is unavailable. It should use the same stream key
                    as the stream on camera A.
                </FormHelperText>
                <StyledStreamRow>
                    <Controller
                        name="stream_id"
                        control={control}
                        render={({ field, formState }) => {
                            const isUnknown = field.value !== '' && !streamList.some((s) => s.streamId === field.value);
                            return (
                                <StyledSelect
                                    {...field}
                                    label="Stream B"
                                    disabled={isFetching}
                                    error={!!formState.errors.stream_id || error !== null}
                                    helperText={formState.errors.stream_id?.message ?? error ?? undefined}
                                >
                                    {isUnknown && (
                                        <MenuItem value={field.value}>Unknown stream ({field.value})</MenuItem>
                                    )}
                                    {streamList.map((stream) => (
                                        <MenuItem key={stream.streamId} value={stream.streamId}>
                                            {stream.title !== '' ? stream.title : stream.streamId} ({stream.platform})
                                        </MenuItem>
                                    ))}
                                </StyledSelect>
                            );
                        }}
                    />
                    <Button variant="outlined" onClick={() => void connection.check(true)} disabled={isFetching}>
                        Reload
                    </Button>
                </StyledStreamRow>
            </StyledForm>
        </CollapsibleFormSection>
    );
};

const StyledStreamRow = styled('div')`
    display: flex;
    align-items: flex-start;
    gap: 16px;

    & > button {
        margin-top: 10px;
    }
`;
