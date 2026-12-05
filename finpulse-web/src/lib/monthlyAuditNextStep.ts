import { canReleaseToClient, canSubmitForReview, type AuditWorkflowStatus } from './monthlyAuditEngine';

// The one main action on the Monthly Audit screen, chosen by role and status.
// Pure on purpose: the screen maps `action` to the real handler.
export type NextStepAction = 'release' | 'approve' | 'submit' | 'none';

export interface NextStep {
    label: string;
    hint: string;
    action: NextStepAction;
    disabled: boolean;
    tone: 'done' | 'primary' | 'wait';
    /** Senior-only second button: ask the junior for changes. */
    askForChanges: boolean;
}

export function chooseNextStep(status: AuditWorkflowStatus, isSeniorUser: boolean): NextStep {
    if (status === 'RELEASED') {
        return { label: 'Released to client', hint: 'Nothing more to do.', action: 'none', disabled: true, tone: 'done', askForChanges: false };
    }
    if (status === 'APPROVED') {
        return isSeniorUser
            ? { label: 'Release report to client', hint: 'Signed off. Send the final report to the client.', action: 'release', disabled: !canReleaseToClient(status), tone: 'primary', askForChanges: false }
            : { label: 'Waiting for release', hint: 'A senior partner will release the report.', action: 'none', disabled: true, tone: 'wait', askForChanges: false };
    }
    if (status === 'SUBMITTED_FOR_REVIEW') {
        return isSeniorUser
            ? { label: 'Approve and sign off', hint: 'Check the working papers, then approve or ask for changes.', action: 'approve', disabled: false, tone: 'primary', askForChanges: true }
            : { label: 'Waiting for senior review', hint: 'Your senior partner is reviewing this audit.', action: 'none', disabled: true, tone: 'wait', askForChanges: false };
    }
    // DRAFT or REVISION_REQUESTED
    if (isSeniorUser) {
        return { label: 'Waiting for the junior to submit', hint: 'The junior article sends the audit to you when the steps are done.', action: 'none', disabled: true, tone: 'wait', askForChanges: false };
    }
    const canSend = canSubmitForReview(status);
    return {
        label: status === 'REVISION_REQUESTED' ? 'Fix the changes and re-submit' : 'Submit for senior review',
        hint: canSend ? 'Finish the steps, then send to your senior.' : 'Not available right now.',
        action: 'submit',
        disabled: !canSend,
        tone: 'primary',
        askForChanges: false,
    };
}
