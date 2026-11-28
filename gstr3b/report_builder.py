"""GSTR-3B month-wise report builder (portal data).

Reads the portal summary stored in network_data.db and the filed GSTR-3B PDFs saved in the
Downloads folder (for Table 5 and 4(D)), and writes one .xlsx with one sheet per table.
Merged cells are never written (CLAUDE.md rule 1).

Usage:
  python report_builder.py --db network_data.db --gstin 27AAGCD4105L1ZO --fy 2026-27 --out report.xlsx
  optional: --downloads <folder>  --ref <TaxPower reference .xlsx>  (adds a check sheet)
"""
import argparse
import json
import os
import re
import sqlite3
import sys

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

try:
    from pypdf import PdfReader
except ImportError:  # the report still builds; Table 5 and 4(D) stay blank
    PdfReader = None

MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March']
NUM = r'(-|[\d,]+\.\d+)'
HDR_FILL = PatternFill('solid', fgColor='1F3864')
SEC_FILL = PatternFill('solid', fgColor='D9E1F2')
NUM_FMT = '#,##0.00;[Red]-#,##0.00;-'


def period_keys(fy):
    start = int(fy[:4])
    return [f'{start if i <= 8 else start + 1}{i + 4 - 12 * (1 if i >= 9 else 0):02d}' for i in range(12)]


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def g(d, *path):
    for p in path:
        if not isinstance(d, dict) or p not in d:
            return None
        d = d[p]
    return d


def tax_of(sec):
    sec = sec or {}
    i, c, s, cs = num(sec.get('iamt')), num(sec.get('camt')), num(sec.get('samt')), num(sec.get('csamt'))
    return i, c, s, cs, i + c + s + cs


def to_num(t):
    return 0.0 if t == '-' else float(t.replace(',', ''))


def parse_filed(path):
    """Table 5 and 4(D) from a filed GSTR-3B PDF, or None if the file is missing or cannot be read."""
    if PdfReader is None or not os.path.exists(path):
        return None
    txt = '\n'.join((p.extract_text() or '') for p in PdfReader(path).pages)
    out = {'t5': {}, 'd1': [None] * 4, 'd2': [None] * 4}
    m = re.search(r'Values of exempt, nil-rated and non-GST inward supplies', txt)
    seg = txt[m.end():] if m else ''
    a = re.search(r'From a supplier under composition scheme, Exempt, Nil rated supply\s+' + NUM + r'\s+' + NUM, seg)
    b = re.search(r'Non GST supply\s+' + NUM + r'\s+' + NUM, seg)
    if a:
        out['t5']['comp_inter'], out['t5']['comp_intra'] = to_num(a.group(1)), to_num(a.group(2))
    if b:
        out['t5']['nongst_inter'], out['t5']['nongst_intra'] = to_num(b.group(1)), to_num(b.group(2))
    j = txt.find('(D) Other Details')
    seg4 = txt[j:j + 1500] if j >= 0 else ''
    quad = r'\s+'.join([NUM] * 4)
    d1 = re.search(r'\(1\) ITC reclaimed[\s\S]*?' + quad, seg4)
    d2 = re.search(r'\(2\) Ineligible ITC[\s\S]*?' + quad, seg4)
    if d1:
        out['d1'] = [to_num(x) for x in d1.groups()]
    if d2:
        out['d2'] = [to_num(x) for x in d2.groups()]
    return out


