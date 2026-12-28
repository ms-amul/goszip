'use client';

import { useState, type FormEvent } from 'react';
import { Check, Flag, LoaderCircle } from 'lucide-react';
import GlassDrawer from './GlassDrawer';
import { REPORT_CATEGORIES, type ReportCategory, type ReportSource } from '@/lib/reports';

export interface ReportTarget {
  reportedUserId: string;
  reportedUsername: string;
  source: ReportSource;
  roomId?: string;
  messageId?: string;
  messageText?: string;
}

export default function ReportDrawerModal({
  target,
  token,
  onClose,
}: {
  target: ReportTarget;
  token: string;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<ReportCategory>('Harassment');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || submitted) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportedUserId: target.reportedUserId,
          reportedUsername: target.reportedUsername,
          source: target.source,
          ...(target.roomId ? { roomId: target.roomId } : {}),
          ...(target.messageId ? { messageId: target.messageId } : {}),
          ...(target.messageText ? { messageText: target.messageText } : {}),
          category,
          details: details.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Unable to submit report.');
      }
      setSubmitted(true);
      window.setTimeout(() => onClose(), 850);
    } catch (submitErr) {
      setError(submitErr instanceof Error ? submitErr.message : 'Network error.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GlassDrawer
      title={`Report ${target.reportedUsername}`}
      eyebrow="Sent privately to moderators"
      ariaLabel={`Report ${target.reportedUsername}`}
      leading={
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 text-[var(--danger)]">
          <Flag className="h-4 w-4" />
        </span>
      }
      onClose={onClose}
    >

        {target.messageText && (
          <div className="mt-3 rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <p className="line-clamp-2 italic">&ldquo;{target.messageText}&rdquo;</p>
          </div>
        )}

        {submitted ? (
          <div className="mt-5 flex flex-col items-center gap-2 py-4 text-center">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--success)]/15 text-[var(--success)]">
              <Check className="h-5 w-5" />
            </span>
            <p className="text-sm font-semibold text-[var(--text-primary)]">Report submitted</p>
            <p className="text-xs text-[var(--text-secondary)]">Thank you for helping keep GosZip safe.</p>
          </div>
        ) : (
          <form onSubmit={event => void handleSubmit(event)} className="mt-4 space-y-3.5">
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Select a reason</p>
              <div className="flex flex-wrap gap-1.5">
                {REPORT_CATEGORIES.map(item => {
                  const active = category === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCategory(item)}
                      className={`rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--danger)] bg-[var(--danger)]/15 text-[var(--danger)]'
                          : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Additional details (optional)
              </span>
              <textarea
                rows={2}
                maxLength={400}
                value={details}
                onChange={event => setDetails(event.target.value)}
                placeholder="Add context for moderators…"
                className="w-full resize-none rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-2.5 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)] sm:text-xs"
              />
            </label>

            {error && (
              <p role="alert" className="text-xs text-[var(--danger)]">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-[9px] border border-[var(--glass-border)] px-3.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-9 items-center gap-1.5 rounded-[9px] bg-[var(--danger)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {submitting && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                <span>{submitting ? 'Submitting…' : 'Submit Report'}</span>
              </button>
            </div>
          </form>
        )}
    </GlassDrawer>
  );
}
