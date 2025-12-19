interface PeerInfo {
  peerId: string;
  name: string;
  timestamp: number;
}

interface Room {
  peers: Map<string, PeerInfo>;
  lastCleanup: number;
}

class RoomStore {
  private rooms: Map<string, Room> = new Map();
  private readonly PEER_TIMEOUT = 30000; // 30 seconds

  joinRoom(roomCode: string, peerId: string, name: string): PeerInfo[] {
    if (!this.rooms.has(roomCode)) {
      this.rooms.set(roomCode, {
        peers: new Map(),
        lastCleanup: Date.now(),
      });
    }

    const room = this.rooms.get(roomCode)!;

    room.peers.set(peerId, {
      peerId,
      name,
      timestamp: Date.now(),
    });

    this.cleanupStaleConnections(roomCode);

    return Array.from(room.peers.values());
  }

  leaveRoom(roomCode: string, peerId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    room.peers.delete(peerId);

    if (room.peers.size === 0) {
      this.rooms.delete(roomCode);
    }
  }

  getPeers(roomCode: string): PeerInfo[] {
    const room = this.rooms.get(roomCode);
    if (!room) return [];

    this.cleanupStaleConnections(roomCode);

    return Array.from(room.peers.values());
  }

  heartbeat(roomCode: string, peerId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    const peer = room.peers.get(peerId);
    if (peer) {
      peer.timestamp = Date.now();
    }
  }

  private cleanupStaleConnections(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    const now = Date.now();
    const stalePeers: string[] = [];

    room.peers.forEach((peer, peerId) => {
      if (now - peer.timestamp > this.PEER_TIMEOUT) {
        stalePeers.push(peerId);
      }
    });

    stalePeers.forEach((peerId) => {
      room.peers.delete(peerId);
    });

    if (room.peers.size === 0) {
      this.rooms.delete(roomCode);
    }

    room.lastCleanup = now;
  }
}

export const roomStore = new RoomStore();
