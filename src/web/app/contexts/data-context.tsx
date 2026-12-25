'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api, type BillInput, type PaymentInput, type SourceInput } from '../lib/api-client';
import { RecurringPayment, PaymentSource, BillAmount } from '../types';

interface DataContextType {
  recurringPayments: RecurringPayment[];
  paymentSources: PaymentSource[];
  // Posted bills and fixed payments' recorded charges, newest first.
  bills: BillAmount[];
  isLoading: boolean;
  // false until the lists have loaded once: empty lists mean nothing yet.
  loaded: boolean;
  // Loading failed. A save that fails rejects instead, for its form to show.
  error: string | null;
  updatePaymentSource: (source: PaymentSource) => Promise<PaymentSource>;
  addPaymentSource: (source: SourceInput) => Promise<PaymentSource>;
  deletePaymentSource: (sourceId: string) => Promise<void>;
  // Takes only the fields that change.
  updateRecurringPayment: (paymentId: string, changes: Partial<PaymentInput>) => Promise<RecurringPayment>;
  addRecurringPayment: (payment: PaymentInput) => Promise<RecurringPayment>;
  deleteRecurringPayment: (paymentId: string) => Promise<void>;
  // paid: false keeps the bill due, for a payment made by hand.
  postBill: (bill: BillInput & { paid?: boolean }) => Promise<void>;
  // Marks a charge of a payment made by hand paid; resolves to it.
  markPaid: (bill: BillInput) => Promise<BillAmount>;
  undoPaid: (billId: string) => Promise<void>;
  // Corrects or confirms a posted bill's amount.
  setBillAmount: (billId: string, amount: number) => Promise<void>;
  deleteBill: (billId: string) => Promise<void>;
  // Loads everything again without the loading screen, so open forms stay.
  reloadData: () => Promise<void>;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

/** The list with this row in its place, or at the end if it is new. */
const withRow = <T extends { id: string }>(rows: T[], row: T): T[] =>
  rows.some(({ id }) => id === row.id) ? rows.map((old) => (old.id === row.id ? row : old)) : [...rows, row];

const without = <T extends { id: string }>(rows: T[], id: string): T[] => rows.filter((row) => row.id !== id);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [recurringPayments, setRecurringPayments] = useState<RecurringPayment[]>([]);
  const [paymentSources, setPaymentSources] = useState<PaymentSource[]>([]);
  const [bills, setBills] = useState<BillAmount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counted, so a slow load never puts old rows back over newer ones.
  const loads = useRef(0);
  const changes = useRef(0);

  // State is only set once the requests settle, never synchronously, so the
  // initial-load effect does not cascade renders.
  const loadAllData = useCallback((): Promise<void> => {
    const load = ++loads.current;
    const attempt = (): Promise<void> => {
      const before = changes.current;
      return Promise.all([api.getPaymentSources(), api.getRecurringPayments(), api.getBills()]).then(
        ([sources, payments, postedBills]) => {
          if (load !== loads.current) return; // a newer load answers
          if (before !== changes.current) return attempt();
          setPaymentSources(sources);
          setRecurringPayments(payments);
          setBills(postedBills);
          setLoaded(true);
          setError(null);
          setIsLoading(false);
        },
      );
    };
    return attempt().catch((error: unknown) => {
      if (load !== loads.current) return;
      console.error('Error loading data:', error);
      setError('Could not load your latest data. What you see may be out of date.');
      setIsLoading(false);
    });
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  /** Runs a change; loads that were already on their way start again. */
  const change = async <T,>(request: Promise<T>): Promise<T> => {
    const result = await request;
    changes.current += 1;
    return result;
  };

  const updatePaymentSource = async (source: PaymentSource) => {
    const saved = await change(api.updatePaymentSource(source.id, source));
    setPaymentSources((current) => withRow(current, saved));
    return saved;
  };

  const addPaymentSource = async (source: SourceInput) => {
    const saved = await change(api.createPaymentSource(source));
    setPaymentSources((current) => withRow(current, saved));
    return saved;
  };

  const deletePaymentSource = async (sourceId: string) => {
    await change(api.deletePaymentSource(sourceId));
    setPaymentSources((current) => without(current, sourceId));
    // The backend detaches the payments that used it.
    setRecurringPayments((current) =>
      current.map((row) => (row.payment_source_id === sourceId ? { ...row, payment_source_id: null } : row)),
    );
  };

  const replacePayment = (payment: RecurringPayment | null) => {
    if (payment) setRecurringPayments((current) => withRow(current, payment));
  };

  // Saving a payment can record or correct its charges on the server, so both
  // load everything again.
  const updateRecurringPayment = async (paymentId: string, input: Partial<PaymentInput>) => {
    const saved = await change(api.updateRecurringPayment(paymentId, input));
    replacePayment(saved);
    await loadAllData();
    return saved;
  };

  const addRecurringPayment = async (input: PaymentInput) => {
    const saved = await change(api.createRecurringPayment(input));
    replacePayment(saved);
    await loadAllData();
    return saved;
  };

  const deleteRecurringPayment = async (paymentId: string) => {
    await change(api.deleteRecurringPayment(paymentId));
    setRecurringPayments((current) => without(current, paymentId));
    setBills((current) => current.filter((bill) => bill.payment_id !== paymentId));
  };

  // Null: the charge is gone.
  const replaceBill = (billId: string, bill: BillAmount | null) =>
    setBills((current) =>
      [...without(current, billId), ...(bill ? [bill] : [])].sort((a, b) => b.due_date.localeCompare(a.due_date)),
    );

  // Post a variable bill's amount; the payment's amount follows the latest bill.
  const postBill = async (input: BillInput & { paid?: boolean }) => {
    const { bill, subscription } = await change(api.postBill(input));
    replaceBill(bill.id, bill);
    replacePayment(subscription);
  };

  const markPaid = async (input: BillInput) => {
    const { bill, subscription } = await change(api.payBill(input));
    replaceBill(bill.id, bill);
    replacePayment(subscription);
    return bill;
  };

  const undoPaid = async (billId: string) => {
    const { bill, subscription } = await change(api.undoPaid(billId));
    replaceBill(billId, bill);
    replacePayment(subscription);
  };

  const setBillAmount = async (billId: string, amount: number) => {
    const { bill, subscription } = await change(api.setBillAmount(billId, amount));
    replaceBill(billId, bill);
    replacePayment(subscription);
  };

  const deleteBill = async (billId: string) => {
    const { subscription } = await change(api.deleteBill(billId));
    replaceBill(billId, null);
    replacePayment(subscription);
  };

  return (
    <DataContext.Provider
      value={{
        recurringPayments,
        paymentSources,
        bills,
        isLoading,
        loaded,
        error,
        updatePaymentSource,
        addPaymentSource,
        deletePaymentSource,
        updateRecurringPayment,
        addRecurringPayment,
        deleteRecurringPayment,
        postBill,
        markPaid,
        undoPaid,
        setBillAmount,
        deleteBill,
        reloadData: loadAllData,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  if (context === undefined) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
}
