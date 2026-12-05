'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Banknote, CircleCheck, Download, HeartHandshake, QrCode, X } from 'lucide-react';
import type { TransitBooking } from '@/types';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';

interface TransitDonationModalProps {
  booking: TransitBooking;
  onClose: () => void;
}

const PRESETS = [5, 10, 20, 50];
const selectionClass = 'min-h-12 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-800 hover:border-orange-300 hover:bg-orange-50/40 aria-pressed:border-orange-500 aria-pressed:bg-orange-50 aria-pressed:text-orange-950';

function formatPaymentTime(timestamp: string) {
  return new Date(timestamp).toLocaleString('en-MY', { dateStyle: 'medium', timeStyle: 'short' });
}

function downloadReceipt(amount: number, timestamp: string, method: 'cash' | 'qr') {
  const lines = [
    'Beautiful Gate Seremban Foundation',
    'Payment Successful',
    `Amount: RM ${amount.toFixed(2)}`,
    `Time: ${formatPaymentTime(timestamp)}`,
    `Payment method: ${method === 'cash' ? 'Cash to Driver' : 'DuitNow / Online QR'}`,
  ];
  const escapePdfText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT\n/F1 16 Tf\n72 720 Td\n(${escapePdfText(lines[0])}) Tj\n/F1 13 Tf\n0 -32 Td\n(${escapePdfText(lines[1])}) Tj\n/F1 11 Tf\n0 -36 Td\n(${escapePdfText(lines[2])}) Tj\n0 -20 Td\n(${escapePdfText(lines[3])}) Tj\n0 -20 Td\n(${escapePdfText(lines[4])}) Tj\nET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${new TextEncoder().encode(stream).length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets[index + 1] = pdf.length; pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'beautiful-gate-payment-receipt.pdf';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TransitDonationModal({ booking, onClose }: TransitDonationModalProps) {
  const { recordDonation } = useApp();
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [preset, setPreset] = useState<number | null>(booking.donation?.amount ?? 10);
  const [customValue, setCustomValue] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'qr'>(booking.donation?.method ?? 'cash');
  const [isSuccess, setIsSuccess] = useState(Boolean(booking.donation));
  const [confirmedAt, setConfirmedAt] = useState(booking.donation?.timestamp ?? new Date().toISOString());

  const amount = preset ?? Number(customValue);
  const validAmount = Number.isFinite(amount) && amount > 0;

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="transit-donation-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-neutral-200 bg-white text-neutral-950 shadow-xl backdrop:bg-neutral-950/45"
    >
      <div className="flex items-center gap-3 border-b border-orange-100 bg-linear-to-br from-orange-50 via-amber-50/60 to-white px-4 py-3 sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-800">
          <HeartHandshake className="size-5" aria-hidden="true" />
        </span>
        <h2 id="transit-donation-title" className="flex-1 text-lg font-bold tracking-tight">
          {t('donation.title', 'Voluntary Transit Donation')}
        </h2>
        <button type="button" onClick={onClose} aria-label={t('donation.close', 'Close')} className="grid size-11 shrink-0 place-items-center rounded-full text-neutral-700 hover:bg-orange-100">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>

      {isSuccess ? (
        <div className="space-y-4 p-4 sm:p-5">
          <div role="status" className="rounded-2xl bg-emerald-50 px-4 py-6 text-center">
            <span className="mx-auto grid size-20 place-items-center rounded-full border-0 bg-emerald-500 text-white shadow-lg shadow-emerald-200 ring-0">
              <CircleCheck className="size-12" strokeWidth={2.5} aria-hidden="true" />
            </span>
            <h3 className="mt-4 text-2xl font-bold tracking-tight">{t('donation.paymentSuccessful', 'Payment Successful')}</h3>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
            <dl className="divide-y divide-neutral-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-3 first:pt-0"><dt className="text-neutral-500">{t('donation.amount', 'Amount')}</dt><dd className="text-lg font-bold tabular-nums">RM {amount.toFixed(2)}</dd></div>
              <div className="flex items-center justify-between gap-4 py-3"><dt className="text-neutral-500">{t('donation.time', 'Time')}</dt><dd className="text-right font-medium">{formatPaymentTime(confirmedAt)}</dd></div>
              <div className="flex items-center justify-between gap-4 py-3 last:pb-0"><dt className="text-neutral-500">{t('donation.paymentMethod', 'Payment Method')}</dt><dd className="font-medium">{paymentMethod === 'cash' ? t('donation.cashShort', 'Cash to Driver') : t('donation.qrShort', 'DuitNow / Online QR')}</dd></div>
            </dl>
          </div>
          <button type="button" onClick={() => downloadReceipt(amount, confirmedAt, paymentMethod)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 text-sm font-semibold hover:bg-neutral-100">
            <Download className="size-4" aria-hidden="true" />
            {t('donation.downloadReceipt', 'Download PDF Receipt')}
          </button>
        </div>
      ) : (
        <form
          className="space-y-5 p-4 sm:p-5"
          onSubmit={event => {
            event.preventDefault();
            if (!validAmount) return;
            recordDonation(booking.id, amount, paymentMethod);
            setConfirmedAt(new Date().toISOString());
            setIsSuccess(true);
          }}
        >
          <fieldset>
            <legend className="font-semibold">{t('donation.selectAmount', 'Select Donation Amount')}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRESETS.map(value => (
                <button key={value} type="button" aria-pressed={value === preset} className={selectionClass} onClick={() => { setPreset(value); setCustomValue(''); }}>
                  RM {value}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={customValue}
              onChange={event => { setPreset(null); setCustomValue(event.target.value); }}
              aria-label={t('donation.customAmount', 'Custom Amount (RM)')}
              placeholder={t('donation.customAmount', 'Custom Amount (RM)')}
              className="mt-2 min-h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-orange-600 focus:outline-orange-600"
            />
          </fieldset>

          <fieldset>
            <legend className="font-semibold">{t('donation.chooseMethod', 'Choose Payment Method')}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={paymentMethod === 'cash'} onClick={() => setPaymentMethod('cash')} className={`${selectionClass} flex items-center gap-2 py-2 text-left`}>
                <Banknote className="size-5 shrink-0 text-orange-800" aria-hidden="true" />
                {t('donation.cashOption', 'Pay Cash to Driver')}
              </button>
              <button type="button" aria-pressed={paymentMethod === 'qr'} onClick={() => setPaymentMethod('qr')} className={`${selectionClass} flex items-center gap-2 py-2 text-left`}>
                <QrCode className="size-5 shrink-0 text-orange-800" aria-hidden="true" />
                {t('donation.qrOption', 'DuitNow / Online QR')}
              </button>
            </div>
          </fieldset>

          {paymentMethod === 'cash' ? null : (
            <div className="space-y-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-4 text-center">
              <p className="text-sm font-semibold">{t('donation.scanDuitNowQR', 'Scan DuitNow QR with Bank or e-Wallet')}</p>
              <Image
                src="/images/beautiful-gate-duitnow-qr.png"
                alt="Beautiful Gate Seremban Foundation DuitNow QR Code"
                width={260}
                height={368}
                className="mx-auto h-auto w-full max-w-[230px] rounded-xl"
              />
            </div>
          )}

          <button type="submit" disabled={!validAmount} className="min-h-12 w-full rounded-xl bg-orange-700 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-50">
            {paymentMethod === 'cash' ? t('donation.confirmCash', 'Pay Cash') : t('donation.confirmQR', 'Confirm Payment')}
          </button>
        </form>
      )}
    </dialog>
  );
}
