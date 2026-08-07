/**
 * Finance constants — deliberately OUTSIDE app/actions/finance.actions.ts.
 *
 * WHY THIS FILE EXISTS
 * `TRANSACTION_TYPE` lived in finance.actions.ts, which carries the
 * `'use server'` directive. Every export from such a module is compiled into a
 * network-callable Server Action reference, not a plain value. A Client
 * Component importing it therefore received an action proxy, and reading
 * `TRANSACTION_TYPE.receivable` off that proxy yielded `undefined` — silently
 * breaking every receivable/payable filter in FinancialLedger.tsx and
 * ExecutiveVault.tsx rather than throwing somewhere obvious.
 *
 * `tsc` does not catch this: the types are correct, only the runtime
 * representation changes. Interfaces and `type` aliases may stay in a
 * 'use server' file safely — they are erased at compile time and never become
 * actions. Runtime VALUES may not. That is the whole distinction.
 *
 * Anything value-shaped and shared between server actions and client
 * components belongs here, not there.
 */

/**
 * Discriminator for public.financials.transaction_type.
 * Values must match the column's CHECK constraint exactly.
 */
export const TRANSACTION_TYPE = {
  receivable: 'receivable',
  payable: 'payable',
} as const;

export type TransactionType = typeof TRANSACTION_TYPE[keyof typeof TRANSACTION_TYPE];
