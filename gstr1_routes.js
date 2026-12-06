import fs from 'fs';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import { initGstr1Database, bulkSaveGstr1Invoices } from './gstr1/db.js';
import { runInTx } from './dbTxQueue.js';
import { parseGstr1Excel, parseGstr1Json, parseGstr1Zip } from './gstr1/parsers.js';
import { runGstr1Autopilot } from './gstr1/autopilot.js';
import { buildGstr1FullYearWorkbookFromDb } from './gstr1/fullYearExcel.js';
import { createAndRunAutopilotJob, subscribeToJobStream, getJob, cancelAutopilotJob, getJobBrowser, bringJobBrowserToFront } from './gstr1/jobs.js';
import * as xlsxModule from 'xlsx';
const XLSX = xlsxModule.default || xlsxModule;

/**
 * setupGstr1Routes — Express API controller for GSTR-1 Auto Downloader & Full Year Consolidator
 */
export default function setupGstr1Routes(app, db, authenticateToken = (req, res, next) => next()) {
    const auth = typeof authenticateToken === 'function' ? authenticateToken : ((req, res, next) => next());
    app.use('/api/gstr1', auth);

    const browserState = { current: null };
    const activeBrowsers = new Map(); // GSTIN -> { current: Browser }

    // Initialize Database Tables & Indexes
    initGstr1Database(db);

    // ─── 1. GET GSTR-1 SUMMARY & CLIENTS FOR RETURN PERIOD ──────────────────
    app.get('/api/gstr1/summary', (req, res) => {
        const period = req.query.period;
        if (!period) {
            return res.status(400).json({ success: false, error: 'period query parameter required' });
        }

        const parts = period.trim().split(/\s+/);
        let startYr = 2025;
        if (parts.length > 1) {
            const yr = parseInt(parts[1], 10);
            if (!isNaN(yr)) {
                const mLow = parts[0].toLowerCase();
                if (['january', 'february', 'march'].includes(mLow)) {
                    startYr = yr - 1;
                } else {
                    startYr = yr;
                }
            }
        }
        const endYr = startYr + 1;
        const fyMonths = [
            `April ${startYr}`, `May ${startYr}`, `June ${startYr}`,
            `July ${startYr}`, `August ${startYr}`, `September ${startYr}`,
            `October ${startYr}`, `November ${startYr}`, `December ${startYr}`,
            `January ${endYr}`, `February ${endYr}`, `March ${endYr}`
        ];

        const query = `
            SELECT 
                c.id as client_id,
                c.gstin,
                c.trade_name,
                c.legal_name,
                c.phone,
                c.email,
                c.portal_username,
                CASE WHEN c.portal_password IS NOT NULL AND LENGTH(c.portal_password) > 0 THEN 1 ELSE 0 END as has_credentials,
                b.id as batch_id,
                b.return_period,
                COALESCE(b.status, 'PENDING') as batch_status,
                COALESCE(b.total_invoices, 0) as total_invoices,
                COALESCE(b.b2b_count, 0) as b2b_count,
                COALESCE(b.b2cl_count, 0) as b2cl_count,
                COALESCE(b.b2cs_count, 0) as b2cs_count,
                COALESCE(b.cdnr_count, 0) as cdnr_count,
                COALESCE(b.exp_count, 0) as exp_count,
                COALESCE(b.total_taxable, 0) as total_taxable,
                COALESCE(b.total_igst, 0) as total_igst,
                COALESCE(b.total_cgst, 0) as total_cgst,
                COALESCE(b.total_sgst, 0) as total_sgst,
                COALESCE(b.total_cess, 0) as total_cess,
                COALESCE(b.total_tax, 0) as total_tax,
                b.excel_path,
                b.json_path,
                b.downloaded_at,
                b.requested_at
            FROM clients c
            LEFT JOIN gstr1_batches b 
                ON UPPER(c.gstin) = UPPER(b.client_gstin) 
                AND b.return_period = ?
            ORDER BY c.trade_name ASC
        `;

        db.all(query, [period], (err, rows) => {
            if (err) {
                return res.status(500).json({ success: false, error: err.message });
            }

            const qMarks = fyMonths.map(() => '?').join(',');
            db.all(
                `SELECT client_gstin, return_period, status, total_invoices, total_taxable, total_tax, excel_path, requested_at 
                 FROM gstr1_batches 
                 WHERE return_period IN (${qMarks})`,
                [...fyMonths],
                (bErr, batchRows) => {
                    const batchMap = new Map();
                    for (const br of (batchRows || [])) {
                        const key = `${(br.client_gstin || '').toUpperCase()}::${br.return_period}`;
                        batchMap.set(key, br);
                    }

                    const clients = (rows || []).map(r => {
                        const requestedAt = r.requested_at || null;
                        const secondsLeft = requestedAt ? Math.max(0, 1200 - Math.floor((Date.now() - requestedAt) / 1000)) : 0;
                        const isReady = (r.batch_status === 'REQUESTED' && secondsLeft === 0);

                        const gUpper = (r.gstin || '').toUpperCase();
                        const months = {};
                        for (const p of fyMonths) {
                            const bData = batchMap.get(`${gUpper}::${p}`);
                            const mReqAt = bData?.requested_at || (p === period ? requestedAt : null);
                            const mSecLeft = mReqAt ? Math.max(0, 1200 - Math.floor((Date.now() - mReqAt) / 1000)) : 0;
                            const mStatus = bData ? bData.status : (p === period ? r.batch_status : 'PENDING');
                            const mIsReady = (mStatus === 'REQUESTED' && mSecLeft === 0);

                            months[p] = {
                                status: mIsReady ? 'READY_TO_DOWNLOAD' : (mStatus || 'PENDING'),
                                invoices: bData?.total_invoices || 0,
                                taxable: bData?.total_taxable || 0,
                                tax: bData?.total_tax || 0,
                                requestedAt: mReqAt,
                                secondsLeft: mSecLeft,
                                isReady: mIsReady,
                                excelPath: bData?.excel_path || null
                            };
                        }

                        return {
                            id: r.client_id,
                            gstin: r.gstin,
                            trade_name: r.trade_name || r.legal_name || r.gstin,
                            legal_name: r.legal_name,
                            phone: r.phone,
                            email: r.email,
                            portalUsername: r.portal_username,
                            hasCreds: Boolean(r.has_credentials),
                            batchId: r.batch_id,
                            status: isReady ? 'READY_TO_DOWNLOAD' : (r.batch_status || 'PENDING'),
                            requestedAt,
                            secondsLeft,
                            isReady,
                            months,
                            totalInvoices: r.total_invoices || 0,
                            b2bCount: r.b2b_count || 0,
                            b2clCount: r.b2cl_count || 0,
                            b2csCount: r.b2cs_count || 0,
                            cdnrCount: r.cdnr_count || 0,
                            expCount: r.exp_count || 0,
                            totalTaxable: r.total_taxable || 0,
                            totalTax: r.total_tax || 0,
                            totalIgst: r.total_igst || 0,
                            totalCgst: r.total_cgst || 0,
                            totalSgst: r.total_sgst || 0,
                            totalCess: r.total_cess || 0,
                            excelPath: r.excel_path,
                            jsonPath: r.json_path,
                            downloadedAt: r.downloaded_at
                        };
                    });

                    const totalClients = clients.length;
                    const downloadedClients = clients.filter(c => c.status === 'SYNCED').length;
                    const pendingClients = totalClients - downloadedClients;
                    const totalOutwardTaxable = clients.reduce((acc, c) => acc + (c.totalTaxable || 0), 0);
                    const totalOutwardTax = clients.reduce((acc, c) => acc + (c.totalTax || 0), 0);
                    const totalInvoices = clients.reduce((acc, c) => acc + (c.totalInvoices || 0), 0);

                    res.json({
                        success: true,
                        period,
                        overview: {
                            totalClients,
                            downloadedClients,
                            pendingClients,
                            totalOutwardTaxable,
                            totalOutwardTax,
                            totalInvoices
                        },
                        clients
                    });
                }
            );
        });
    });

    // ─── 2. 12-MONTH FULL YEAR SYNC MATRIX ──────────────────────────────────
    app.get('/api/gstr1/fy-summary', (req, res) => {
        const fy = req.query.financialYear || '2026-27';
        const startYr = parseInt(fy.match(/\d{4}/)?.[0] || '2026', 10);
        const endYr = startYr + 1;
        const fyMonths = [
            `April ${startYr}`, `May ${startYr}`, `June ${startYr}`,
            `July ${startYr}`, `August ${startYr}`, `September ${startYr}`,
            `October ${startYr}`, `November ${startYr}`, `December ${startYr}`,
            `January ${endYr}`, `February ${endYr}`, `March ${endYr}`
        ];

        const qMarks = fyMonths.map(() => '?').join(',');

        const query = `
            SELECT 
                c.id as client_id,
                c.gstin,
                c.trade_name,
                c.legal_name,
                c.phone,
                c.email,
                c.portal_username,
                CASE WHEN c.portal_password IS NOT NULL AND LENGTH(c.portal_password) > 0 THEN 1 ELSE 0 END as has_credentials,
                b.return_period,
                COALESCE(b.status, 'PENDING') as batch_status,
                COALESCE(b.total_invoices, 0) as total_invoices,
                COALESCE(b.total_taxable, 0) as total_taxable,
                COALESCE(b.total_tax, 0) as total_tax,
                b.excel_path,
                b.requested_at
            FROM clients c
            LEFT JOIN gstr1_batches b 
                ON UPPER(c.gstin) = UPPER(b.client_gstin) 
                AND b.return_period IN (${qMarks})
            ORDER BY c.trade_name ASC
        `;

        db.all(query, [...fyMonths], (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });

            const clientMap = new Map();
            for (const r of (rows || [])) {
                const gUpper = (r.gstin || '').toUpperCase();
                if (!clientMap.has(gUpper)) {
                    clientMap.set(gUpper, {
                        id: r.client_id,
                        gstin: r.gstin,
                        trade_name: r.trade_name || r.legal_name || r.gstin,
                        phone: r.phone,
                        email: r.email,
                        portalUsername: r.portal_username,
                        hasCreds: Boolean(r.has_credentials),
                        total12mInvoices: 0,
                        total12mTaxable: 0,
                        total12mTax: 0,
                        syncedMonthsCount: 0,
                        months: {}
                    });
                }
                const clientObj = clientMap.get(gUpper);
                if (r.return_period) {
                    const requestedAt = r.requested_at || null;
                    const secondsLeft = requestedAt ? Math.max(0, 1200 - Math.floor((Date.now() - requestedAt) / 1000)) : 0;
                    const isReady = (r.batch_status === 'REQUESTED' && secondsLeft === 0);

                    clientObj.months[r.return_period] = {
                        status: isReady ? 'READY_TO_DOWNLOAD' : (r.batch_status || 'PENDING'),
                        invoices: r.total_invoices || 0,
                        taxable: r.total_taxable || 0,
                        tax: r.total_tax || 0,
                        requestedAt,
                        secondsLeft,
                        isReady,
                        excelPath: r.excel_path
                    };
                    if (r.batch_status === 'SYNCED' && r.total_invoices > 0) {
                        clientObj.syncedMonthsCount++;
                        clientObj.total12mInvoices += r.total_invoices;
                        clientObj.total12mTaxable += r.total_taxable;
                        clientObj.total12mTax += r.total_tax;
                    }
                }
            }

            // Ensure all 12 months exist in clientObj.months
            for (const clientObj of clientMap.values()) {
                for (const p of fyMonths) {
                    if (!clientObj.months[p]) {
                        clientObj.months[p] = {
                            status: 'PENDING',
                            invoices: 0,
                            taxable: 0,
                            tax: 0,
                            requestedAt: null,
                            secondsLeft: 0,
                            isReady: false,
                            excelPath: null
                        };
                    }
                }
            }

            const clients = Array.from(clientMap.values()).map(c => {
                let status = 'PENDING';
                if (c.syncedMonthsCount === 12) status = 'SYNCED';
                else if (c.syncedMonthsCount > 0) status = 'PARTIAL';
                return {
                    ...c,
                    status,
                    totalInvoices: c.total12mInvoices,
                    totalTaxable: c.total12mTaxable,
                    totalTax: c.total12mTax
                };
            });

            const totalClients = clients.length;
            const fullySyncedClients = clients.filter(c => c.status === 'SYNCED').length;
            const partiallySyncedClients = clients.filter(c => c.status === 'PARTIAL').length;
            const pendingClients = clients.filter(c => c.status === 'PENDING').length;
            const total12mInvoices = clients.reduce((acc, c) => acc + c.total12mInvoices, 0);
            const total12mTaxable = clients.reduce((acc, c) => acc + c.total12mTaxable, 0);
            const total12mTax = clients.reduce((acc, c) => acc + c.total12mTax, 0);

            res.json({
                success: true,
                financialYear: fy,
                fyMonths,
                overview: {
                    totalClients,
                    fullySyncedClients,
                    partiallySyncedClients,
                    pendingClients,
                    total12mInvoices,
                    total12mTaxable,
                    total12mTax
                },
                clients
            });
        });
    });

    // ─── 3. GET INVOICES FOR DRILLDOWN ──────────────────────────────────────
    function buildStrictPeriodFilter(period) {
        const clean = String(period || '').trim();
        const mMatch = clean.match(/[a-zA-Z]+/)?.[0];
        const yMatch = clean.match(/\d{4}/)?.[0];
        const monthNames = [
            'January', 'February', 'March', 'April', 'May', 'June',
            'July', 'August', 'September', 'October', 'November', 'December'
        ];
        if (mMatch && yMatch) {
            const mIdx = monthNames.findIndex(m => m.toLowerCase().startsWith(mMatch.toLowerCase().slice(0, 3)));
            const mNum = mIdx !== -1 ? String(mIdx + 1).padStart(2, '0') : '';
            const fullMonth = mIdx !== -1 ? monthNames[mIdx] : mMatch;
            const candidates = [
                `${fullMonth} ${yMatch}`,
                `${fullMonth}, ${yMatch}`,
                clean
            ];
            if (mNum) {
                candidates.push(`${mNum}${yMatch}`, `${mNum}-${yMatch}`, `${mNum}/${yMatch}`);
            }
            const unique = [...new Set(candidates)];
            return {
                clause: `return_period IN (${unique.map(() => '?').join(',')})`,
                params: unique
            };
        }
        return {
            clause: `(return_period = ? OR return_period LIKE ? OR return_period LIKE ?)`,
            params: [clean, `%${mMatch || clean}%`, `%${clean.replace(',', '')}%`]
        };
    }

    // ─── 3. GET RAW GSTR-1 INVOICES FOR A SPECIFIC CLIENT ────────────────────
    app.get('/api/gstr1/invoices/:gstin', (req, res) => {
        const { gstin } = req.params;
        const { period, section, financialYear } = req.query;

        let query = `SELECT * FROM gstr1_invoices WHERE UPPER(client_gstin) = ?`;
        const params = [gstin.toUpperCase()];

        let periodFilter = null;
        if (period && period !== 'ALL') {
            periodFilter = buildStrictPeriodFilter(period);
            query += ` AND (${periodFilter.clause})`;
            params.push(...periodFilter.params);
        } else if (financialYear) {
            const startYr = parseInt(financialYear.match(/\d{4}/)?.[0] || '2025', 10);
            const endYr = startYr + 1;
            const fyMonths = [
                `April ${startYr}`, `May ${startYr}`, `June ${startYr}`,
                `July ${startYr}`, `August ${startYr}`, `September ${startYr}`,
                `October ${startYr}`, `November ${startYr}`, `December ${startYr}`,
                `January ${endYr}`, `February ${endYr}`, `March ${endYr}`
            ];
            query += ` AND return_period IN (${fyMonths.map(() => '?').join(',')})`;
            params.push(...fyMonths);
        }

        if (section && section !== 'ALL') {
            query += ` AND section = ?`;
            params.push(section.toUpperCase());
        }

        query += ` ORDER BY idt DESC`;

        db.all(query, params, (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            if (period && period !== 'ALL' && periodFilter) {
                db.get(
                    `SELECT * FROM gstr1_batches WHERE UPPER(client_gstin) = ? AND (${periodFilter.clause}) ORDER BY updated_at DESC LIMIT 1`,
                    [gstin.toUpperCase(), ...periodFilter.params],
                    (bErr, batchRow) => {
                        res.json({
                            success: true,
                            gstin: gstin.toUpperCase(),
                            count: rows ? rows.length : 0,
                            batch: batchRow || null,
                            invoices: rows || []
                        });
                    }
                );
            } else {
                res.json({
                    success: true,
                    gstin: gstin.toUpperCase(),
                    count: rows ? rows.length : 0,
                    invoices: rows || []
                });
            }
        });
    });

    // ─── 3B. CLEAR STORED GSTR-1 DATA FOR A CLIENT & PERIOD ──────────────────
    app.delete('/api/gstr1/clear/:gstin', (req, res) => {
        const gstinUpper = String(req.params.gstin || '').trim().toUpperCase();
        const period = String(req.query.period || req.body?.period || '').trim();
        const month = String(req.query.month || req.body?.month || '').trim();
        const fy = String(req.query.fy || req.body?.fy || '').trim();
        if (!gstinUpper || (!period && !month && !fy)) {
            return res.status(400).json({ success: false, error: 'gstin and period/month/fy required' });
        }
        let pf;
        if (period === 'ALL') {
            pf = { clause: '1=1', params: [] };
        } else {
            const candidates = [];
            if (period) {
                const basePf = buildStrictPeriodFilter(period);
                candidates.push(...basePf.params);
            }
            if (month && fy) {
                const startYr = parseInt(fy.match(/\d{4}/)?.[0] || '2026', 10);
                const endYr = startYr + 1;
                candidates.push(`${month} ${startYr}`, `${month} ${endYr}`);
                const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
                const mIdx = monthNames.findIndex(m => m.toLowerCase().startsWith(month.toLowerCase().slice(0, 3)));
                if (mIdx !== -1) {
                    const mNum = String(mIdx + 1).padStart(2, '0');
                    candidates.push(`${mNum}${startYr}`, `${mNum}${endYr}`, `${mNum}-${startYr}`, `${mNum}-${endYr}`);
                }
            }
            const unique = Array.from(new Set(candidates));
            if (unique.length === 0) {
                return res.status(400).json({ success: false, error: 'Invalid or missing return period specification.' });
            }
            pf = {
                clause: `return_period IN (${unique.map(() => '?').join(',')})`,
                params: unique
            };
        }
        // All three deletes commit together, or none does, and a failed delete is reported as a failure
        const runStmt = (sql, params) => new Promise((resolve, reject) => {
            db.run(sql, params, (err) => (err ? reject(err) : resolve()));
        });
        runInTx(db, async () => {
            await runStmt('BEGIN IMMEDIATE');
            try {
                await runStmt(`DELETE FROM gstr1_invoices WHERE UPPER(TRIM(client_gstin)) = ? AND (${pf.clause})`, [gstinUpper, ...pf.params]);
                await runStmt(`DELETE FROM gstr1_summaries WHERE UPPER(TRIM(client_gstin)) = ? AND (${pf.clause})`, [gstinUpper, ...pf.params]);
                await runStmt(`DELETE FROM gstr1_batches WHERE UPPER(TRIM(client_gstin)) = ? AND (${pf.clause})`, [gstinUpper, ...pf.params]);
                await runStmt('COMMIT');
            } catch (txErr) {
                await runStmt('ROLLBACK').catch(() => {});
                throw txErr;
            }
        }).then(
            () => res.json({ success: true, cleared: true, gstin: gstinUpper, period: period || month }),
            (err) => res.status(500).json({ success: false, error: err.message })
        );
    });

        // ─── 4. PLAYWRIGHT AUTOPILOT GSTR-1 DOWNLOADER (OFFLINE JSON/EXCEL) ────
    app.post('/api/gstr1/portal-sync-browser', async (req, res) => {
        const { gstin, returnPeriod, financialYear, isFullYear, targetMonth, isDownloadOnly, downloadFormat, keepSessionOpen } = req.body;
        if (!gstin) {
            return res.status(400).json({ success: false, error: 'gstin required' });
        }
        const clientKey = gstin.trim().toUpperCase();
        if (activeBrowsers.has(clientKey)) {
            return res.status(409).json({
                success: false,
                error: `GSTR-1 Autopilot is already active for GSTIN ${clientKey}. Please wait or cancel the active session.`
            });
        }
        const clientBrowserState = { current: null };
        activeBrowsers.set(clientKey, clientBrowserState);

        try {
            await runGstr1Autopilot({
                db,
                gstin,
                returnPeriod: returnPeriod || `April ${(financialYear || '2026-27').match(/\d{4}/)?.[0] || '2026'}`,
                financialYear,
                isFullYear: Boolean(isFullYear),
                targetMonth: targetMonth || null,
                isDownloadOnly: Boolean(isDownloadOnly),
                downloadFormat: downloadFormat || 'JSON',
                keepSessionOpen: Boolean(keepSessionOpen),
                req,
                res,
                browserState: clientBrowserState
            });
        } finally {
            activeBrowsers.delete(clientKey);
        }
    });

    // ─── 4B. PLAYWRIGHT AUTOPILOT GSTR-1 PDF DOWNLOADER & INJECTOR ──────────
    app.post('/api/gstr1/portal-sync-pdf', async (req, res) => {
        const { gstin, returnPeriod, financialYear, targetMonth } = req.body;
        if (!gstin) {
            return res.status(400).json({ success: false, error: 'gstin required' });
        }
        const clientKey = gstin.trim().toUpperCase();
        if (activeBrowsers.has(clientKey)) {
            return res.status(409).json({
                success: false,
                error: `GSTR-1 Autopilot is already active for GSTIN ${clientKey}. Please wait or cancel the active session.`
            });
        }
        const clientBrowserState = { current: null };
        activeBrowsers.set(clientKey, clientBrowserState);

        try {
            await runGstr1Autopilot({
                db,
                gstin,
                returnPeriod: returnPeriod || `April ${(financialYear || '2026-27').match(/\d{4}/)?.[0] || '2026'}`,
                financialYear,
                isFullYear: false,
                targetMonth: targetMonth || null,
                isDownloadOnly: true,
                downloadFormat: 'PDF',
                req,
                res,
                browserState: clientBrowserState
            });
        } finally {
            activeBrowsers.delete(clientKey);
        }
    });

    // ─── 4B. PLAYWRIGHT AUTOPILOT GSTR-1 PDF DOWNLOADER & INJECTOR ──────────
    app.post('/api/gstr1/portal-sync-pdf', async (req, res) => {
        const { gstin, returnPeriod, financialYear, targetMonth } = req.body;
        if (!gstin) {
            return res.status(400).json({ success: false, error: 'gstin required' });
        }

        await runGstr1Autopilot({
            db,
            gstin,
            returnPeriod: returnPeriod || `April ${(financialYear || '2026-27').match(/\d{4}/)?.[0] || '2026'}`,
            financialYear,
            isFullYear: false,
            targetMonth: targetMonth || null,
            isDownloadOnly: true,
            downloadFormat: 'PDF',
            req,
            res,
            browserState
        });
    });

    // ─── 4C. ASYNC AUTOPILOT JOBS (SSE STREAM + SNAPSHOT POLLING) ───────────
    app.post('/api/gstr1/jobs/start', (req, res) => {
        const { gstin, returnPeriod, financialYear, isFullYear, targetMonth, isDownloadOnly, downloadFormat } = req.body || {};
        if (!gstin) return res.status(400).json({ success: false, error: 'gstin required' });
        if (activeBrowsers.has(String(gstin).trim().toUpperCase())) {
            return res.status(409).json({ success: false, code: 'JOB_ALREADY_RUNNING', error: 'A legacy GSTR-1 autopilot session is already active for this GSTIN.' });
        }
        try {
            const { jobId, job } = createAndRunAutopilotJob({
                db,
                gstin,
                returnPeriod,
                financialYear: financialYear || '2026-27',
                isFullYear: Boolean(isFullYear),
                targetMonth: targetMonth || null,
                isDownloadOnly: Boolean(isDownloadOnly),
                downloadFormat: downloadFormat === 'PDF' ? 'PDF' : 'JSON'
            });
            res.status(202).json({
                success: true,
                jobId,
                gstin: job.gstin,
                mode: job.mode,
                streamUrl: `/api/gstr1/job-stream/${jobId}`,
                pollUrl: `/api/gstr1/job/${jobId}`
            });
        } catch (err) {
            res.status(err.statusCode || 500).json({ success: false, code: err.code, activeJobId: err.activeJobId, error: err.message });
        }
    });

    app.get('/api/gstr1/job-stream/:jobId', (req, res) => subscribeToJobStream(req.params.jobId, req, res));

    app.get('/api/gstr1/job/:jobId', (req, res) => {
        const job = getJob(req.params.jobId);
        if (!job) return res.status(404).json({ success: false, error: `Job ${req.params.jobId} not found` });
        res.json({ success: true, job });
    });

    // ─── 4b. GSTR-1 QUEUE: months with a portal request still waiting or ready to download ───
    app.get('/api/gstr1/queue/:gstin', (req, res) => {
        const gstin = String(req.params.gstin || '').trim().toUpperCase();
        const startYr = parseInt(String(req.query.fy || '').match(/\d{4}/)?.[0] || '', 10);
        if (!gstin || isNaN(startYr)) {
            return res.status(400).json({ success: false, error: 'gstin path param and fy (e.g. 2026-27) query parameter required' });
        }
        const endYr = startYr + 1;
        const fyMonths = [
            `April ${startYr}`, `May ${startYr}`, `June ${startYr}`,
            `July ${startYr}`, `August ${startYr}`, `September ${startYr}`,
            `October ${startYr}`, `November ${startYr}`, `December ${startYr}`,
            `January ${endYr}`, `February ${endYr}`, `March ${endYr}`
        ];
        db.all(
            `SELECT return_period, requested_at FROM gstr1_batches
             WHERE UPPER(client_gstin) = ? AND status IN ('REQUESTED', 'READY_TO_DOWNLOAD')
               AND requested_at IS NOT NULL AND return_period IN (${fyMonths.map(() => '?').join(',')})`,
            [gstin, ...fyMonths],
            (err, rows) => {
                if (err) return res.status(500).json({ success: false, error: err.message });
                const queue = {};
                for (const r of rows || []) {
                    queue[String(r.return_period).split(' ')[0]] = Number(r.requested_at);
                }
                res.json({ success: true, queue });
            }
        );
    });

    // ─── 5. EXPORT CONSOLIDATED 12M GSTR-1 EXCEL ────────────────────────────
    app.get('/api/gstr1/export-full-year/:gstin', async (req, res) => {
        try {
            const { wb, filename } = await buildGstr1FullYearWorkbookFromDb(db, req.params.gstin, req.query.financialYear || '2026-27');
            const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.setHeader('Content-Length', buf.length);
            res.end(buf);
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ─── 6. SCAN DOWNLOADS FOLDER FOR GSTR-1 FILES ───────────────────────────
    app.post('/api/gstr1/scan-downloads', async (req, res) => {
        const { returnPeriod } = req.body;
        const period = returnPeriod || '';

        const foldersToScan = [
            path.join(os.homedir(), 'Downloads'),
            path.join(process.cwd(), 'scratch', 'downloads'),
            path.join(process.cwd(), 'scratch', 'downloads', 'gstr1')
        ];

        let totalParsedInvoices = 0;
        let matchedClients = 0;

        for (const folder of foldersToScan) {
            if (!fs.existsSync(folder)) continue;
            let files = [];
            try { files = fs.readdirSync(folder); } catch (e) { continue; }

            for (const f of files) {
                const lower = f.toLowerCase();
                const isG1 = (lower.includes('gstr1') || lower.includes('gstr-1') || lower.includes('_r1_') || lower.includes('returns_')) &&
                             !lower.includes('2b') && !lower.includes('r2b') && !lower.includes('3b');

                if (!isG1) continue;
                const fullPath = path.join(folder, f);

                try {
                    let parseRes = null;
                    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
                        parseRes = parseGstr1Excel(fullPath, '', period);
                    } else if (lower.endsWith('.json')) {
                        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                        parseRes = parseGstr1Json(raw, '', period);
                    } else if (lower.endsWith('.zip')) {
                        parseRes = await parseGstr1Zip(fullPath, '', period);
                    }

                    if (parseRes && parseRes.invoices && parseRes.invoices.length > 0) {
                        const gstin = parseRes.summary.gstin;
                        const detectedPeriod = parseRes.summary.period || period;
                        if (gstin) {
                            await bulkSaveGstr1Invoices(db, gstin, detectedPeriod, parseRes.invoices, fullPath, null);
                            totalParsedInvoices += parseRes.invoices.length;
                            matchedClients++;
                        }
                    }
                } catch (e) {}
            }
        }

        res.json({
            success: true,
            message: `Scanned downloads! Ingested ${totalParsedInvoices} GSTR-1 outward invoices across ${matchedClients} clients.`,
            totalInvoices: totalParsedInvoices,
            matchedClients
        });
    });

    // ─── 7. PUSH OUTWARD TO GSTR-3B TABLE 3.1 (DECOUPLED SAFE NO-OP) ───────────
    app.post('/api/gstr1/push-to-3b', (req, res) => {
        const { gstin, period } = req.body || {};
        res.json({
            success: true,
            decoupled: true,
            message: 'GSTR-1 and GSTR-3B are decoupled. Upload GSTR-1 files directly into Table 3.1.',
            gstin,
            period,
            outward31: { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 }
        });
    });

    // ─── 8. CANCEL / ABORT ACTIVE AUTOPILOT BROWSER SESSION ───────────────────
    app.post('/api/gstr1/cancel', async (req, res) => {
        try {
            const g = String(req.body?.gstin || req.body?.client_gstin || '').trim().toUpperCase();
            const jobCancel = await cancelAutopilotJob({ jobId: req.body?.jobId, gstin: g, reason: 'User requested cancel' }).catch(() => ({}));
            if (jobCancel.success) {
                // job manager already killed the browser via PID
            } else if (g && activeBrowsers.has(g)) {
                const targetState = activeBrowsers.get(g);
                if (targetState && targetState.current) {
                    const pid = typeof targetState.current.process === 'function' ? targetState.current.process()?.pid : null;
                    console.log(`[GSTR-1 Autopilot] Force closing browser for ${g} on user cancel request`);
                    await targetState.current.close().catch(() => {});
                    if (pid && process.platform === 'win32') {
                        exec(`taskkill /F /T /PID ${pid}`, () => {});
                    }
                    targetState.current = null;
                }
                activeBrowsers.delete(g);
            } else if (!g && activeBrowsers.size > 0) {
                console.log('[GSTR-1 Autopilot] Force closing all active browsers on global cancel request');
                for (const [key, targetState] of activeBrowsers.entries()) {
                    if (targetState && targetState.current) {
                        const pid = typeof targetState.current.process === 'function' ? targetState.current.process()?.pid : null;
                        await targetState.current.close().catch(() => {});
                        if (pid && process.platform === 'win32') {
                            exec(`taskkill /F /T /PID ${pid}`, () => {});
                        }
                        targetState.current = null;
                    }
                    activeBrowsers.delete(key);
                }
            } else if (browserState && browserState.current) {
                const pid = typeof browserState.current.process === 'function' ? browserState.current.process()?.pid : null;
                console.log('[GSTR-1 Autopilot] Force closing fallback browser on user cancel request');
                await browserState.current.close().catch(() => {});
                if (pid && process.platform === 'win32') {
                    exec(`taskkill /F /T /PID ${pid}`, () => {});
                }
                browserState.current = null;
            }
            const p = String(req.body?.returnPeriod || req.body?.period || '').trim();
            const m = String(req.body?.month || req.body?.selectedMonth || (p.match(/^[a-zA-Z]+/)?.[0]) || '').trim();

            if (g && (p || m)) {
                await new Promise((resolve) => {
                    const monthPattern = m ? `%${m}%` : `%${p}%`;
                    db.run(
                        `UPDATE gstr1_batches 
                         SET status = 'CANCELLED', requested_at = NULL, updated_at = ? 
                         WHERE UPPER(client_gstin) = ? 
                           AND (return_period = ? OR return_period LIKE ? OR return_period LIKE ?)`,
                        [Date.now(), g, p, `%${p}%`, monthPattern],
                        (uErr) => {
                            if (uErr) console.warn('[GSTR-1 Autopilot] Note: batch cancel update warning:', uErr.message);
                            resolve();
                        }
                    );
                });
            }
            res.json({ success: true, message: 'Browser session terminated and GSTR-1 auto-download cancelled' });
        } catch (e) {
            console.error('[GSTR-1 Autopilot] Error canceling browser session:', e.message);
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ─── 9. BRING BROWSER WINDOW TO FRONT (MANUAL OVERRIDE) ────────────────────
    app.post('/api/gstr1/bring-to-front', async (req, res) => {
        try {
            const { jobId, gstin } = req.body || {};
            if (jobId || gstin) {
                const brought = await bringJobBrowserToFront({ jobId, gstin }).catch(() => false);
                if (brought) {
                    return res.json({ success: true, message: 'Window focus triggered via job manager' });
                }
            }

            const activeBrowser = getJobBrowser({ jobId, gstin }) || browserState.current;
            let browserPid = null;
            if (activeBrowser) {
                try {
                    const cdp = await activeBrowser.newBrowserCDPSession();
                    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
                    browserPid = processInfo.find(x => x.type === 'browser')?.id || null;
                } catch (e) {}
            }

            const bringPath = path.join(process.cwd(), 'scratch', 'bring_to_front.ps1');
            if (fs.existsSync(bringPath)) {
                const arg = browserPid ? `-TargetPid ${browserPid}` : '';
                exec(`powershell -ExecutionPolicy Bypass -File "${bringPath}" ${arg}`, { windowsHide: true }, () => {});
            } else {
                let psParts = ['$wshell = New-Object -ComObject WScript.Shell; $wshell.SendKeys(\'%\');'];
                if (browserPid) psParts.push(`$wshell.AppActivate(${browserPid});`);
                psParts.push(`$wshell.AppActivate('Goods & Services Tax');`);
                psParts.push(`$wshell.AppActivate('Goods and Services Tax');`);
                psParts.push(`$wshell.AppActivate('GST | Login');`);
                psParts.push(`$wshell.AppActivate('Login');`);
                psParts.push(`$wshell.AppActivate('Chrome');`);
                const psCmd = `powershell -NoProfile -Command "${psParts.join(' ')}"`;
                exec(psCmd, () => {});
            }

            res.json({ success: true, message: 'Window focus triggered' });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });
}

