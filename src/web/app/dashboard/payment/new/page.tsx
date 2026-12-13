'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PaymentKind } from '../../../lib/bills';
import { useNotice } from '../../../components/ui/notice';
import { paymentHref, safeFrom } from '../../routes';
import PaymentForm from '../payment-form';
import BackLink from '../back-link';

function NewPaymentPage() {
  const params = useSearchParams();
  const from = safeFrom(params.get('from'));
  const router = useRouter();
  const { notify, highlight } = useNotice();
  const [kind, setKind] = useState<PaymentKind>('subscription');
  const title = kind === 'bill' ? 'New bill' : 'New subscription';

  return (
    <div className="max-w-[640px] mx-auto pb-8">
      <BackLink from={from} />
      <h1 className="font-display font-extrabold text-[clamp(32px,5vw,40px)] leading-[1.05] tracking-[-0.03em] mt-2 mb-5">
        {title}
      </h1>
      <div className="card px-7 py-6 max-sm:px-5">
        <PaymentForm
          formId="new-payment"
          label={title}
          cancelHref={from}
          onKindChange={setKind}
          onSaved={(saved) => {
            if (saved.kind === 'bill' && saved.amount_type === 'variable') {
              // A bill that varies opens its page, ready for its earlier bills.
              notify(`Added ${saved.name}. Post its earlier bills here.`);
              router.replace(paymentHref(saved.id, from));
            } else {
              notify(`Added ${saved.name}`);
              highlight(saved.id);
              router.push(from);
            }
          }}
        />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <NewPaymentPage />
    </Suspense>
  );
}
