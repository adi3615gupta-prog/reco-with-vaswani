import path from 'path';
import fs from 'fs';
import XLSX from 'xlsx';
import { openHighQueryCount } from './src/lib/monthlyAuditCrux.ts';
import { withTxLock, addColumnDone } from './dbTxQueue.js';

/**
 * Initialize SQLite database tables and indexes for the Monthly Audit Suite
 */
export function initMonthlyAuditDatabase(db) {
    db.serialize(() => {
        // Enable foreign keys
        db.run(`PRAGMA foreign_keys = ON;`);

        // 1. Master Monthly Audits Header
        db.run(`
            CREATE TABLE IF NOT EXISTS monthly_audits (
                id TEXT PRIMARY KEY,
                client_gstin TEXT NOT NULL,
                client_name TEXT NOT NULL,
                fy TEXT NOT NULL,
                month TEXT NOT NULL,
                auditor_name TEXT,
                team_members TEXT,
                audit_type TEXT DEFAULT 'Monthly Statutory Audit',
                turnover_inc_gst REAL DEFAULT 0,
                turnover_books REAL DEFAULT 0,
                turnover_gst REAL DEFAULT 0,
                turnover_variance REAL DEFAULT 0,
                audit_start_date TEXT,
                audit_end_date TEXT,
                status TEXT DEFAULT 'Draft',
                audit_status TEXT DEFAULT 'DRAFT',
                prepared_by TEXT,
                prepared_at INTEGER,
                reviewed_by TEXT,
                reviewed_at INTEGER,
                senior_review_notes TEXT,
                released_by TEXT,
                released_at INTEGER,
                release_channel TEXT,
                general_summary TEXT,
                metadata TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                UNIQUE(client_gstin, fy, month)
            );
        `);

        // 2. Audit Checklists Table
        db.run(`
            CREATE TABLE IF NOT EXISTS audit_checklists (
                id TEXT PRIMARY KEY,
                audit_id TEXT NOT NULL,
                section_key TEXT NOT NULL,
                item_key TEXT NOT NULL,
                item_title TEXT NOT NULL,
                status TEXT DEFAULT 'Pending',
                sample_checked TEXT,
                remarks TEXT,
                amount_involved REAL DEFAULT 0,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (audit_id) REFERENCES monthly_audits(id) ON DELETE CASCADE
            );
        `);

        // 3. Current Year Observations Table
        db.run(`
            CREATE TABLE IF NOT EXISTS audit_observations (
                id TEXT PRIMARY KEY,
                audit_id TEXT NOT NULL,
                client_gstin TEXT NOT NULL,
                section_key TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                severity TEXT NOT NULL DEFAULT 'Medium',
                risk_category TEXT,
                financial_exposure REAL DEFAULT 0,
                voucher_ref TEXT,
                auditor_recommendation TEXT,
                management_response TEXT,
                status TEXT DEFAULT 'Open',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (audit_id) REFERENCES monthly_audits(id) ON DELETE CASCADE
            );
        `);

        // 4. Cross-Month Persistent Pending Points Table
        db.run(`
            CREATE TABLE IF NOT EXISTS audit_pending_points (
                id TEXT PRIMARY KEY,
                client_gstin TEXT NOT NULL,
                client_name TEXT NOT NULL,
                origin_audit_id TEXT NOT NULL,
                origin_fy TEXT NOT NULL,
                origin_month TEXT NOT NULL,
                point_title TEXT NOT NULL,
                point_description TEXT NOT NULL,
                category TEXT NOT NULL,
                severity TEXT NOT NULL DEFAULT 'Medium',
                status TEXT NOT NULL DEFAULT 'Pending',
                assigned_to TEXT,
                target_date TEXT,
                resolution_remarks TEXT,
                resolved_in_month TEXT,
                verified_by TEXT,
                created_at INTEGER NOT NULL,
                cleared_at INTEGER,
                updated_at INTEGER NOT NULL
            );
        `);

        // 5. Verification Data JSON Snapshot Cache Table
        db.run(`
            CREATE TABLE IF NOT EXISTS audit_verification_data (
                audit_id TEXT PRIMARY KEY,
                sales_reco_data TEXT,
                purchase_reco_data TEXT,
                cash_compliance_data TEXT,
                statutory_compliance_data TEXT,
                bank_loan_data TEXT,
                journal_reco_data TEXT,
                roc_loan_data TEXT,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (audit_id) REFERENCES monthly_audits(id) ON DELETE CASCADE
            );
        `);

        // 6. Voucher Sampling Working Papers Table (SA 530 Integration)
        db.run(`
            CREATE TABLE IF NOT EXISTS audit_voucher_samples (
                id TEXT PRIMARY KEY,
                audit_id TEXT NOT NULL,
                register_key TEXT NOT NULL,
                voucher_id TEXT,
                voucher_type TEXT,
                voucher_number TEXT,
                date TEXT,
                party_name TEXT,
                amount REAL DEFAULT 0,
                sampling_rule TEXT,
                stratum TEXT,
                status TEXT DEFAULT 'Pending',
                auditor_remarks TEXT,
                supporting_doc_ref TEXT,
                verified_by TEXT,
                verified_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (audit_id) REFERENCES monthly_audits(id) ON DELETE CASCADE
            );
        `);

        // 7. Dedicated Monthly Audit Clients Master Table (Separate from GST Clients)
        db.run(`
            CREATE TABLE IF NOT EXISTS monthly_audit_clients (
                id TEXT PRIMARY KEY,
                client_name TEXT NOT NULL,
                company_name TEXT NOT NULL,
                tally_company_name TEXT,
                tally_guid TEXT,
                gstin TEXT,
                pan TEXT,
                email TEXT,
                phone TEXT,
                address TEXT,
                state TEXT,
                financial_year TEXT,
                notes TEXT,
                is_active INTEGER DEFAULT 1,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
        `);

        // Full-year cash scan snapshot (Tally sync result), one row per client + FY
        db.run(`
            CREATE TABLE IF NOT EXISTS monthly_audit_cash_scans (
                client_gstin TEXT NOT NULL,
                fy TEXT NOT NULL,
                snapshot TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (client_gstin, fy)
            );
        `);

        // Migration safety for newly added columns if table already exists
        db.run(`ALTER TABLE monthly_audits ADD COLUMN vouching_registers TEXT;`, addColumnDone);
        db.run(`ALTER TABLE monthly_audits ADD COLUMN client_id TEXT;`, addColumnDone);
        db.run(`ALTER TABLE monthly_audits ADD COLUMN cloud_sync_pending INTEGER DEFAULT 0;`, addColumnDone);
        db.run(`ALTER TABLE audit_verification_data ADD COLUMN journal_reco_data TEXT;`, addColumnDone);
        db.run(`ALTER TABLE audit_verification_data ADD COLUMN roc_loan_data TEXT;`, addColumnDone);

        // Performance Indexes
        db.run(`CREATE INDEX IF NOT EXISTS idx_monthly_audit_clients_name ON monthly_audit_clients (client_name);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_monthly_audit_clients_gstin ON monthly_audit_clients (gstin);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_monthly_audit_clients_tally ON monthly_audit_clients (tally_company_name);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_monthly_audits_client ON monthly_audits (client_gstin, fy);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_monthly_audits_status ON monthly_audits (status);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_audit_checklists_audit_id ON audit_checklists (audit_id);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_audit_observations_audit_id ON audit_observations (audit_id);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_audit_observations_client ON audit_observations (client_gstin);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_pending_points_client ON audit_pending_points (client_gstin, status);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_pending_points_origin ON audit_pending_points (origin_audit_id);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_voucher_samples_audit ON audit_voucher_samples (audit_id, register_key);`);
        db.run(`CREATE INDEX IF NOT EXISTS idx_voucher_samples_status ON audit_voucher_samples (audit_id, status);`);
    });
}

/**
 * Express Route Handlers for Monthly Audit Suite
 */