def build_sheet_specs(summ_for, filed_for):
    """Returns {sheet name: [(label, fn or None)]}. fn(summary) or ('pdf', fn(filed)) per month."""
    def sup(name, field):
        return lambda d: num(g(d, 'sup_details', name, field))

    def block(path, idx):
        return lambda d: tax_of(g(d, *path))[idx]

    def itc(list_name, ty, idx):
        def f(d):
            for r in g(d, 'itc_elg', list_name) or []:
                if r.get('ty') == ty:
                    return tax_of(r)[idx]
            return 0.0
        return f

    def tt(field):
        return lambda d: num(g(d, 'tt_val', field))

    s31 = [
        ('(a) Outward taxable supplies (other than zero rated, nil rated and exempted)', None),
        ('Taxable value', sup('osup_det', 'txval')), ('IGST', sup('osup_det', 'iamt')),
        ('CGST', sup('osup_det', 'camt')), ('SGST', sup('osup_det', 'samt')),
        ('Cess', sup('osup_det', 'csamt')), ('Total tax', block(('sup_details', 'osup_det'), 4)),
        ('(b) Outward taxable supplies (zero rated, exports)', None),
        ('Taxable value', sup('osup_zero', 'txval')), ('IGST', sup('osup_zero', 'iamt')),
        ('Cess', sup('osup_zero', 'csamt')), ('Total tax', block(('sup_details', 'osup_zero'), 4)),
        ('(c) Other outward supplies (nil rated, exempted)', None),
        ('Taxable value', sup('osup_nil_exmp', 'txval')),
        ('(d) Inward supplies liable to reverse charge', None),
        ('Taxable value', sup('isup_rev', 'txval')), ('IGST', sup('isup_rev', 'iamt')),
        ('CGST', sup('isup_rev', 'camt')), ('SGST', sup('isup_rev', 'samt')),
        ('Cess', sup('isup_rev', 'csamt')), ('Total tax', block(('sup_details', 'isup_rev'), 4)),
        ('(e) Non GST outward supplies', None),
        ('Taxable value', sup('osup_nongst', 'txval')),
    ]
    s915 = [
        ('(a) Supplies on which e-commerce operator pays tax u/s 9(5)', None),
        ('Taxable value', lambda d: num(g(d, 'eco_dtls', 'eco_sup', 'txval'))),
        ('IGST', block(('eco_dtls', 'eco_sup'), 0)), ('CGST', block(('eco_dtls', 'eco_sup'), 1)),
        ('SGST', block(('eco_dtls', 'eco_sup'), 2)), ('Cess', block(('eco_dtls', 'eco_sup'), 3)),
        ('Total tax', block(('eco_dtls', 'eco_sup'), 4)),
        ('(b) Supplies made through e-commerce operator (registered person)', None),
        ('Taxable value', lambda d: num(g(d, 'eco_dtls', 'eco_reg_sup', 'txval'))),
    ]
    s4 = [('4(A) ITC available', None)]
    for label, ty in [('(1) Import of goods', 'IMPG'), ('(2) Import of services', 'IMPS'),
                      ('(3) Inward supplies liable to reverse charge', 'ISRC'),
                      ('(4) Inward supplies from ISD', 'ISD'), ('(5) All other ITC', 'OTH')]:
        s4 += [(label, None), ('IGST', itc('itc_avl', ty, 0)), ('CGST', itc('itc_avl', ty, 1)),
               ('SGST', itc('itc_avl', ty, 2)), ('Cess', itc('itc_avl', ty, 3)), ('Total ITC', itc('itc_avl', ty, 4))]
    s4 += [('4(B) ITC reversed', None), ('(1) As per rules 38, 42 & 43 of CGST Rules and section 17(5)', None),
           ('IGST', itc('itc_rev', 'RUL', 0)), ('CGST', itc('itc_rev', 'RUL', 1)),
           ('SGST', itc('itc_rev', 'RUL', 2)), ('Cess', itc('itc_rev', 'RUL', 3)),
           ('Total ITC', itc('itc_rev', 'RUL', 4)), ('(2) Others', None),
           ('IGST', itc('itc_rev', 'OTH', 0)), ('CGST', itc('itc_rev', 'OTH', 1)),
           ('SGST', itc('itc_rev', 'OTH', 2)), ('Cess', itc('itc_rev', 'OTH', 3)),
           ('Total ITC', itc('itc_rev', 'OTH', 4)),
           ('4(C) Net ITC available (A) - (B)', None),
           ('IGST', lambda d: tax_of(g(d, 'itc_elg', 'itc_net'))[0]),
           ('CGST', lambda d: tax_of(g(d, 'itc_elg', 'itc_net'))[1]),
           ('SGST', lambda d: tax_of(g(d, 'itc_elg', 'itc_net'))[2]),
           ('Cess', lambda d: tax_of(g(d, 'itc_elg', 'itc_net'))[3]),
           ('Total ITC', lambda d: tax_of(g(d, 'itc_elg', 'itc_net'))[4]),
           ('(D) Other details (from filed GSTR-3B PDF)', None),
           ('(1) ITC reclaimed under 4(B)(2) in earlier tax period (Total ITC)',
            ('pdf', lambda p: None if p['d1'][0] is None else sum(p['d1']))),
           ('(2) Ineligible ITC under section 16(4) & PoS rules (Total ITC)',
            ('pdf', lambda p: None if p['d2'][0] is None else sum(p['d2'])))]
    s5 = [
        ('From a supplier under composition scheme, Exempt, Nil rated - Inter-State', ('pdf', lambda p: p['t5'].get('comp_inter'))),
        ('From a supplier under composition scheme, Exempt, Nil rated - Intra-State', ('pdf', lambda p: p['t5'].get('comp_intra'))),
        ('Non GST supply - Inter-State', ('pdf', lambda p: p['t5'].get('nongst_inter'))),
        ('Non GST supply - Intra-State', ('pdf', lambda p: p['t5'].get('nongst_intra'))),
    ]
    s6 = [('Tax payment (as per portal summary)', None), ('Tax payable', tt('tt_pay')),
          ('Paid through cash', tt('tt_csh_pd')), ('Paid through ITC', tt('tt_itc_pd')),
          ('Interest', block(('intr_ltfee', 'intr_details'), 4)),
          ('Late fee', block(('intr_ltfee', 'ltfee_details'), 4))]
    return {'3.1 Outward & RCM': s31, '3.1.1 Section 9(5)': s915, '4 Eligible ITC': s4,
            '5 Inward exempt': s5, '6 Tax payment': s6}


