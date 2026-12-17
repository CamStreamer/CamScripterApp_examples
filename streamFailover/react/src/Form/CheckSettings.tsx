import { Controller, useFormContext } from 'react-hook-form';
import { FormHelperText } from '@mui/material';
import { TServerData } from '../models/schema';
import { StyledForm, StyledRow, StyledTextField } from '../components/FormInputs';
import { CollapsibleFormSection } from '../components/CollapsibleFormSection';
import { parseValueAsFloat, parseValueAsInt } from '../utils';

type TNumberField = {
    name: `check.${keyof TServerData['check']}`;
    label: string;
    parse: (value: string) => string | number;
};

const LEFT_FIELDS: TNumberField[] = [
    { name: 'check.period_s', label: 'Check period (s)', parse: parseValueAsFloat },
    { name: 'check.timeout_s', label: 'Response timeout (s)', parse: parseValueAsFloat },
];

const RIGHT_FIELDS: TNumberField[] = [
    { name: 'check.fails_to_start', label: 'Failed checks to start stream B', parse: parseValueAsInt },
    { name: 'check.successes_to_stop', label: 'Successful checks to stop stream B', parse: parseValueAsInt },
];

export const CheckSettings = () => {
    const { control } = useFormContext<TServerData>();

    const renderField = ({ name, label, parse }: TNumberField) => (
        <Controller
            key={name}
            name={name}
            control={control}
            render={({ field, fieldState }) => (
                <StyledTextField
                    {...field}
                    InputLabelProps={{ shrink: true }}
                    onBlur={(e) => {
                        const val = parse(e.target.value);
                        field.onChange(val);
                        e.target.value = val.toString();
                    }}
                    fullWidth
                    label={label}
                    error={fieldState.error !== undefined}
                    helperText={fieldState.error?.message}
                />
            )}
        />
    );

    return (
        <CollapsibleFormSection label="Check settings" defaultExpanded={true}>
            <StyledForm>
                <FormHelperText>
                    Camera A is checked every period. Stream B is started after the given number of consecutive failed
                    checks and stopped after the given number of consecutive successful checks.
                </FormHelperText>
                <StyledRow>
                    <StyledForm>{LEFT_FIELDS.map(renderField)}</StyledForm>
                    <StyledForm>{RIGHT_FIELDS.map(renderField)}</StyledForm>
                </StyledRow>
            </StyledForm>
        </CollapsibleFormSection>
    );
};
