import mongoose from 'mongoose';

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

const ReportSchema = new mongoose.Schema({
  reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatroomUser', required: true },
  reporterUsername: { type: String, required: true },
  reportedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatroomUser', required: true, index: true },
  reportedUsername: { type: String, required: true },
  source: { type: String, enum: ['dm', 'room', 'user_list'], required: true },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatroomRoom', default: null },
  messageId: { type: String, default: '' },
  messageText: { type: String, default: '', maxlength: 500 },
  category: { type: String, enum: REPORT_CATEGORIES, required: true },
  details: { type: String, default: '', maxlength: 400 },
  status: { type: String, enum: ['open', 'escalated', 'dismissed', 'resolved'], default: 'open', index: true },
  escalatedById: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatroomUser', default: null },
  escalatedByUsername: { type: String, default: '' },
  escalatedAt: { type: Date, default: null },
  escalationNote: { type: String, default: '', maxlength: 300 },
  resolvedById: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatroomUser', default: null },
  resolvedByUsername: { type: String, default: '' },
  resolvedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now, index: true },
});

ReportSchema.index({ status: 1, createdAt: -1 });
ReportSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.models.ChatroomReport ||
  mongoose.model('ChatroomReport', ReportSchema, 'chatroom_reports');
