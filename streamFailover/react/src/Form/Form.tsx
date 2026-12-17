import Fade from '@mui/material/Fade';
import styled from '@mui/material/styles/styled';
import { StyledForm as StyledSections } from '../components/FormInputs';
import { StatusPanel } from './StatusPanel';
import { PrimaryCamera } from './PrimaryCamera';
import { BackupStream } from './BackupStream';
import { CheckSettings } from './CheckSettings';

export function Form() {
    return (
        <Fade in={true} timeout={1000}>
            <StyledForm>
                <StatusPanel />
                <StyledBody>
                    <StyledSections>
                        <PrimaryCamera />
                        <BackupStream />
                        <CheckSettings />
                    </StyledSections>
                </StyledBody>
            </StyledForm>
        </Fade>
    );
}

const StyledForm = styled('div')`
    width: 100%;
    flex: 1;
    display: flex;
    justify-content: center;
    flex-direction: column;
`;

const StyledBody = styled('div')`
    width: 100%;
    flex: 1;
    background-color: white;
    padding: 20px;
`;
