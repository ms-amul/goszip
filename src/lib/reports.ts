export const REPORT_CATEGORIES = [
  'Harassment',
  'Spam',
  'Inappropriate Content',
  'Impersonation',
  'Other',
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export type ReportSource = 'dm' | 'room' | 'user_list';
export type ReportStatus = 'open' | 'escalated' | 'dismissed' | 'resolved';
