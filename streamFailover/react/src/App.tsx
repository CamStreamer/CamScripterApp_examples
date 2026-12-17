import { useState } from 'react';
import { Box, Container, CssBaseline, Typography } from '@mui/material';
import styled from '@mui/material/styles/styled';

import { Nav } from './components/Nav';
import { ContainerLoader } from './components/ContainerLoader';
import { TServerData, serverDataSchema } from './models/schema';
import { useInitializeOnMount } from './hooks/useInitializeOnMount';
import { ZodError } from 'zod';
import { useSnackbar } from './hooks/useSnackbar';
import { Headline } from './components/Title';
import { FormWrapper } from './Form/FormWrapper';
import { mockedSettings } from './models/mock';
import { PACKAGE_NAME, getBaseUrl } from './utils';

export const App = () => {
    const { displaySnackbar } = useSnackbar();

    const [defaultValues, setDefaultValues] = useState<TServerData | null>(null);

    useInitializeOnMount(async () => {
        try {
            const url = `${getBaseUrl()}/local/camscripter/package/settings.cgi?package_name=${PACKAGE_NAME}&action=get`;
            const response = await fetch(url);
            const data = await response.json();
            setDefaultValues(serverDataSchema.parse(data));
        } catch (e) {
            if (e instanceof ZodError) {
                displaySnackbar({
                    type: 'error',
                    message: 'Data from server do not match expected data',
                });
            } else {
                displaySnackbar({
                    type: 'error',
                    message: 'Error fetching form data.',
                });
            }

            console.error('Error while fetching default values: ', e);
            setDefaultValues(mockedSettings);
        }
    });

    return (
        <>
            <Nav />
            <StyledContainer>
                <CssBaseline />
                <StyledContentWrapper>
                    <StyledHeader>
                        <Headline text={'Stream Failover'} />
                        <Typography>
                            Keeps a live stream on YouTube running when the primary camera goes offline. The application
                            periodically checks camera A through CamStreamer cloud. When camera A is unavailable or the
                            selected stream is not running on it, it enables the backup stream B in CamStreamer App on
                            this camera, and it disables stream B again once camera A is streaming again.
                        </Typography>
                    </StyledHeader>
                    {defaultValues ? (
                        <FormWrapper defaultValues={defaultValues} />
                    ) : (
                        <ContainerLoader size={80} infoText="Fetching settings..." />
                    )}
                </StyledContentWrapper>
            </StyledContainer>
        </>
    );
};

const StyledContainer = styled(Container)`
    width: 100%;
    display: flex;
    flex-direction: column;
    flex: 1;
    align-items: center;

    & > div {
        flex: 1;
    }
`;

const StyledContentWrapper = styled(Box)({
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
});

const StyledHeader = styled(Box)`
    display: flex;
    flex-direction: column;
    width: 100%;
    background-color: white;
    padding: 16px;
    padding-bottom: 30px;
    gap: 8px;
`;
