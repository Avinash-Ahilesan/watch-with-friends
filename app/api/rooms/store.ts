import { Redis } from "@upstash/redis";

interface PeerInfo {
  peerId: string;
  name: string;
  timestamp: number;
}

interface RoomData {
  peers: Record<string, PeerInfo>;
  lastCleanup: number;
}

const PEER_TIMEOUT = 30000; // 30 seconds
const ROOM_TTL = 3600; // 1 hour TTL for rooms

// Initialize Redis client using Vercel KV environment variables
const redis = new Redis({
  url: process.env.KV_REST_API_URL!,
  token: process.env.KV_REST_API_TOKEN!,
});

function getRoomKey(roomCode: string): string {
  return `room:${roomCode}`;
}

async function getRoom(roomCode: string): Promise<RoomData | null> {
  try {
    const key = getRoomKey(roomCode);
    console.log("[Redis] Getting room:", key);
    const room = await redis.get<RoomData>(key);
    console.log("[Redis] Got room:", room ? `${Object.keys(room.peers).length} peers` : "null");
    return room;
  } catch (error) {
    console.error("[Redis] Error getting room:", error);
    return null;
  }
}

async function setRoom(roomCode: string, room: RoomData): Promise<void> {
  try {
    const key = getRoomKey(roomCode);
    console.log("[Redis] Setting room:", key, "with", Object.keys(room.peers).length, "peers");
    await redis.set(key, room, { ex: ROOM_TTL });
    console.log("[Redis] Room saved successfully");
  } catch (error) {
    console.error("[Redis] Error setting room:", error);
  }
}

async function deleteRoom(roomCode: string): Promise<void> {
  try {
    await redis.del(getRoomKey(roomCode));
  } catch (error) {
    console.error("Error deleting room from Redis:", error);
  }
}

function cleanupStalePeers(room: RoomData): RoomData {
  const now = Date.now();
  const cleanedPeers: Record<string, PeerInfo> = {};

  for (const [peerId, peer] of Object.entries(room.peers)) {
    if (now - peer.timestamp <= PEER_TIMEOUT) {
      cleanedPeers[peerId] = peer;
    }
  }

  return {
    peers: cleanedPeers,
    lastCleanup: now,
  };
}

export const roomStore = {
  async joinRoom(
    roomCode: string,
    peerId: string,
    name: string
  ): Promise<PeerInfo[]> {
    let room = await getRoom(roomCode);

    if (!room) {
      room = {
        peers: {},
        lastCleanup: Date.now(),
      };
    }

    // Cleanup stale peers first
    room = cleanupStalePeers(room);

    // Add new peer
    room.peers[peerId] = {
      peerId,
      name,
      timestamp: Date.now(),
    };

    await setRoom(roomCode, room);

    return Object.values(room.peers);
  },

  async leaveRoom(roomCode: string, peerId: string): Promise<void> {
    const room = await getRoom(roomCode);
    if (!room) return;

    delete room.peers[peerId];

    if (Object.keys(room.peers).length === 0) {
      await deleteRoom(roomCode);
    } else {
      await setRoom(roomCode, room);
    }
  },

  async getPeers(roomCode: string): Promise<PeerInfo[]> {
    let room = await getRoom(roomCode);
    if (!room) return [];

    // Cleanup stale peers
    room = cleanupStalePeers(room);

    // Update room if peers were cleaned up
    if (Object.keys(room.peers).length === 0) {
      await deleteRoom(roomCode);
      return [];
    }

    await setRoom(roomCode, room);

    return Object.values(room.peers);
  },

  async heartbeat(roomCode: string, peerId: string): Promise<void> {
    const room = await getRoom(roomCode);
    if (!room) return;

    if (room.peers[peerId]) {
      room.peers[peerId].timestamp = Date.now();
      await setRoom(roomCode, room);
    }
  },
};
