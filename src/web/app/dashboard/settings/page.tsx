'use client';

import { Suspense, useState } from 'react';
import { useData } from '../../contexts/data-context';
import { useSettings } from '../../contexts/settings-context';
import { PaymentSource } from '../../types';
import { DISPLAY_CURRENCIES } from '../../lib/money';
import Button from '../../components/ui/button';
import ChipGroup from '../../components/ui/chip-group';
import { FLASH_CLASS, useNotice } from '../../components/ui/notice';
import SourceForm from '../source-form';
import LoadingAnimation from '../../components/loading-animation';
import AiAccess from './ai-access';
import GoogleTasks from './google-tasks';

const TYPE_LABEL: Record<PaymentSource['type'], string> = {
  credit_card: 'Credit card',
  debit_card: 'Debit card',
  bank_account: 'Bank account',
};

export default function Settings() {
  const { paymentSources, recurringPayments, isLoading, error } = useData();
  const { rates, displayCurrency, setDisplayCurrency } = useSettings();
  const { notify, highlight, highlightedId } = useNotice();
  // The source being edited in place, 'new' while adding one; one at a time.
  const [editingId, setEditingId] = useState<string | null>(null);

  const subscriptionCount = (sourceId: string) =>
    recurringPayments.filter((payment) => payment.payment_source_id === sourceId).length;

  const done = () => setEditingId(null);

  if (isLoading) {
    return (
      <div className="text-center py-16">
        <LoadingAnimation size="large" />
      </div>
    );
  }

  const usdToInr = rates?.rates?.INR;

  return (
    <div className="max-w-2xl">
      {error && (
        <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}

      <section className="mb-10">
        <h2 className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
          Payment sources
        </h2>
        {editingId === 'new' && (
          <div className="mb-3.5">
            <SourceForm
              idPrefix="new-source"
              onSaved={(created) => {
                done();
                notify(`Added ${created.name}`);
                highlight(created.id);
              }}
              onCancel={done}
            />
          </div>
        )}
        {paymentSources.length === 0 ? (
          editingId !== 'new' && (
            <p className="text-muted text-sm card px-5 py-6 mb-3.5">
              No payment sources yet. They are optional — a subscription never requires one.
            </p>
          )
        ) : (
          <div className="card p-1.5 mb-3.5">
            {paymentSources.map((source, index) => {
              const count = subscriptionCount(source.id);
              if (editingId === source.id) {
                return (
                  <div key={source.id} className="p-1">
                    <SourceForm
                      source={source}
                      idPrefix={`source-${source.id}`}
                      onSaved={(saved) => {
                        done();
                        notify('Saved');
                        highlight(saved.id);
                      }}
                      onCancel={done}
                      onDeleted={() => {
                        done();
                        notify(`Deleted ${source.name}`);
                      }}
                    />
                  </div>
                );
              }
              return (
                <button
                  key={source.id}
                  type="button"
                  onClick={() => setEditingId(source.id)}
                  aria-label={`${source.name}, ${TYPE_LABEL[source.type]} ···${source.identifier}. Edit`}
                  className={`w-full grid grid-cols-[44px_1fr_auto] items-center gap-3.5 px-3.5 py-3 rounded-[20px] text-left cursor-pointer hover:bg-hover transition-colors ${
                    index > 0 ? 'mt-0.5' : ''
                  } ${highlightedId === source.id ? FLASH_CLASS : ''}`}
                >
                  <span className="w-11 h-11 rounded-[14px] bg-accent-soft text-accent-deep font-mono font-medium text-[10px] tracking-widest flex items-center justify-center">
                    {source.type === 'bank_account' ? 'BANK' : 'CARD'}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold truncate">{source.name}</span>
                    <span className="block text-[12.5px] text-muted">
                      {TYPE_LABEL[source.type]} · {count} subscription{count === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="font-mono tnum font-medium text-muted">
                    ···{source.identifier}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {editingId !== 'new' && (
          <Button variant="ghost" onClick={() => setEditingId('new')}>
            + Add payment source
          </Button>
        )}
        <p className="text-xs text-muted mt-2.5">
          Deleting a source detaches it from its subscriptions; the subscriptions stay.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
          Display currency
        </h2>
        <ChipGroup
          aria-label="Display currency"
          options={DISPLAY_CURRENCIES.map((currency) => ({ value: currency, label: currency }))}
          value={displayCurrency as (typeof DISPLAY_CURRENCIES)[number]}
          onChange={setDisplayCurrency}
        />
        <p className="text-xs text-muted mt-2.5">
          Totals and normalized amounts convert to this currency. Each subscription keeps its own
          billing currency.
          {usdToInr &&
            rates &&
            ` Rates refresh daily (1 USD = ₹${usdToInr.toFixed(2)}, as of ${new Date(
              rates.fetched_at,
            ).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}).`}
        </p>
      </section>

      {/* Reads the address: Suspense keeps the rest of the page static. */}
      <Suspense>
        <GoogleTasks />
      </Suspense>

      <AiAccess />
    </div>
  );
}
