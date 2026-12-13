'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from '../components/auth/auth-provider';
import { api } from '../lib/api-client';
import { RecurringPayment, PaymentSource, BillAmount } from '../types';

interface DataContextType {
  recurringPayments: RecurringPayment[];
  paymentSources: PaymentSource[];
  // Posted bills of variable bills, newest due date first.
  bills: BillAmount[];
  isLoading: boolean;
  error: string | null;
  updatePaymentSource: (updatedSource: PaymentSource) => Promise<void>;
  addPaymentSource: (newSource: Omit<PaymentSource, 'id' | 'user_id' | 'created_at'>) => Promise<PaymentSource>;
  deletePaymentSource: (sourceId: string) => Promise<void>;
  // Both resolve to the saved row (null if the server returned none).
  updateRecurringPayment: (paymentId: string, updatedPayment: Omit<RecurringPayment, 'id' | 'user_id' | 'created_at'>) => Promise<RecurringPayment | null>;
  addRecurringPayment: (newPayment: Omit<RecurringPayment, 'id' | 'user_id' | 'created_at'>) => Promise<RecurringPayment | null>;
  deleteRecurringPayment: (paymentId: string) => Promise<boolean>;
  postBill: (bill: { payment_id: string; amount: number; due_date: string }) => Promise<void>;
  deleteBill: (billId: string) => Promise<void>;
  refreshData: () => Promise<void>;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [recurringPayments, setRecurringPayments] = useState<RecurringPayment[]>([]);
  const [paymentSources, setPaymentSources] = useState<PaymentSource[]>([]);
  const [bills, setBills] = useState<BillAmount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Loads everything for the signed-in user. State is only set once the
  // requests settle, never synchronously, so the initial-load effect does not
  // cascade renders.
  const loadAllData = useCallback((): Promise<void> => {
    if (!user) {
      return Promise.resolve().then(() => {
        setRecurringPayments([]);
        setPaymentSources([]);
        setBills([]);
        setIsLoading(false);
      });
    }
    return Promise.all([api.getPaymentSources(), api.getRecurringPayments(), api.getBills()])
      .then(
        ([sources, payments, postedBills]) => {
          setPaymentSources(sources);
          setRecurringPayments(payments);
          setBills(postedBills);
          setError(null);
        },
        (error: unknown) => {
          console.error('Error loading data:', error);
          setError('Failed to load data. Please try again.');
        },
      )
      .finally(() => setIsLoading(false));
  }, [user]);

  // Initial data load
  useEffect(() => {
    loadAllData();
  }, [user, loadAllData]);

  // Update a payment source
  const updatePaymentSource = async (updatedSource: PaymentSource) => {
    try {
      setError(null);
      
      const data = await api.updatePaymentSource(updatedSource.id, {
        name: updatedSource.name,
        type: updatedSource.type,
        identifier: updatedSource.identifier
      });
      
      if (data) {
        setPaymentSources(
          paymentSources.map(source => 
            source.id === updatedSource.id ? data : source
          )
        );
      }
    } catch (error: unknown) {
      console.error('Error updating payment source:', error);
      setError('Failed to update payment source. Please try again.');
      throw error;
    }
  };

  // Add a new payment source; returns the created source
  const addPaymentSource = async (newSource: Omit<PaymentSource, 'id' | 'user_id' | 'created_at'>) => {
    try {
      setError(null);

      const data = await api.createPaymentSource({
        name: newSource.name,
        type: newSource.type,
        identifier: newSource.identifier
      });

      setPaymentSources([...paymentSources, data]);
      return data;
    } catch (error: unknown) {
      console.error('Error adding payment source:', error);
      setError('Failed to add payment source. Please try again.');
      throw error;
    }
  };

  // Delete a payment source
  const deletePaymentSource = async (sourceId: string) => {
    try {
      setError(null);
      
      await api.deletePaymentSource(sourceId);
      
      setPaymentSources(
        paymentSources.filter(source => source.id !== sourceId)
      );
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to delete payment source. Please try again.';
      console.error('Error deleting payment source:', error);
      setError(errorMessage);
      throw error;
    }
  };

