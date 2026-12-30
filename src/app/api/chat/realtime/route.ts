import { upgradeWebSocket } from '@vercel/functions';
import type { NextRequest } from 'next/server';
import { getRequestNetworkInfo } from '@/lib/networkInfo';
import {
  attachRealtimeSocket,
  REALTIME_MAX_PAYLOAD_BYTES,
  type RealtimeSocketConnection,
} from '@/lib/realtimeSocketHandler';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const network = getRequestNetworkInfo(request);
  return upgradeWebSocket(
    (webSocket) => {
      attachRealtimeSocket(webSocket as unknown as RealtimeSocketConnection, network);
    },
    { maxPayload: REALTIME_MAX_PAYLOAD_BYTES }
  );
}