def value_for(k, fn, summ_for, filed_for):
    if isinstance(fn, tuple):
        p = filed_for(k)
        return None if p is None else fn[1](p)
    d = summ_for(k)
    return None if d is None else fn(d)


def write_sheet(ws, title_lines, spec, keys, summ_for, filed_for):
    r = 1
    for n, t in enumerate(title_lines, 1):
        ws.cell(row=r, column=1, value=t).font = Font(bold=True, size=12 if n == 1 else 10)
        r += 1
    r += 1
    head = ['Particulars'] + MONTHS + ['Total']
    for c, h in enumerate(head, 1):
        cell = ws.cell(row=r, column=c, value=h)
        cell.font = Font(bold=True, color='FFFFFF')
        cell.fill = HDR_FILL
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    ws.freeze_panes = ws.cell(row=r + 1, column=2)
    r += 1
    for label, fn in spec:
        ws.cell(row=r, column=1, value=label)
        if fn is None:
            for c in range(1, len(head) + 1):
                ws.cell(row=r, column=c).fill = SEC_FILL
            ws.cell(row=r, column=1).font = Font(bold=True)
        else:
            vals = [value_for(k, fn, summ_for, filed_for) for k in keys]
            for m, v in enumerate(vals):
                ws.cell(row=r, column=2 + m, value=v).number_format = NUM_FMT
            present = [v for v in vals if v is not None]
            tc = ws.cell(row=r, column=2 + len(MONTHS), value=sum(present) if present else None)
            tc.number_format = NUM_FMT
            tc.font = Font(bold=True)
        r += 1
    ws.column_dimensions['A'].width = 62
    for c in range(2, len(head) + 1):
        ws.column_dimensions[get_column_letter(c)].width = 16
    return r


def collect_sheet(spec, keys, summ_for, filed_for):
    """Same rows as write_sheet, as plain data for the app's on-screen report."""
    rows = []
    for label, fn in spec:
        if fn is None:
            rows.append({'label': label, 'section': True, 'values': None, 'total': None})
            continue
        vals = [value_for(k, fn, summ_for, filed_for) for k in keys]
        present = [v for v in vals if v is not None]
        rows.append({'label': label, 'section': False, 'values': vals,
                     'total': sum(present) if present else None})
    return rows


