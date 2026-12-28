import mongoose from 'mongoose';
import { GUEST_TTL_FALLBACK_SECONDS } from '@/lib/guestAccountPolicy';

const ChatroomUserSchema = new mongoose.Schema({
  username: { type: String, required: true, trim: true, minlength: 3, maxlength: 24 },
  passwordHash: { type: String, required: true, select: false },
  isGuest: { type: Boolean, default: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  profileImage: { type: String, trim: true, maxlength: 500, default: '' },
  gender: { type: String, enum: ['male', 'female', 'trans', 'other', ''], default: '' },
  status: { type: String, enum: ['free', 'offline', 'dnd'], default: 'free' },
  bio: { type: String, trim: true, maxlength: 140, default: '' },
  dateOfBirth: { type: Date, default: null },
  badges: { type: [String], enum: ['commander', 'queen', 'verified', 'vip', 'top_contributor', 'mentor', 'early_member', 'assistant', 'moderator'], default: [] },
  autoReplyEnabled: { type: Boolean, default: false },
  lastIp: { type: String, default: '', select: false },
  adminTweaked: { type: Boolean, default: false },
  lastIpLocation: {
    city: { type: String, default: '' },
    region: { type: String, default: '' },
    country: { type: String, default: '' },
    latitude: { type: String, default: '' },
    longitude: { type: String, default: '' },
    organization: { type: String, default: '' }
  },
  lastActive: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});

ChatroomUserSchema.index({ username: 1 }, { unique: true });
ChatroomUserSchema.index({ lastActive: -1 });
ChatroomUserSchema.index({ isGuest: 1, lastActive: 1 });
ChatroomUserSchema.index(
  { lastActive: 1 },
  { expireAfterSeconds: GUEST_TTL_FALLBACK_SECONDS, partialFilterExpression: { isGuest: true } }
);
ChatroomUserSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: GUEST_TTL_FALLBACK_SECONDS, partialFilterExpression: { isGuest: true, lastActive: null } }
);
ChatroomUserSchema.index({ createdAt: -1 });

const cachedUserModel = mongoose.models.ChatroomUser;
if (cachedUserModel) {
  if (!cachedUserModel.schema.path('adminTweaked')) {
    cachedUserModel.schema.add({
      adminTweaked: { type: Boolean, default: false },
    });
  }
  if (!cachedUserModel.schema.path('bio')) {
    cachedUserModel.schema.add({
      bio: { type: String, trim: true, maxlength: 140, default: '' },
    });
  }
}

export default cachedUserModel || mongoose.model('ChatroomUser', ChatroomUserSchema, 'chatroom_users');
