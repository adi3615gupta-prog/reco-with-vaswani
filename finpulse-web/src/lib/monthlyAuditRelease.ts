import type { MonthlyAuditHeader } from './monthlyAuditEngine';

/**
 * Header for the PDF copy saved at release: the copy is drawn before the server marks the audit released,
 * so it carries the release itself. Released by is the logged-in user, else the stored partner name, else empty.
 */
export function releaseCopyHeader(header: MonthlyAuditHeader, sessionUserName: string, now = Date.now()): MonthlyAuditHeader {
    return {
        ...header,
        auditStatus: 'RELEASED',
        releasedAt: now,
        releasedBy: (sessionUserName || '').trim() || (header.partnerName || '').trim()
    };
}