  // Update a recurring payment
  const updateRecurringPayment = async (paymentId: string, updatedPayment: Omit<RecurringPayment, 'id' | 'user_id' | 'created_at'>) => {
    try {
      setError(null);
      
      const data = await api.updateRecurringPayment(paymentId, {
        name: updatedPayment.name,
        amount: updatedPayment.amount,
        currency: updatedPayment.currency,
        frequency: updatedPayment.frequency,
        payment_source_id: updatedPayment.payment_source_id,
        start_date: updatedPayment.start_date,
        category: updatedPayment.category,
        kind: updatedPayment.kind,
        amount_type: updatedPayment.amount_type
      });
      
      if (data) {
        setRecurringPayments(
          recurringPayments.map(payment => 
            payment.id === paymentId ? data : payment
          )
        );
        await reloadBillsFor(data);
        return data;
      }
      return null;
    } catch (error: unknown) {
      console.error('Error updating recurring payment:', error);
      setError('Failed to update recurring payment. Please try again.');
      throw error;
    }
  };

  // Add a new recurring payment
  const addRecurringPayment = async (newPayment: Omit<RecurringPayment, 'id' | 'user_id' | 'created_at'>) => {
    try {
      setError(null);
      
      const data = await api.createRecurringPayment({
        name: newPayment.name,
        amount: newPayment.amount,
        currency: newPayment.currency,
        frequency: newPayment.frequency,
        payment_source_id: newPayment.payment_source_id,
        start_date: newPayment.start_date,
        category: newPayment.category,
        kind: newPayment.kind,
        amount_type: newPayment.amount_type
      });
      
      if (data) {
        setRecurringPayments([...recurringPayments, data]);
        await reloadBillsFor(data);
        return data;
      }
      return null;
    } catch (error: unknown) {
      console.error('Error adding recurring payment:', error);
      setError('Failed to add recurring payment. Please try again.');
      throw error;
    }
  };

  // Delete a recurring payment
  const deleteRecurringPayment = async (paymentId: string) => {
    try {
      setError(null);
      
      await api.deleteRecurringPayment(paymentId);
      
      setRecurringPayments(
        recurringPayments.filter(payment => payment.id !== paymentId)
      );
      setBills((current) => current.filter((bill) => bill.payment_id !== paymentId));
      return true;
    } catch (error: unknown) {
      console.error('Error deleting recurring payment:', error);
      setError('Failed to delete recurring payment. Please try again.');
      throw error;
    }
  };

  // Saving a variable bill records or corrects its latest bill server-side.
  const reloadBillsFor = async (payment: RecurringPayment) => {
    if (payment.amount_type !== 'variable') return;
    try {
      setBills(await api.getBills());
    } catch (error: unknown) {
      console.error('Error reloading bills:', error);
    }
  };

  const replacePayment = (payment: RecurringPayment | null) => {
    if (!payment) return;
    setRecurringPayments((current) => current.map((row) => (row.id === payment.id ? payment : row)));
  };

  // Post a variable bill's amount; the payment's amount follows the latest bill.
  const postBill = async (input: { payment_id: string; amount: number; due_date: string }) => {
    const { bill, subscription } = await api.postBill(input);
    setBills((current) =>
      [...current.filter((row) => row.id !== bill.id), bill].sort((a, b) =>
        b.due_date.localeCompare(a.due_date),
      ),
    );
    replacePayment(subscription);
  };

  const deleteBill = async (billId: string) => {
    const { subscription } = await api.deleteBill(billId);
    setBills((current) => current.filter((bill) => bill.id !== billId));
    replacePayment(subscription);
  };

  // Refresh all data
  const refreshData = async () => {
    setIsLoading(true);
    await loadAllData();
  };

  return (
    <DataContext.Provider
      value={{
        recurringPayments,
        paymentSources,
        bills,
        isLoading,
        error,
        updatePaymentSource,
        addPaymentSource,
        deletePaymentSource,
        updateRecurringPayment,
        addRecurringPayment,
        deleteRecurringPayment,
        postBill,
        deleteBill,
        refreshData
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