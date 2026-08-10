/**
 * Zero-dependency CSV export.
 *
 * Entirely client-side: rows are already in memory, serialised to a Blob, and
 * handed to the browser via an object URL. Nothing is POSTed anywhere — a
 * financial ledger must never round-trip through a third-party formatting
 * service to produce a download.
 *
 * Deliberately NOT a 'use server' module: every export here is a plain
 * synchronous function, and a Server Action boundary would both break them
 * and send the payload over the network to come straight back.
 */

/**
 * Escapes one value per RFC 4180.
 *
 * A naive `values.join(',')` corrupts the file the first time a vendor name
 * contains a comma — every subsequent column on that row shifts left, silently
 * misattributing amounts. Three rules, all required:
 *   • wrap in quotes when the value contains a comma, quote, CR or LF
 *   • double any embedded quote ("" is the escape, not \")
 *   • null/undefined become empty, never the literal "null"
 */
function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return '';

  const str = String(value);
  if (str === '') return '';

  // Leading =, +, - or @ make spreadsheet software evaluate the cell as a
  // formula. A vendor named "=cmd|..." becomes a CSV-injection payload the
  // moment the file is opened in Excel. Prefixing a tab neutralises the
  // formula while displaying identically.
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
  const guarded = needsFormulaGuard ? `\t${str}` : str;

  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

/** Builds an RFC 4180 document from headers + rows. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvValue).join(','),
    ...rows.map(row => row.map(escapeCsvValue).join(',')),
  ];
  // CRLF per the spec — Excel on Windows treats bare LF inconsistently.
  return lines.join('\r\n');
}

/**
 * Triggers a local download. No navigation, no new tab.
 *
 * The BOM is not decoration: without it Excel decodes UTF-8 as the system
 * codepage, and 'GH₵' renders as mojibake in every amount column.
 */
export function downloadCsv(filename: string, csv: string): void {
  if (typeof window === 'undefined') return;

  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();

  // Deferred: revoking synchronously can cancel the download in some browsers
  // before they have finished reading the blob.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Row shape the ledger exporter consumes. Structural, so it accepts FinancialRow. */
export interface ExportableFinancialRow {
  transaction_type: string;
  category: string | null;
  entity_name: string;
  amount: number;
  status: string;
  due_date: string | null;
  payment_due_date: string | null;
  department?: string | null;
  created_at: string;
}

/** ISO timestamp -> YYYY-MM-DD. Empty for null/unparseable, never 'Invalid Date'. */
function isoDay(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/**
 * Serialises ledger rows and starts the download.
 *
 * `Overdue` is written as a DERIVED column rather than read from `status`,
 * matching the on-screen badge — status only ever holds Paid/Pending, so an
 * export that omitted this would disagree with what the operator is looking at.
 *
 * Amount is emitted as a bare number, unformatted: 'GH₵1,200.00' is a string
 * to a spreadsheet and cannot be summed. Currency is stated in the header
 * instead.
 */
export function exportFinancialsToCsv(
  rows: ExportableFinancialRow[],
  isOverdue: (status: string, paymentDueDate: string | null) => boolean,
  filenamePrefix = 'digital-point-ledger'
): void {
  const headers = [
    'Type',
    'Entity',
    'Category',
    'Amount (GHS)',
    'Status',
    'Overdue',
    'Transaction Date',
    'Payment Due',
    'Department',
    'Recorded',
  ];

  const body = rows.map(r => [
    r.transaction_type === 'receivable' ? 'Receivable' : 'Payable',
    r.entity_name,
    r.category,
    Number.isFinite(Number(r.amount)) ? Number(r.amount).toFixed(2) : '',
    r.status,
    isOverdue(r.status, r.payment_due_date) ? 'Yes' : 'No',
    isoDay(r.due_date),
    r.payment_due_date ?? '',
    r.department ?? '',
    isoDay(r.created_at),
  ]);

  const stamp = new Date().toISOString().slice(0, 10);
  downloadCsv(`${filenamePrefix}-${stamp}.csv`, toCsv(headers, body));
}
