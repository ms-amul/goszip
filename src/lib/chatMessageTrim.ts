import mongoose from 'mongoose';
import ChatMessage from '@/models/ChatMessage';
import ChatRoomMessage from '@/models/ChatRoomMessage';
import { deleteStoredMediaAssets } from './mediaStorage';

export const DM_CONVERSATION_CAP = 200;
export const DM_TRIM_BUFFER = 25;
export const ROOM_MESSAGE_CAP = 400;
export const ROOM_TRIM_BUFFER = 30;

const TRIM_SAMPLE_RATE = 1 / 15;

interface TrimmableRow {
  _id: mongoose.Types.ObjectId;
  media?: { id?: string } | null;
}

/**
 * Probabilistically trims a single 1-to-1 DM conversation when it exceeds
 * DM_CONVERSATION_CAP + DM_TRIM_BUFFER. Strictly scoped to (userAId, userBId)
 * so no other user's conversation is ever touched.
 */
export async function maybeTrimConversationMessages(
  userAId: mongoose.Types.ObjectId,
  userBId: mongoose.Types.ObjectId
): Promise<void> {
  if (Math.random() > TRIM_SAMPLE_RATE) return;

  try {
    const scopeFilter = {
      $or: [
        { senderId: userAId, recipientId: userBId },
        { senderId: userBId, recipientId: userAId },
      ],
    };

    const overflow = (await ChatMessage.find(scopeFilter)
      .sort({ sentAt: -1, _id: -1 })
      .skip(DM_CONVERSATION_CAP)
      .limit(200)
      .select('_id media.id')
      .lean()) as unknown as TrimmableRow[];

    if (overflow.length < DM_TRIM_BUFFER) return;

    const idsToDelete = overflow.map(row => row._id);
    const mediaIds = overflow
      .map(row => row.media?.id)
      .filter((id): id is string => Boolean(id && mongoose.isValidObjectId(id)));

    if (mediaIds.length) {
      await deleteStoredMediaAssets({ _id: { $in: mediaIds } });
    }

    await ChatMessage.deleteMany({
      _id: { $in: idsToDelete },
      ...scopeFilter,
    });
  } catch (error) {
    console.error('Conversation batch trim error:', error);
  }
}

/**
 * Probabilistically trims a single chat room when it exceeds
 * ROOM_MESSAGE_CAP + ROOM_TRIM_BUFFER. Strictly scoped to roomId
 * so no other room's messages are ever touched.
 */
export async function maybeTrimRoomMessages(roomId: mongoose.Types.ObjectId): Promise<void> {
  if (Math.random() > TRIM_SAMPLE_RATE) return;

  try {
    const overflow = (await ChatRoomMessage.find({ roomId })
      .sort({ sentAt: -1, _id: -1 })
      .skip(ROOM_MESSAGE_CAP)
      .limit(250)
      .select('_id media.id')
      .lean()) as unknown as TrimmableRow[];

    if (overflow.length < ROOM_TRIM_BUFFER) return;

    const idsToDelete = overflow.map(row => row._id);
    const mediaIds = overflow
      .map(row => row.media?.id)
      .filter((id): id is string => Boolean(id && mongoose.isValidObjectId(id)));

    if (mediaIds.length) {
      await deleteStoredMediaAssets({ _id: { $in: mediaIds } });
    }

    await ChatRoomMessage.deleteMany({
      _id: { $in: idsToDelete },
      roomId,
    });
  } catch (error) {
    console.error('Room batch trim error:', error);
  }
}