export default function setupMonthlyAuditRoutes(app, db, defaultUserDataPath = '.', authenticateToken = null) {
    const hasAuth = typeof authenticateToken === 'function';
    const auth = hasAuth ? authenticateToken : ((req, res, next) => next());
    const isSeniorRequest = (req) => {
        if (!hasAuth) return true;
        const role = String(req.user?.role || '').toLowerCase();
        const designation = String(req.user?.designation || '').toLowerCase();
        return role === 'admin' || role.includes('senior') || role.includes('partner') || role.includes('manager') ||
            designation.includes('senior') || designation.includes('partner') || designation.includes('manager');
    };
    const requireSeniorRole = (req, res, next) => {
        if (!isSeniorRequest(req)) return res.status(403).json({ success: false, error: 'Senior Auditor or Admin role required' });
        next();
    };
    // One write at a time for this module: a transaction is never joined by another request on the shared connection
    let writeChain = Promise.resolve();
    const lockWrites = (req, res, next) => {
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
        let release;
        const gate = new Promise((r) => { release = r; });
        const previous = writeChain;
        writeChain = previous.then(() => gate);
        // A client that disconnects does not release the lock: the handler still runs to its commit.
        // The lock is released when the handler ends the response (res.end is called even on a closed socket).
        let done = false;
        const doneOnce = () => { if (!done) { done = true; release(); } };
        const originalEnd = res.end;
        res.end = function (...args) { doneOnce(); return originalEnd.apply(this, args); };
        setTimeout(doneOnce, 5 * 60 * 1000).unref();
        previous.then(() => next());
    };
    app.use('/api/monthly-audits', auth);
    app.use('/api/audit-pending-points', auth);
    app.use('/api/monthly-audit-clients', auth);
    app.use('/api/monthly-audit-cash-scans', auth);
    ['/api/monthly-audits', '/api/audit-pending-points', '/api/monthly-audit-clients', '/api/monthly-audit-cash-scans'].forEach((prefix) => app.use(prefix, lockWrites));

    // Ensure DB tables exist
    initMonthlyAuditDatabase(db);

    const safePathSegment = (str) => {
        if (!str) return 'UNKNOWN';
        return String(str).replace(/[<>:"/\\|?*]+/g, '_').trim();
    };

    // Helper to resolve client folder inside active monthly audit or returns storage directory
    function resolveMonthlyAuditFolder(clientName, gstin, fy, month, subFolder = 'Audit Working') {
        return new Promise((resolve) => {
            const cName = safePathSegment(clientName || 'Client');
            const cGstin = safePathSegment(gstin || 'GSTIN');
            const cFy = safePathSegment(fy || 'FY');
            const cMonth = safePathSegment(month || 'Month');
            const folderName = `${cName} - ${cGstin}`;

            db.get("SELECT value FROM app_config WHERE key = 'monthly_audit_path'", [], (err, row) => {
                let baseDir = null;
                if (!err && row && row.value) {
                    const candidate = path.resolve(String(row.value).trim().replace(/^["']|["']$/g, ''));
                    try {
                        if (!fs.existsSync(candidate)) fs.mkdirSync(candidate, { recursive: true });
                        baseDir = candidate;
                    } catch (e) {}
                }
                if (!baseDir) {
                    baseDir = path.resolve(defaultUserDataPath, 'monthly_audits');
                    try {
                        if (!fs.existsSync(baseDir)) fs.mkdirSync(baseDir, { recursive: true });
                    } catch (e) {}
                }
                try {
                    const target = path.join(baseDir, folderName, cFy, cMonth, subFolder);
                    if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
                    resolve(target);
                } catch (e) {
                    const fallback = path.resolve(defaultUserDataPath, 'gst_returns_data', folderName, cFy, cMonth, subFolder);
                    try {
                        if (!fs.existsSync(fallback)) fs.mkdirSync(fallback, { recursive: true });
                    } catch (fbErr) {}
                    resolve(fallback);
                }
            });
        });
    }

    // ─── 0. DEDICATED MONTHLY AUDIT CLIENTS MASTER (INDEPENDENT FROM GST) ──
    app.get('/api/monthly-audit-clients', (req, res) => {
        const query = `SELECT * FROM monthly_audit_clients WHERE is_active = 1 ORDER BY client_name COLLATE NOCASE ASC`;
        db.all(query, [], (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, clients: rows || [] });
        });
    });

    app.post('/api/monthly-audit-clients', (req, res) => {
        const {
            id,
            client_name,
            company_name,
            tally_company_name,
            tally_guid,
            gstin,
            pan,
            email,
            phone,
            address,
            state,
            financial_year,
            notes
        } = req.body || {};

        const effectiveName = String(company_name || client_name || tally_company_name || '').trim();
        if (!effectiveName) {
            return res.status(400).json({ success: false, error: 'Client or Company Name is required' });
        }

        const clientId = id || `audit_cli_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const now = Date.now();
        const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : '';
        const cleanPan = pan ? String(pan).trim().toUpperCase() : (cleanGstin.length === 15 ? cleanGstin.substring(2, 12) : '');

        const sql = `
            INSERT INTO monthly_audit_clients (
                id, client_name, company_name, tally_company_name, tally_guid,
                gstin, pan, email, phone, address, state, financial_year, notes, is_active,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                client_name = excluded.client_name,
                company_name = excluded.company_name,
                tally_company_name = excluded.tally_company_name,
                tally_guid = COALESCE(excluded.tally_guid, monthly_audit_clients.tally_guid),
                gstin = excluded.gstin,
                pan = excluded.pan,
                email = excluded.email,
                phone = excluded.phone,
                address = excluded.address,
                state = excluded.state,
                financial_year = excluded.financial_year,
                notes = excluded.notes,
                updated_at = excluded.updated_at
        `;

        db.run(sql, [
            clientId,
            effectiveName,
            company_name ? String(company_name).trim() : effectiveName,
            tally_company_name ? String(tally_company_name).trim() : effectiveName,
            tally_guid || null,
            cleanGstin,
            cleanPan,
            email ? String(email).trim() : null,
            phone ? String(phone).trim() : null,
            address ? String(address).trim() : null,
            state ? String(state).trim() : null,
            financial_year ? String(financial_year).trim() : null,
            notes ? String(notes).trim() : null,
            now,
            now
        ], function(err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            db.get(`SELECT * FROM monthly_audit_clients WHERE id = ?`, [clientId], (getErr, row) => {
                if (getErr) return res.status(500).json({ success: false, error: getErr.message });
                res.json({ success: true, client: row });
            });
        });
    });

    app.put('/api/monthly-audit-clients/:id', (req, res) => {
        const { id } = req.params;
        const {
            client_name,
            company_name,
            tally_company_name,
            tally_guid,
            gstin,
            pan,
            email,
            phone,
            address,
            state,
            financial_year,
            notes
        } = req.body || {};

        const effectiveName = String(company_name || client_name || tally_company_name || '').trim();
        if (!effectiveName) {
            return res.status(400).json({ success: false, error: 'Client or Company Name is required' });
        }
        const now = Date.now();
        const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : '';
        const cleanPan = pan ? String(pan).trim().toUpperCase() : (cleanGstin.length === 15 ? cleanGstin.substring(2, 12) : '');

        const sql = `
            UPDATE monthly_audit_clients SET
                client_name = ?,
                company_name = ?,
                tally_company_name = ?,
                tally_guid = COALESCE(?, tally_guid),
                gstin = ?,
                pan = ?,
                email = ?,
                phone = ?,
                address = ?,
                state = ?,
                financial_year = ?,
                notes = ?,
                updated_at = ?
            WHERE id = ?
        `;

        db.run(sql, [
            effectiveName,
            company_name ? String(company_name).trim() : effectiveName,
            tally_company_name ? String(tally_company_name).trim() : effectiveName,
            tally_guid || null,
            cleanGstin,
            cleanPan,
            email ? String(email).trim() : null,
            phone ? String(phone).trim() : null,
            address ? String(address).trim() : null,
            state ? String(state).trim() : null,
            financial_year ? String(financial_year).trim() : null,
            notes ? String(notes).trim() : null,
            now,
            id
        ], function(err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            db.get(`SELECT * FROM monthly_audit_clients WHERE id = ?`, [id], (getErr, row) => {
                if (getErr) return res.status(500).json({ success: false, error: getErr.message });
                res.json({ success: true, client: row });
            });
        });
    });

    app.delete('/api/monthly-audit-clients/:id', (req, res) => {
        const { id } = req.params;
        db.run(`DELETE FROM monthly_audit_clients WHERE id = ?`, [id], function(err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, deleted: this.changes });
        });
    });

    // One-click route to sync or import active Tally Company into monthly_audit_clients
    app.post('/api/monthly-audit-clients/sync-tally', (req, res) => {
        const { tally_company_name, gstin, address, state, financial_year, guid } = req.body || {};
        const coName = String(tally_company_name || '').trim();
        if (!coName) {
            return res.status(400).json({ success: false, error: 'Tally Company Name is required' });
        }
        const now = Date.now();
        const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : '';

        db.get(
            `SELECT * FROM monthly_audit_clients WHERE tally_company_name = ? OR company_name = ? OR client_name = ? ${cleanGstin ? 'OR gstin = ?' : ''}`,
            cleanGstin ? [coName, coName, coName, cleanGstin] : [coName, coName, coName],
            (findErr, existing) => {
                if (findErr) return res.status(500).json({ success: false, error: findErr.message });
                if (existing) {
                    db.run(
                        `UPDATE monthly_audit_clients SET 
                            tally_company_name = ?,
                            company_name = COALESCE(company_name, ?),
                            tally_guid = COALESCE(?, tally_guid),
                            gstin = CASE WHEN ? != '' THEN ? ELSE gstin END,
                            address = COALESCE(?, address),
                            state = COALESCE(?, state),
                            financial_year = COALESCE(?, financial_year),
                            updated_at = ?
                        WHERE id = ?`,
                        [coName, coName, guid || null, cleanGstin, cleanGstin, address || null, state || null, financial_year || null, now, existing.id],
                        function(upErr) {
                            if (upErr) return res.status(500).json({ success: false, error: upErr.message });
                            db.get(`SELECT * FROM monthly_audit_clients WHERE id = ?`, [existing.id], (gErr, updatedRow) => {
                                res.json({ success: true, client: updatedRow, isNew: false });
                            });
                        }
                    );
                } else {
                    const newId = `audit_cli_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                    db.run(
                        `INSERT INTO monthly_audit_clients (
                            id, client_name, company_name, tally_company_name, tally_guid,
                            gstin, pan, address, state, financial_year, is_active, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
                        [
                            newId,
                            coName,
                            coName,
                            coName,
                            guid || null,
                            cleanGstin,
                            cleanGstin.length === 15 ? cleanGstin.substring(2, 12) : null,
                            address || null,
                            state || null,
                            financial_year || null,
                            now,
                            now
                        ],
                        function(insErr) {
                            if (insErr) return res.status(500).json({ success: false, error: insErr.message });
                            db.get(`SELECT * FROM monthly_audit_clients WHERE id = ?`, [newId], (gErr, newRow) => {
                                res.json({ success: true, client: newRow, isNew: true });
                            });
                        }
                    );
                }
            }
        );
    });

    // ─── Full-year cash scan snapshot (replaces the saved scan for this client + FY) ───
    app.get('/api/monthly-audit-cash-scans', (req, res) => {
        const clientGstin = String(req.query.client_gstin || '').trim();
        const fy = String(req.query.fy || '').trim();
        if (!clientGstin || !fy) return res.status(400).json({ success: false, error: 'client_gstin and fy are required' });
        db.get(`SELECT snapshot, updated_at FROM monthly_audit_cash_scans WHERE client_gstin = ? AND fy = ?`, [clientGstin, fy], (err, row) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            let snapshot = null;
            try {
                snapshot = row ? JSON.parse(row.snapshot) : null;
            } catch (parseErr) {
                // A damaged snapshot must not look like "no snapshot", or the next save would replace it
                return res.status(500).json({ success: false, error: 'Stored cash scan snapshot is damaged' });
            }
            res.json({ success: true, snapshot, updatedAt: row?.updated_at ?? null });
        });
    });

    app.post('/api/monthly-audit-cash-scans', (req, res) => {
        const { client_gstin, fy, snapshot } = req.body || {};
        if (!client_gstin || !fy || !snapshot || !Array.isArray(snapshot.observations)) {
            return res.status(400).json({ success: false, error: 'client_gstin, fy and snapshot.observations are required' });
        }
        db.run(
            `INSERT INTO monthly_audit_cash_scans (client_gstin, fy, snapshot, updated_at) VALUES (?, ?, ?, ?)
             ON CONFLICT(client_gstin, fy) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at`,
            [String(client_gstin).trim(), String(fy).trim(), JSON.stringify(snapshot), Date.now()],
            function (err) {
                if (err) return res.status(500).json({ success: false, error: err.message });
                res.json({ success: true, message: 'Cash scan saved' });
            }
        );
    });

    // ─── 1. GET ALL MONTHLY AUDITS (FILTER BY GSTIN & FY & MONTH) ─────────
    app.get('/api/monthly-audits', (req, res) => {
        const gstin = req.query.gstin || req.query.client_gstin || req.query.clientGstin;
        const clientId = req.query.client_id || req.query.clientId;
        const fy = req.query.fy;
        const month = req.query.month;
        let query = `SELECT * FROM monthly_audits WHERE 1=1`;
        const params = [];

        if (clientId && gstin) {
            query += ` AND (client_gstin = ? OR client_id = ?)`;
            params.push(gstin, clientId);
        } else if (gstin) {
            query += ` AND (client_gstin = ? OR client_id = ?)`;
            params.push(gstin, gstin);
        } else if (clientId) {
            query += ` AND (client_id = ? OR client_gstin = ?)`;
            params.push(clientId, clientId);
        }
        if (fy) {
            query += ` AND fy = ?`;
            params.push(fy);
        }
        if (month) {
            query += ` AND month = ?`;
            params.push(month);
        }
        query += ` ORDER BY fy DESC, month ASC`;

        db.all(query, params, (err, rows) => {
            if (err) {
                return res.status(500).json({ success: false, error: err.message });
            }
            res.json({ success: true, audits: rows || [] });
        });
    });

    // ─── 1.1 GET CONFIGURED CA FIRM NAME / OFFICE DETAILS ──────────────────
    app.get('/api/monthly-audits/firm-info', (req, res) => {
        db.get("SELECT value FROM app_config WHERE key = 'office_id'", [], (err, row) => {
            const rawOffice = row && row.value ? String(row.value).trim() : '';
            const formattedOffice = rawOffice ? rawOffice.replace(/_/g, ' ').trim() : '';
            res.json({
                success: true,
                officeId: rawOffice,
                firmName: formattedOffice
            });
        });
    });

    // ─── 2. GET FULL MONTHLY AUDIT BUNDLE BY ID ────────────────────────────
    // Approvals whose Firebase copy is not confirmed yet; the suite retries these
    app.get('/api/monthly-audits/cloud-sync-pending', (req, res) => {
        const clientGstin = String(req.query.client_gstin || '').trim();
        const fy = String(req.query.fy || '').trim();
        if (!clientGstin || !fy) return res.status(400).json({ success: false, error: 'client_gstin and fy are required' });
        db.all(
            `SELECT id, client_gstin, fy, month, reviewed_by, senior_review_notes FROM monthly_audits WHERE client_gstin = ? AND fy = ? AND audit_status = 'APPROVED' AND cloud_sync_pending = 1`,
            [clientGstin, fy],
            (err, rows) => {
                if (err) return res.status(500).json({ success: false, error: err.message });
                res.json({ success: true, pending: rows || [] });
            }
        );
    });

    app.get('/api/monthly-audits/:id', (req, res) => {
        const { id } = req.params;

        db.get(`SELECT * FROM monthly_audits WHERE id = ?`, [id], (err, audit) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            if (!audit) return res.status(404).json({ success: false, error: 'Audit not found' });

            // Fetch checklists
            db.all(`SELECT * FROM audit_checklists WHERE audit_id = ? ORDER BY section_key, item_key`, [id], (errCheck, checklists) => {
                if (errCheck) return res.status(500).json({ success: false, error: errCheck.message });

                // Fetch observations
                db.all(`SELECT * FROM audit_observations WHERE audit_id = ? ORDER BY created_at DESC`, [id], (errObs, observations) => {
                    if (errObs) return res.status(500).json({ success: false, error: errObs.message });

                    // Fetch verification snapshot
                    db.get(`SELECT * FROM audit_verification_data WHERE audit_id = ?`, [id], (errData, vData) => {
                        if (errData) return res.status(500).json({ success: false, error: errData.message });

                        // Fetch voucher samples
                        db.all(`SELECT * FROM audit_voucher_samples WHERE audit_id = ? ORDER BY date DESC, amount DESC`, [id], (errSamp, samples) => {
                            if (errSamp) return res.status(500).json({ success: false, error: errSamp.message });

                            res.json({
                                success: true,
                                audit,
                                checklists: checklists || [],
                                observations: observations || [],
                                voucherSamples: samples || [],
                                verificationData: vData || null
                            });
                        });
                    });
                });
            });
        });
    });

    // ─── 3. UPSERT MONTHLY AUDIT HEADER ────────────────────────────────────
    const dbRun = (sql, params = []) => new Promise((resolve, reject) => {
        db.run(sql, params, function (err) { if (err) reject(err); else resolve(this); });
    });
    const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
    });
    // A row id is chosen by the client, so it must not point at a row that belongs to another audit
    const ownedByOtherAudit = (table, rowId, auditId) => {
        return dbGet(`SELECT audit_id FROM ${table} WHERE id = ?`, [rowId]).then((row) => {
            if (row && row.audit_id !== auditId) {
                const e = new Error(`Row ${rowId} belongs to another audit`);
                e.statusCode = 409;
                throw e;
            }
        });
    };
    // Runs work inside one transaction: everything commits together, or nothing does
    // Takes the connection's transaction turn first, so no other request's writes land inside this one
    const txn = (work) => withTxLock(db, async () => {
        await dbRun('BEGIN IMMEDIATE');
        try {
            const out = await work();
            await dbRun('COMMIT');
            return out;
        } catch (err) {
            await dbRun('ROLLBACK').catch(() => {});
            throw err;
        }
    });

    // Sign-off states can be entered or left only by a senior
    const SENIOR_ONLY_STATUSES = ['APPROVED', 'RELEASED', 'REVISION_REQUESTED'];
    const signOffAllowed = (req, b) => new Promise((resolve, reject) => {
        const client_gstin = b.client_gstin || b.clientGstin;
        const fy = b.fy;
        const month = b.month;
        const next = String(b.audit_status || b.auditStatus || 'DRAFT');
        if (!client_gstin || !fy || !month) return resolve(true);
        db.get(
            `SELECT audit_status FROM monthly_audits WHERE client_gstin = ? AND fy = ? AND month = ?`,
            [client_gstin, fy, month],
            (err, existing) => {
                if (err) return reject(err);
                const before = existing ? String(existing.audit_status || '') : '';
                const touches = next !== before && (SENIOR_ONLY_STATUSES.includes(next) || SENIOR_ONLY_STATUSES.includes(before));
                resolve(!(touches && !isSeniorRequest(req)));
            }
        );
    });

    const writeChecklists = async (auditId, items) => {
        const now = Date.now();
        for (const item of items) {
            const sectionKey = item.section_key || item.sectionKey || 'general';
            const itemKey = item.item_key || item.itemKey || 'item';
            const itemTitle = item.item_title || item.itemTitle || 'Checklist Item';
            const amountInvolved = item.amount_involved ?? item.amountInvolved ?? 0;
            const sampleChecked = item.sample_checked ?? item.sampleChecked ?? '';
            const itemId = item.id || `${auditId}_${sectionKey}_${itemKey}`;
            await ownedByOtherAudit('audit_checklists', itemId, auditId);
            await dbRun(`
                INSERT INTO audit_checklists (
                    id, audit_id, section_key, item_key, item_title, status,
                    sample_checked, remarks, amount_involved, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status,
                    sample_checked = excluded.sample_checked,
                    remarks = excluded.remarks,
                    amount_involved = excluded.amount_involved,
                    updated_at = excluded.updated_at
            `, [itemId, auditId, sectionKey, itemKey, itemTitle, item.status || 'Pending', sampleChecked, item.remarks || '', amountInvolved, now]);
        }
        return items.length;
    };

    const writeSamples = async (auditId, samples, opts = {}) => {
        const now = Date.now();
        if (opts.replaceAll) {
            await dbRun(`DELETE FROM audit_voucher_samples WHERE audit_id = ?`, [auditId]);
        } else if (opts.registerKey) {
            await dbRun(`DELETE FROM audit_voucher_samples WHERE audit_id = ? AND register_key = ?`, [auditId, opts.registerKey]);
        }
        for (const s of samples) {
            const sampleId = s.id || `samp_${auditId}_${s.register_key || s.registerKey}_${s.voucher_number || s.voucherNumber || Math.random().toString(36).substring(2, 7)}`;
            await ownedByOtherAudit('audit_voucher_samples', sampleId, auditId);
            await dbRun(`
                INSERT INTO audit_voucher_samples (
                    id, audit_id, register_key, voucher_id, voucher_type, voucher_number,
                    date, party_name, amount, sampling_rule, stratum, status,
                    auditor_remarks, supporting_doc_ref, verified_by, verified_at,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status,
                    auditor_remarks = excluded.auditor_remarks,
                    supporting_doc_ref = excluded.supporting_doc_ref,
                    verified_by = excluded.verified_by,
                    verified_at = excluded.verified_at,
                    updated_at = excluded.updated_at
            `, [
                sampleId, auditId,
                s.register_key || s.registerKey || 'general',
                s.voucher_id || s.voucherId || null,
                s.voucher_type || s.voucherType || '',
                s.voucher_number || s.voucherNumber || '',
                s.date || '',
                s.party_name || s.partyName || '',
                Number(s.amount) || 0,
                s.sampling_rule || s.samplingRule || '',
                s.stratum || null,
                s.status || 'Pending',
                s.auditor_remarks || s.auditorRemarks || '',
                s.supporting_doc_ref || s.supportingDocRef || '',
                s.verified_by || s.verifiedBy || null,
                s.verified_at || s.verifiedAt || null,
                s.created_at || s.createdAt || now,
                now
            ]);
        }
        return samples.length;
    };

    const writeVerification = (id, b) => {
        const sales_reco_data = b.sales_reco_data || b.sales;
        const purchase_reco_data = b.purchase_reco_data || b.purchase;
        const cash_compliance_data = b.cash_compliance_data || b.cashCompliance;
        const statutory_compliance_data = b.statutory_compliance_data || b.labor;
        const bank_loan_data = b.bank_loan_data || b.bankLoans;
        const journal_reco_data = b.journal_reco_data || b.journal;
        const roc_loan_data = b.roc_loan_data || b.rocLoans;
        const now = Date.now();
        const j = (v) => (typeof v === 'object' ? JSON.stringify(v) : (v || null));
        return dbRun(`
            INSERT INTO audit_verification_data (
                audit_id, sales_reco_data, purchase_reco_data, cash_compliance_data,
                statutory_compliance_data, bank_loan_data, journal_reco_data, roc_loan_data, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(audit_id) DO UPDATE SET
                sales_reco_data = COALESCE(excluded.sales_reco_data, audit_verification_data.sales_reco_data),
                purchase_reco_data = COALESCE(excluded.purchase_reco_data, audit_verification_data.purchase_reco_data),
                cash_compliance_data = COALESCE(excluded.cash_compliance_data, audit_verification_data.cash_compliance_data),
                statutory_compliance_data = COALESCE(excluded.statutory_compliance_data, audit_verification_data.statutory_compliance_data),
                bank_loan_data = COALESCE(excluded.bank_loan_data, audit_verification_data.bank_loan_data),
                journal_reco_data = COALESCE(excluded.journal_reco_data, audit_verification_data.journal_reco_data),
                roc_loan_data = COALESCE(excluded.roc_loan_data, audit_verification_data.roc_loan_data),
                updated_at = excluded.updated_at
        `, [id, j(sales_reco_data), j(purchase_reco_data), j(cash_compliance_data), j(statutory_compliance_data), j(bank_loan_data), j(journal_reco_data), j(roc_loan_data), now]);
    };

    app.post('/api/monthly-audits', (req, res) => {
        signOffAllowed(req, req.body || {})
            .then((ok) => (ok ? saveAuditHeader(req, res) : res.status(403).json({ success: false, error: 'Only a Senior CA Partner can change the sign-off status' })))
            .catch((err) => res.status(500).json({ success: false, error: err.message }));
    });

    // One call for the whole working paper: header, checklists, samples and verification commit together or not at all
    app.post('/api/monthly-audits/:id/save-working-paper', (req, res) => {
        const body = req.body || {};
        const header = { ...(body.header || {}) };
        if (header.id && String(header.id) !== String(req.params.id)) {
            return res.status(400).json({ success: false, error: 'The audit id in the URL and in the body must match' });
        }
        header.id = req.params.id;
        signOffAllowed(req, header)
            .then((ok) => {
                if (!ok) return res.status(403).json({ success: false, error: 'Only a Senior CA Partner can change the sign-off status' });
                return txn(async () => {
                    const auditId = await writeHeader(header);
                    await writeChecklists(auditId, Array.isArray(body.checklists) ? body.checklists : []);
                    if (Array.isArray(body.samples) && body.samples.length) await writeSamples(auditId, body.samples);
                    await writeVerification(auditId, body.verification || {});
                    return auditId;
                }).then((auditId) => res.json({ success: true, id: auditId, message: 'Working paper saved' }));
            })
            .catch((err) => { if (!res.headersSent) res.status(err.statusCode || 500).json({ success: false, error: err.message }); });
    });

    const writeHeader = (b) => {
        const client_gstin = b.client_gstin || b.clientGstin;
        const client_name = b.client_name || b.clientName || 'Client';
        const fy = b.fy;
        const month = b.month;
        const id = b.id;
        const auditor_name = b.auditor_name || b.auditorName;
        const team_members = b.team_members || b.teamMembers;
        const audit_type = b.audit_type || b.auditType || 'Monthly Statutory Audit';
        const turnover_inc_gst = b.turnover_inc_gst ?? b.turnoverIncGst ?? 0;
        const turnover_books = b.turnover_books ?? b.turnoverBooks ?? 0;
        const turnover_gst = b.turnover_gst ?? b.turnoverGst ?? 0;
        const turnover_variance = b.turnover_variance ?? b.turnoverVariance ?? 0;
        const audit_start_date = b.audit_start_date || b.auditStartDate || null;
        const audit_end_date = b.audit_end_date || b.auditEndDate || null;
        const status = b.status || 'Draft';
        const audit_status = b.audit_status || b.auditStatus || 'DRAFT';
        const prepared_by = b.prepared_by || b.preparedBy || null;
        const reviewed_by = null; // only the senior-review route sets this
        const senior_review_notes = null; // only the senior-review route sets this
        const release_channel = null; // only the release route sets this
        const general_summary = b.general_summary || b.generalSummary || '';
        const metadata = b.metadata;
        const vouching_registers = b.vouching_registers || b.vouchingRegisters;

        if (!client_gstin || !fy || !month) {
            return res.status(400).json({ success: false, error: 'client_gstin, fy, and month are required' });
        }

        const now = Date.now();
        const auditId = id || `audit_${client_gstin}_${fy}_${month}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        const teamStr = Array.isArray(team_members) ? JSON.stringify(team_members) : (team_members || '[]');
        const metaStr = typeof metadata === 'object' ? JSON.stringify(metadata) : (metadata || '{}');
        const regStr = vouching_registers ? (typeof vouching_registers === 'object' ? JSON.stringify(vouching_registers) : vouching_registers) : null;

        const sql = `
            INSERT INTO monthly_audits (
                id, client_gstin, client_name, fy, month, auditor_name, team_members,
                audit_type, turnover_inc_gst, turnover_books, turnover_gst, turnover_variance,
                audit_start_date, audit_end_date, status, audit_status, prepared_by,
                prepared_at, reviewed_by, senior_review_notes, release_channel, general_summary,
                metadata, vouching_registers, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(client_gstin, fy, month) DO UPDATE SET
                client_name = excluded.client_name,
                auditor_name = COALESCE(excluded.auditor_name, monthly_audits.auditor_name),
                team_members = excluded.team_members,
                audit_type = excluded.audit_type,
                turnover_inc_gst = excluded.turnover_inc_gst,
                turnover_books = excluded.turnover_books,
                turnover_gst = excluded.turnover_gst,
                turnover_variance = excluded.turnover_variance,
                audit_start_date = excluded.audit_start_date,
                audit_end_date = excluded.audit_end_date,
                status = COALESCE(excluded.status, monthly_audits.status),
                audit_status = COALESCE(excluded.audit_status, monthly_audits.audit_status),
                prepared_by = COALESCE(excluded.prepared_by, monthly_audits.prepared_by),
                reviewed_by = COALESCE(excluded.reviewed_by, monthly_audits.reviewed_by),
                senior_review_notes = COALESCE(excluded.senior_review_notes, monthly_audits.senior_review_notes),
                release_channel = COALESCE(excluded.release_channel, monthly_audits.release_channel),
                general_summary = excluded.general_summary,
                metadata = excluded.metadata,
                vouching_registers = COALESCE(excluded.vouching_registers, monthly_audits.vouching_registers),
                updated_at = excluded.updated_at
        `;


        return dbRun(sql, [
            auditId,
            client_gstin,
            client_name,
            fy,
            month,
            auditor_name || null,
            teamStr,
            audit_type,
            turnover_inc_gst,
            turnover_books,
            turnover_gst,
            turnover_variance,
            audit_start_date,
            audit_end_date,
            status,
            audit_status,
            prepared_by,
            prepared_by ? now : null,
            reviewed_by,
            senior_review_notes,
            release_channel,
            general_summary,
            metaStr,
            regStr,
            now,
            now

        ]).then(() => auditId);
    };

    const saveAuditHeader = (req, res) => {
        writeHeader(req.body || {})
            .then((id) => res.json({ success: true, id, message: 'Monthly audit saved successfully' }))
            .catch((err) => res.status(500).json({ success: false, error: err.message }));
    };
    // Records whether the cloud copy of an approval is still to be confirmed (senior only)
    // Website data file (shared bundle format: finpulse-web/src/lib/webApi/bundle.ts). One transaction; each table's
    // rows upsert on its natural key (BUNDLE_KEYS); columns the bundle does not carry keep their stored values;
    // tables outside the list are ignored. Importing the same file twice leaves the same rows.
    const BUNDLE_KEYS = {
        monthly_audits: ['id'],
        audit_checklists: ['id'],
        audit_observations: ['id'],
        audit_pending_points: ['id'],
        audit_verification_data: ['audit_id'],
        audit_voucher_samples: ['id'],
        monthly_audit_clients: ['id'],
        monthly_audit_cash_scans: ['client_gstin', 'fy'],
    };
    const BUNDLE_TABLES = Object.keys(BUNDLE_KEYS);
    const dbAll = (sql, params = []) => new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });
    app.post('/api/monthly-audits/import-bundle', async (req, res) => {
        const b = req.body || {};
        if (b.format !== 'finpulse-monthly-audit') return res.status(400).json({ success: false, error: 'Not a FinPulse Monthly Audit data file (wrong format).' });
        if (typeof b.version !== 'number' || b.version > 1) return res.status(400).json({ success: false, error: `Unsupported data file version ${String(b.version)}. Update the app to open it.` });
        try {
            const counts = await txn(async () => {
            const counts = {};
            for (const table of BUNDLE_TABLES) {
                const rows = Array.isArray(b.tables?.[table]) ? b.tables[table] : null;
                if (!rows) continue;
                const cols = (await dbAll(`PRAGMA table_info(${table})`)).map((c) => c.name);
                const pk = BUNDLE_KEYS[table];
                let n = 0;
                for (const row of rows) {
                    const keys = Object.keys(row).filter((k) => cols.includes(k));
                    if (!pk.every((k) => keys.includes(k))) continue;
                    const values = keys.map((k) => (row[k] !== null && typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k]));
                    const updates = keys.filter((k) => !pk.includes(k));
                    const onConflict = updates.length
                        ? `DO UPDATE SET ${updates.map((k) => `${k} = excluded.${k}`).join(', ')}`
                        : 'DO NOTHING';
                    await dbRun(
                        `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) ON CONFLICT(${pk.join(',')}) ${onConflict}`,
                        values
                    );
                    n++;
                }
                counts[table] = n;
            }
            return counts;
            });
            res.json({ success: true, counts });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.post('/api/monthly-audits/:id/cloud-sync-state', requireSeniorRole, (req, res) => {
        const pending = req.body && req.body.pending ? 1 : 0;
        db.run(
            `UPDATE monthly_audits SET cloud_sync_pending = ?, updated_at = ? WHERE id = ?`,
            [pending, Date.now(), req.params.id],
            function (err) {
                if (err) return res.status(500).json({ success: false, error: err.message });
                if (this.changes === 0) return res.status(404).json({ success: false, error: 'Audit not found' });
                res.json({ success: true, pending: !!pending });
            }
        );
    });

    // ─── 4. SUBMIT DRAFT FOR SENIOR REVIEW (JUNIOR ACTION WITH SENIOR SELECTION) ───
    app.post('/api/monthly-audits/:id/submit-review', (req, res) => {
        const { id } = req.params;
        const preparedBy = req.body.preparedBy || req.body.prepared_by;
        const reviewedBy = req.body.reviewedBy || req.body.reviewed_by;
        const notes = req.body.notes || req.body.general_summary;
        const clientGstin = req.body.clientGstin || req.body.client_gstin;
        const fy = req.body.fy;
        const month = req.body.month;
        const now = Date.now();

        const altId1 = id.startsWith('audit_') ? id.replace('audit_', '') : `audit_${id}`;
        const altId2 = `AUD_${id.replace(/[^a-zA-Z0-9]/g, '')}`;

        const sql = `
            UPDATE monthly_audits SET
                audit_status = 'SUBMITTED_FOR_REVIEW',
                status = 'Under Review',
                prepared_by = COALESCE(?, prepared_by),
                reviewed_by = COALESCE(?, reviewed_by),
                prepared_at = ?,
                general_summary = CASE WHEN ? THEN ? ELSE general_summary END,
                updated_at = ?
            WHERE id = ? OR id = ? OR id = ? OR (client_gstin = ? AND fy = ? AND month = ?)
        `;

        db.run(sql, [
            preparedBy || null, reviewedBy || null, now, notes ? 1 : 0, notes || '', now,
            id, altId1, altId2, clientGstin || '', fy || '', month || ''
        ], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({
                success: true,
                message: 'Audit submitted for senior review successfully',
                audit_status: 'SUBMITTED_FOR_REVIEW',
                reviewed_by: reviewedBy
            });
        });
    });

    // ─── 5. SENIOR REVIEW & SIGN-OFF (SENIOR ACTION) ────────────────────────
    app.post('/api/monthly-audits/:id/senior-review', requireSeniorRole, (req, res) => {
        const { id } = req.params;
        const action = req.body.action; // 'APPROVE' | 'REQUEST_REVISION' | 'REVISE'
        const reviewedBy = req.user?.username || 'Senior CA';
        const reviewNotes = req.body.reviewNotes || req.body.seniorReviewNotes || req.body.senior_review_notes;
        const clientGstin = req.body.clientGstin || req.body.client_gstin;
        const fy = req.body.fy;
        const month = req.body.month;
        const now = Date.now();

        const isApprove = action === 'APPROVE';
        const isRevise = action === 'REQUEST_REVISION' || action === 'REVISE';

        if (!isApprove && !isRevise) {
            return res.status(400).json({ success: false, error: 'action must be APPROVE or REQUEST_REVISION' });
        }

        const newAuditStatus = isApprove ? 'APPROVED' : 'REVISION_REQUESTED';
        const newStatus = isApprove ? 'Completed' : 'Draft';

        const altId1 = id.startsWith('audit_') ? id.replace('audit_', '') : `audit_${id}`;
        const altId2 = `AUD_${id.replace(/[^a-zA-Z0-9]/g, '')}`;

        const sql = `
            UPDATE monthly_audits SET
                audit_status = ?,
                status = ?,
                reviewed_by = COALESCE(?, reviewed_by),
                reviewed_at = ?,
                senior_review_notes = COALESCE(?, senior_review_notes),
                updated_at = ?
            WHERE id = ? OR id = ? OR id = ? OR (client_gstin = ? AND fy = ? AND month = ?)
        `;

        db.run(sql, [
            newAuditStatus, newStatus, reviewedBy || null, now, reviewNotes || null, now,
            id, altId1, altId2, clientGstin || '', fy || '', month || ''
        ], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, audit_status: newAuditStatus, message: isApprove ? 'Audit approved and signed off' : 'Revision requested from junior' });
        });
    });

    // ─── 6. RELEASE REPORT TO CLIENT ───────────────────────────────────────
    app.post('/api/monthly-audits/:id/release-client', requireSeniorRole, (req, res) => {
        const { id } = req.params;
        const { channel, workbookBase64, filename, clientName, gstin, fy, month } = req.body;
        const releasedBy = req.user?.username || 'Senior CA';
        const now = Date.now();

        const altId1 = id.startsWith('audit_') ? id.replace('audit_', '') : `audit_${id}`;
        const altId2 = `AUD_${id.replace(/[^a-zA-Z0-9]/g, '')}`;

        db.get(`SELECT * FROM monthly_audits WHERE id = ? OR id = ? OR id = ? OR (client_gstin = ? AND fy = ? AND month = ?)`, [
            id, altId1, altId2, gstin || '', fy || '', month || ''
        ], async (err, audit) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            if (!audit) return res.status(404).json({ success: false, error: 'Audit not found' });

            if (audit.audit_status !== 'APPROVED') {
                return res.status(400).json({ success: false, error: 'Audit must be APPROVED before release to client' });
            }

            // Server-side guard: read the stored verification, so a browser cannot skip the check
            const highOpen = await new Promise((resolve, reject) => db.get(
                `SELECT cash_compliance_data FROM audit_verification_data WHERE audit_id = ?`, [audit.id],
                (vErr, row) => {
                    if (vErr) return reject(vErr);
                    if (!row) return resolve(-1); // no saved verification: fail closed
                    try { resolve(openHighQueryCount({ cashCompliance: JSON.parse(row?.cash_compliance_data || '{}') })); } catch (e) { reject(e); }
                }
            )).catch((vErr) => { res.status(500).json({ success: false, error: vErr.message }); return null; });
            if (highOpen === null) return;
            if (highOpen === -1) {
                return res.status(409).json({ success: false, error: 'Release blocked: verification data not saved' });
            }
            if (highOpen > 0) {
                return res.status(409).json({ success: false, error: `Release blocked: ${highOpen} High query(ies) open` });
            }

            let savedPath = null;
            if (workbookBase64 && filename) {
                try {
                    const targetDir = await resolveMonthlyAuditFolder(clientName || audit.client_name, gstin || audit.client_gstin, fy || audit.fy, month || audit.month, 'Released to Client');
                    const safeFile = safePathSegment(filename);
                    const fullFilePath = path.join(targetDir, safeFile);
                    fs.writeFileSync(fullFilePath, Buffer.from(workbookBase64, 'base64'));
                    savedPath = fullFilePath;

                    if (req.body.pdfBase64 && req.body.pdfFilename) {
                        const safePdfFile = safePathSegment(req.body.pdfFilename);
                        const fullPdfPath = path.join(targetDir, safePdfFile);
                        fs.writeFileSync(fullPdfPath, Buffer.from(req.body.pdfBase64, 'base64'));
                    }
                } catch (writeErr) {
                    console.error('[Monthly Audit API] Error writing released workbook:', writeErr);
                }
            }

            const sql = `
                UPDATE monthly_audits SET
                    audit_status = 'RELEASED',
                    released_by = COALESCE(?, released_by),
                    released_at = ?,
                    release_channel = ?,
                    updated_at = ?
                WHERE id = ?
            `;

            // Same row the guard checked
            db.run(sql, [
                releasedBy || 'Auditor', now, channel || 'DIRECTORY', now,
                audit.id
            ], function (updateErr) {
                if (updateErr) return res.status(500).json({ success: false, error: updateErr.message });
                res.json({
                    success: true,
                    audit_status: 'RELEASED',
                    savedPath,
                    message: 'Report successfully released to client'
                });
            });
        });
    });

    // ─── 7. BATCH UPSERT CHECKLIST ITEMS ───────────────────────────────────
    app.post('/api/monthly-audits/:id/checklists/batch', (req, res) => {
        const { items } = req.body;
        if (!Array.isArray(items)) return res.status(400).json({ success: false, error: 'items must be an array' });
        txn(() => writeChecklists(req.params.id, items))
            .then((count) => res.json({ success: true, count, message: 'Checklists updated successfully' }))
            .catch((err) => res.status(err.statusCode || 500).json({ success: false, error: err.message }));
    });

    // ─── 8. UPSERT SINGLE OBSERVATION ──────────────────────────────────────
    app.post('/api/monthly-audits/:id/observations', (req, res) => {
        const { id } = req.params;
        const b = req.body || {};
        const title = b.title;

        if (!title) {
            return res.status(400).json({ success: false, error: 'title is required' });
        }

        const observationId = b.obsId || b.id || `obs_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const client_gstin = b.client_gstin || b.clientGstin || '';
        const section_key = b.section_key || b.sectionKey || 'general';
        const description = b.description || '';
        const severity = b.severity || 'Medium';
        const risk_category = b.risk_category || b.riskCategory || 'Internal Controls';
        const financial_exposure = b.financial_exposure ?? b.financialExposure ?? 0;
        const voucher_ref = b.voucher_ref || b.voucherRef || '';
        const auditor_recommendation = b.auditor_recommendation || b.auditorRecommendation || '';
        const management_response = b.management_response || b.managementResponse || '';
        const status = b.status || 'Open';
        const now = Date.now();

        const sql = `
            INSERT INTO audit_observations (
                id, audit_id, client_gstin, section_key, title, description,
                severity, risk_category, financial_exposure, voucher_ref,
                auditor_recommendation, management_response, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                description = excluded.description,
                severity = excluded.severity,
                risk_category = excluded.risk_category,
                financial_exposure = excluded.financial_exposure,
                voucher_ref = excluded.voucher_ref,
                auditor_recommendation = excluded.auditor_recommendation,
                management_response = excluded.management_response,
                status = excluded.status,
                updated_at = excluded.updated_at
        `;

        db.run(sql, [
            observationId,
            id,
            client_gstin,
            section_key,
            title,
            description,
            severity,
            risk_category,
            financial_exposure,
            voucher_ref,
            auditor_recommendation,
            management_response,
            status,
            now,
            now
        ], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, id: observationId, message: 'Observation saved' });
        });
    });

    // ─── 9. DELETE OBSERVATION ─────────────────────────────────────────────
    app.delete('/api/monthly-audits/:id/observations/:obsId', (req, res) => {
        const { id, obsId } = req.params;
        db.run(`DELETE FROM audit_observations WHERE id = ? AND audit_id = ?`, [obsId, id], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, message: 'Observation deleted' });
        });
    });

    // ─── 9.1 GET VOUCHER SAMPLES FOR AUDIT ─────────────────────────────────
    app.get('/api/monthly-audits/:id/samples', (req, res) => {
        const { id } = req.params;
        const registerKey = req.query.register_key || req.query.registerKey;
        let query = `SELECT * FROM audit_voucher_samples WHERE audit_id = ?`;
        const params = [id];
        if (registerKey) {
            query += ` AND register_key = ?`;
            params.push(registerKey);
        }
        query += ` ORDER BY date DESC, amount DESC`;
        db.all(query, params, (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, samples: rows || [] });
        });
    });

    // ─── 9.2 BATCH UPSERT VOUCHER SAMPLES ──────────────────────────────────
    app.post('/api/monthly-audits/:id/samples/batch', (req, res) => {
        const { samples, registerKey, replaceAll } = req.body;
        if (!Array.isArray(samples)) return res.status(400).json({ success: false, error: 'samples must be an array' });
        txn(() => writeSamples(req.params.id, samples, { registerKey, replaceAll }))
            .then((count) => res.json({ success: true, count, message: 'Voucher samples saved successfully' }))
            .catch((err) => res.status(err.statusCode || 500).json({ success: false, error: err.message }));
    });

    // ─── 9.3 UPDATE SINGLE VOUCHER SAMPLE STATUS & REMARKS ─────────────────
    app.patch('/api/monthly-audits/:id/samples/:sampleId', (req, res) => {
        const { id, sampleId } = req.params;
        const b = req.body || {};
        const status = b.status;
        const auditor_remarks = b.auditor_remarks ?? b.auditorRemarks;
        const supporting_doc_ref = b.supporting_doc_ref ?? b.supportingDocRef;
        const verified_by = b.verified_by ?? b.verifiedBy;
        const now = Date.now();
        const verified_at = status === 'Verified' ? now : null;

        const sql = `
            UPDATE audit_voucher_samples SET
                status = COALESCE(?, status),
                auditor_remarks = COALESCE(?, auditor_remarks),
                supporting_doc_ref = COALESCE(?, supporting_doc_ref),
                verified_by = COALESCE(?, verified_by),
                verified_at = CASE WHEN ? = 'Verified' THEN ? ELSE verified_at END,
                updated_at = ?
            WHERE id = ? AND audit_id = ?
        `;

        db.run(sql, [
            status || null,
            auditor_remarks !== undefined ? auditor_remarks : null,
            supporting_doc_ref !== undefined ? supporting_doc_ref : null,
            verified_by || null,
            status || null,
            verified_at,
            now,
            sampleId,
            id
        ], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            if (this.changes === 0) return res.status(404).json({ success: false, error: 'Sample voucher not found' });
            res.json({ success: true, message: 'Sample voucher updated successfully' });
        });
    });

    // ─── 9.4 DELETE SINGLE VOUCHER SAMPLE ──────────────────────────────────
    app.delete('/api/monthly-audits/:id/samples/:sampleId', (req, res) => {
        const { id, sampleId } = req.params;
        db.run(`DELETE FROM audit_voucher_samples WHERE id = ? AND audit_id = ?`, [sampleId, id], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, message: 'Sample voucher deleted' });
        });
    });

    // ─── 10. GET CROSS-MONTH PENDING POINTS ────────────────────────────────
    app.get('/api/audit-pending-points', (req, res) => {
        const gstin = req.query.gstin || req.query.client_gstin || req.query.clientGstin;
        const status = req.query.status;
        let query = `SELECT * FROM audit_pending_points WHERE 1=1`;
        const params = [];

        if (gstin) {
            query += ` AND client_gstin = ?`;
            params.push(gstin);
        }
        if (status) {
            const statuses = status.split(',').map(s => s.trim());
            query += ` AND status IN (${statuses.map(() => '?').join(',')})`;
            params.push(...statuses);
        }
        query += ` ORDER BY created_at DESC`;

        db.all(query, params, (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, points: rows || [] });
        });
    });

    // ─── 11. CREATE OR PROMOTE PENDING POINT ───────────────────────────────
    app.post('/api/audit-pending-points', (req, res) => {
        const b = req.body || {};
        const client_gstin = b.client_gstin || b.clientGstin;
        const point_title = b.point_title || b.pointTitle || b.title;

        if (!client_gstin || !point_title) {
            return res.status(400).json({ success: false, error: 'client_gstin and point_title required' });
        }

        const pointId = b.id || `pt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const client_name = b.client_name || b.clientName || 'Client';
        const origin_audit_id = b.origin_audit_id || b.originAuditId || '';
        const origin_fy = b.origin_fy || b.originFy || '';
        const origin_month = b.origin_month || b.originMonth || '';
        const point_description = b.point_description || b.pointDescription || b.description || '';
        const category = b.category || 'General Audit';
        const severity = b.severity || 'Medium';
        const status = b.status || 'Pending';
        const assigned_to = b.assigned_to || b.assignedTo || '';
        const target_date = b.target_date || b.targetDate || null;
        const now = Date.now();

        const sql = `
            INSERT INTO audit_pending_points (
                id, client_gstin, client_name, origin_audit_id, origin_fy, origin_month,
                point_title, point_description, category, severity, status, assigned_to,
                target_date, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                point_title = excluded.point_title,
                point_description = excluded.point_description,
                category = excluded.category,
                severity = excluded.severity,
                status = excluded.status,
                assigned_to = excluded.assigned_to,
                target_date = excluded.target_date,
                updated_at = excluded.updated_at
        `;

        db.run(sql, [
            pointId,
            client_gstin,
            client_name,
            origin_audit_id,
            origin_fy,
            origin_month,
            point_title,
            point_description,
            category,
            severity,
            status,
            assigned_to,
            target_date,
            now,
            now
        ], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, id: pointId, message: 'Pending point saved' });
        });
    });

    // ─── 12. UPDATE PENDING POINT STATUS & RESOLUTION ───────────────────────
    app.put('/api/audit-pending-points/:id', (req, res) => {
        const { id } = req.params;
        const b = req.body || {};
        const status = b.status;
        const resolution_remarks = b.resolution_remarks || b.resolutionRemarks;
        const resolved_in_month = b.resolved_in_month || b.resolvedInMonth;
        const verified_by = b.verified_by || b.verifiedBy;
        const now = Date.now();

        const isCleared = status === 'Cleared';
        const sql = `
            UPDATE audit_pending_points SET
                status = COALESCE(?, status),
                resolution_remarks = COALESCE(?, resolution_remarks),
                resolved_in_month = COALESCE(?, resolved_in_month),
                verified_by = COALESCE(?, verified_by),
                cleared_at = CASE WHEN ? THEN ? ELSE cleared_at END,
                updated_at = ?
            WHERE id = ?
        `;

        db.run(sql, [
            status || null,
            resolution_remarks || null,
            resolved_in_month || null,
            verified_by || null,
            isCleared ? 1 : 0,
            now,
            now,
            id
        ], function (err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            if (this.changes === 0) return res.status(404).json({ success: false, error: 'Point not found' });
            res.json({ success: true, message: 'Pending point updated successfully' });
        });
    });

    // ─── 13. CACHE VERIFICATION SCAN DATA SNAPSHOT ─────────────────────────
    app.post('/api/monthly-audits/:id/save-verification-data', (req, res) => {
        writeVerification(req.params.id, req.body || {})
            .then(() => res.json({ success: true, message: 'Verification data cached successfully' }))
            .catch((err) => res.status(500).json({ success: false, error: err.message }));
    });

    // ─── 14. DIRECT CLIENT DIRECTORY AUTO-SAVE ─────────────────────────────
    app.post('/api/monthly-audits/:id/save-directory', async (req, res) => {
        const { id } = req.params;
        const { workbookBase64, filename, clientName, gstin, fy, month } = req.body;

        if (!workbookBase64 || !filename) {
            return res.status(400).json({ success: false, error: 'workbookBase64 and filename are required' });
        }

        try {
            const targetDir = await resolveMonthlyAuditFolder(clientName, gstin, fy, month, 'Audit Working');
            const safeFilename = safePathSegment(filename);
            const fullPath = path.join(targetDir, safeFilename);

            const buffer = Buffer.from(workbookBase64, 'base64');
            fs.writeFileSync(fullPath, buffer);

            res.json({
                success: true,
                savedPath: fullPath,
                filename: safeFilename,
                size: buffer.length,
                message: 'Working paper auto-saved to client directory successfully'
            });
        } catch (err) {
            console.error('[Monthly Audit API] Error saving to directory:', err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ─── 15. PROFITABILITY STATUS FROM EXCEL FILE (CONFINED & VALIDATED) ──────
    app.get('/api/monthly-audits/profitability/from-file', (req, res) => {
        const filePath = req.query.filePath || req.query.path;
        if (!filePath) {
            return res.status(400).json({ success: false, error: 'filePath parameter is required' });
        }
        try {
            const resolvedPath = path.resolve(String(filePath).trim().replace(/^["']|["']$/g, ''));
            const baseRoot = defaultUserDataPath || '.';
            const allowedDirs = [
                path.resolve(baseRoot, 'gst_returns_data'),
                path.resolve(baseRoot)
            ];
            const isAllowedPath = allowedDirs.some((dir) => {
                const prefix = dir.endsWith(path.sep) ? dir : dir + path.sep;
                return resolvedPath === dir || resolvedPath.startsWith(prefix);
            });

            if (!isAllowedPath) {
                return res.status(403).json({ success: false, error: 'Access denied: path outside authorized directory' });
            }

            if (!fs.existsSync(resolvedPath)) {
                return res.status(404).json({ success: false, error: 'File not found at specified path' });
            }

            const wb = XLSX.readFile(resolvedPath);
            const sheetName = wb.SheetNames[0];
            const ws = wb.Sheets[sheetName];
            const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1 });

            let companyName = '';
            let cin = '';
            let registeredAddress = '';
            let periodEndedDate = '';

            let revenueFromOperations = 0;
            let otherIncome = 0;
            let costOfMaterialsConsumed = 0;
            let changeInInventories = 0;
            let employeeBenefitExpenses = 0;
            let financeCosts = 0;
            let depreciationAmortization = 0;
            let otherExpenses = 0;

            for (let r = 0; r < rawRows.length; r++) {
                const row = rawRows[r];
                if (!Array.isArray(row) || row.length === 0) continue;
                const lineStr = row.map(c => String(c || '').trim()).join(' ');

                if (r === 0 && row[0] && typeof row[0] === 'string' && row[0].trim().length > 3) {
                    companyName = String(row[0]).trim();
                }
                if (lineStr.includes('CIN:')) {
                    const match = lineStr.match(/CIN:\s*([A-Z0-9]+)/i);
                    if (match) cin = match[1];
                }
                if (lineStr.includes('Address:')) {
                    registeredAddress = lineStr.replace(/^\s*\(\s*Address:\s*/i, '').replace(/\)\s*$/, '').trim();
                }
                if (lineStr.includes('ended')) {
                    const match = lineStr.match(/ended\s+(?:on\s+)?([0-9a-zA-Z-]+)/i);
                    if (match) periodEndedDate = match[1];
                }

                const partCol = String(row[0] || '').toLowerCase().trim();
                const numericVals = row.filter(c => typeof c === 'number' && !isNaN(c));
                const lastNum = numericVals.length > 0 ? numericVals[numericVals.length - 1] : null;

                if (partCol.includes('revenue from operations') && lastNum !== null) {
                    revenueFromOperations = lastNum;
                } else if (partCol.includes('other income') && lastNum !== null) {
                    otherIncome = lastNum;
                } else if (partCol.includes('cost of material') && lastNum !== null) {
                    costOfMaterialsConsumed = lastNum;
                } else if (partCol.includes('change in inventories') && lastNum !== null) {
                    changeInInventories = lastNum;
                } else if (partCol.includes('employee benefit') && lastNum !== null) {
                    employeeBenefitExpenses = lastNum;
                } else if (partCol.includes('finance cost') && lastNum !== null) {
                    financeCosts = lastNum;
                } else if (partCol.includes('depreciation') && lastNum !== null) {
                    depreciationAmortization = lastNum;
                } else if (partCol.includes('other expenses') && lastNum !== null) {
                    otherExpenses = lastNum;
                }
            }

            const totalIncome = revenueFromOperations + otherIncome;
            const totalExpenses =
                costOfMaterialsConsumed +
                changeInInventories +
                employeeBenefitExpenses +
                financeCosts +
                depreciationAmortization +
                otherExpenses;
            const profitBeforeTax = totalIncome - totalExpenses;
            const ebitda = profitBeforeTax + financeCosts + depreciationAmortization;

            const den = revenueFromOperations > 0 ? revenueFromOperations : totalIncome;
            const ebitdaMarginPct = den > 0 ? Number(((ebitda / den) * 100).toFixed(2)) : 0;
            const pbtMarginPct = den > 0 ? Number(((profitBeforeTax / den) * 100).toFixed(2)) : 0;
            const materialConsumptionPct = den > 0 ? Number(((costOfMaterialsConsumed / den) * 100).toFixed(2)) : 0;
            const employeeCostPct = den > 0 ? Number(((employeeBenefitExpenses / den) * 100).toFixed(2)) : 0;
            const financeCostPct = den > 0 ? Number(((financeCosts / den) * 100).toFixed(2)) : 0;

            res.json({
                success: true,
                fromDefault: false,
                filePath: resolvedPath,
                statement: {
                    companyName,
                    cin,
                    registeredAddress,
                    periodEndedDate,
                    sourceFilePath: resolvedPath,
                    revenueFromOperations,
                    otherIncome,
                    totalIncome,
                    costOfMaterialsConsumed,
                    changeInInventories,
                    employeeBenefitExpenses,
                    financeCosts,
                    depreciationAmortization,
                    otherExpenses,
                    totalExpenses,
                    profitBeforeTax,
                    ebitda,
                    ebitdaMarginPct,
                    pbtMarginPct,
                    materialConsumptionPct,
                    employeeCostPct,
                    financeCostPct,
                    notes: {
                        note18: `Revenue from Operations: ₹${revenueFromOperations.toLocaleString('en-IN')}`,
                        note19: `Other Income: ₹${otherIncome.toLocaleString('en-IN')}`,
                        note20: `Cost of Material Consumed: ₹${costOfMaterialsConsumed.toLocaleString('en-IN')}`,
                        note21: `Change in Inventories of WIP and Finished Goods: ${changeInInventories < 0 ? `(₹${Math.abs(changeInInventories).toLocaleString('en-IN')})` : `₹${changeInInventories.toLocaleString('en-IN')}`}`,
                        note22: `Employee Benefit Expenses: ₹${employeeBenefitExpenses.toLocaleString('en-IN')}`,
                        note23: `Finance Costs: ₹${financeCosts.toLocaleString('en-IN')}`,
                        note24: `Depreciation and Amortization Expenses: ₹${depreciationAmortization.toLocaleString('en-IN')}`,
                        note25: `Other Expenses: ₹${otherExpenses.toLocaleString('en-IN')}`
                    }
                }
            });
        } catch (err) {
            console.error('[Monthly Audit API] Error reading profitability from file:', err);
            res.status(500).json({ success: false, error: err.message });
        }
    });
}