def check_sheet(wb, ref_path, keys, summ_for):
    ref = openpyxl.load_workbook(ref_path, data_only=True)['TaxableSupplies']
    rows = list(ref.iter_rows(values_only=True))
    idx = next(i for i, r in enumerate(rows) if r[0] and str(r[0]).startswith('(a) Outward taxable'))
    ref_vals = {'Taxable value': rows[idx + 1], 'IGST': rows[idx + 2], 'CGST': rows[idx + 3], 'SGST': rows[idx + 4]}
    fns = {'Taxable value': ('txval', 'osup_det'), 'IGST': ('iamt', 'osup_det'),
           'CGST': ('camt', 'osup_det'), 'SGST': ('samt', 'osup_det')}
    ck = wb.create_sheet(title='Check vs TaxPower')
    ck.cell(row=1, column=1, value='3.1(a) outward taxable supplies: portal vs TaxPower reference').font = Font(bold=True, size=12)
    for c, h in enumerate(['Line', 'Month', 'Portal', 'TaxPower', 'Difference'], 1):
        cell = ck.cell(row=3, column=c, value=h)
        cell.font = Font(bold=True, color='FFFFFF')
        cell.fill = HDR_FILL
    r = 4
    for line in ['Taxable value', 'IGST', 'CGST', 'SGST']:
        field, sec = fns[line]
        for m in range(len(keys)):
            if m >= len(ref_vals[line]) - 1:
                break
            ref_v = ref_vals[line][1 + m]
            d = summ_for(keys[m])
            port = None if d is None else num(g(d, 'sup_details', sec, field))
            if port is None and ref_v in (None, 0):
                continue
            ck.cell(row=r, column=1, value=line)
            ck.cell(row=r, column=2, value=MONTHS[m])
            ck.cell(row=r, column=3, value=port).number_format = NUM_FMT
            ck.cell(row=r, column=4, value=ref_v).number_format = NUM_FMT
            ck.cell(row=r, column=5, value=None if port is None else round(port - num(ref_v), 2)).number_format = NUM_FMT
            r += 1
    ck.column_dimensions['A'].width = 18
    for col in 'BCDE':
        ck.column_dimensions[col].width = 18


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', required=True)
    ap.add_argument('--gstin', required=True)
    ap.add_argument('--fy', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--downloads', default=os.path.join(os.path.expanduser('~'), 'Downloads'))
    ap.add_argument('--ref', default=None)
    ap.add_argument('--json', action='store_true', help='write the report as JSON to --out instead of xlsx')
    a = ap.parse_args()

    gstin = a.gstin.strip().upper()
    if not re.fullmatch(r'[0-9A-Z]{15}', gstin):
        sys.exit('invalid GSTIN')
    keys = period_keys(a.fy)

    con = sqlite3.connect('file:' + a.db + '?mode=ro', uri=True)
    rows = dict(con.execute(
        'select period_key, summary_json from gstr3b_portal_summary where client_gstin=? and summary_json is not null',
        (gstin,)).fetchall())
    con.close()
    summ = {k: json.loads(v) for k, v in rows.items()}

    def summ_for(k):
        return summ.get(k)

    filed_cache = {}

    def filed_for(k):
        if k not in filed_cache:
            path = os.path.join(a.downloads, f'GSTR3B_{gstin}_{k[4:6]}{k[:4]}.pdf')
            filed_cache[k] = parse_filed(path)
        return filed_cache[k]

    specs = build_sheet_specs(summ_for, filed_for)
    have = [MONTHS[i] for i, k in enumerate(keys) if k in summ]
    note = 'Months with portal data: ' + (', '.join(have) if have else 'none') + '. Blank = not downloaded yet.'
    if a.json:
        model = {'gstin': gstin, 'fy': a.fy, 'note': note, 'months': MONTHS,
                 'sheets': [{'name': name, 'rows': collect_sheet(spec, keys, summ_for, filed_for)}
                            for name, spec in specs.items()]}
        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        with open(a.out, 'w', encoding='utf-8') as f:
            json.dump(model, f, ensure_ascii=False)
        print('saved ' + a.out)
        return
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name, spec in specs.items():
        ws = wb.create_sheet(title=name[:31])
        write_sheet(ws, [f'GSTIN: {gstin}   FY: {a.fy}', 'Portal GSTR-3B month-wise report', note],
                    spec, keys, summ_for, filed_for)
    if a.ref and os.path.exists(a.ref):
        check_sheet(wb, a.ref, keys, summ_for)
    for ws in wb.worksheets:
        if len(ws.merged_cells.ranges):
            sys.exit(f'merged cells found in {ws.title}')
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    wb.save(a.out)
    print('saved ' + a.out)
    print(note)


if __name__ == '__main__':
    main()
