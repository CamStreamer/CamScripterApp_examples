import { Controller, useFormContext } from 'react-hook-form';
import { TServerData } from '../models/schema';
import { Radio, RadioGroup } from '@mui/material';
import { StyledTextField, StyledRadioControlLabel, StyledForm, StyledRow } from '../components/FormInputs';
import { PasswordInput } from '../components/PasswordInput';
import { ConnectionCheck } from '../components/ConnectionCheck';
import { TLocalCameraCheck } from '../hooks/useLocalCameraCheck';
import { parseValueAsInt } from '../utils';
import { PROTOCOLS, PROTOCOL_LABELS } from './constants';

type Props = {
    name: 'local_camera';
    connection: TLocalCameraCheck;
};

// The connection is checked when a field is left after a change or with the Check button, not while typing
export const FormConnectParams = ({ name, connection }: Props) => {
    const { control, setValue } = useFormContext<TServerData>();
    const checkChanged = () => void connection.check(false);

    return (
        <>
            {/* ------PROTOCOL------*/}
            <Controller
                name={`${name}.protocol`}
                control={control}
                render={({ field }) => (
                    <RadioGroup
                        row
                        style={{ gridColumn: '2 span' }}
                        value={field.value}
                        onChange={(e) => {
                            const protocol = e.target.value;
                            setValue(`${name}.port`, protocol === 'http' ? 80 : 443, {
                                shouldTouch: true,
                            });
                            field.onChange(e);
                            checkChanged();
                        }}
                    >
                        {PROTOCOLS.map((protocol) => (
                            <StyledRadioControlLabel
                                key={protocol}
                                value={protocol}
                                control={<Radio color="info" />}
                                label={PROTOCOL_LABELS[protocol]}
                            />
                        ))}
                    </RadioGroup>
                )}
            />
            <StyledRow>
                <StyledForm>
                    {/* ------IP ADDRESS------*/}
                    <Controller
                        name={`${name}.ip`}
                        control={control}
                        render={({ field, formState }) => (
                            <StyledTextField
                                {...field}
                                onBlur={() => {
                                    field.onBlur();
                                    checkChanged();
                                }}
                                fullWidth
                                label="IP address"
                                error={!!formState.errors[name]?.ip}
                                helperText={formState.errors[name]?.ip?.message}
                            />
                        )}
                    />
                    {/* ------PORT------*/}
                    <Controller
                        name={`${name}.port`}
                        control={control}
                        render={({ field, formState }) => (
                            <StyledTextField
                                {...field}
                                InputLabelProps={{ shrink: true }}
                                onBlur={(e) => {
                                    const val = parseValueAsInt(e.target.value);
                                    field.onChange(val);
                                    e.target.value = val.toString();
                                    field.onBlur();
                                    checkChanged();
                                }}
                                fullWidth
                                label="Port"
                                error={!!formState.errors[name]?.port}
                                helperText={formState.errors[name]?.port?.message}
                            />
                        )}
                    />
                    {/* ------CONNECTION CHECK------*/}
                    <ConnectionCheck status={connection.status} check={() => void connection.check(true)} />
                </StyledForm>
                <StyledForm>
                    {/* ------USER------*/}
                    <Controller
                        name={`${name}.user`}
                        control={control}
                        render={({ field, formState }) => (
                            <StyledTextField
                                {...field}
                                onBlur={() => {
                                    field.onBlur();
                                    checkChanged();
                                }}
                                fullWidth
                                label="User"
                                error={!!formState.errors[name]?.user}
                                helperText={formState.errors[name]?.user?.message}
                            />
                        )}
                    />
                    {/* ------PASSWORD------*/}
                    <PasswordInput
                        control={control}
                        name={`${name}.pass`}
                        areCredentialsValid={connection.status !== 'wrong_credentials'}
                        onBlur={checkChanged}
                    />
                </StyledForm>
            </StyledRow>
        </>
    );
};
