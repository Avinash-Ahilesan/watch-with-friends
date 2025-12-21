/**
 * Tests for Room Store functionality
 *
 * These tests verify the room management logic including:
 * - Joining rooms
 * - Leaving rooms
 * - Getting peers
 * - Heartbeat mechanism
 * - Stale peer cleanup
 */

// Mock the @upstash/redis module before importing the store
const mockGet = jest.fn();
const mockSet = jest.fn();
const mockDel = jest.fn();

jest.mock('@upstash/redis', () => ({
  Redis: jest.fn().mockImplementation(() => ({
    get: mockGet,
    set: mockSet,
    del: mockDel,
  })),
}));

// Import after mocking
import { roomStore } from '../app/api/rooms/store';

describe('Room Store', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockReset();
    mockSet.mockReset();
    mockDel.mockReset();
  });

  describe('joinRoom', () => {
    it('should create a new room when room does not exist', async () => {
      mockGet.mockResolvedValue(null);
      mockSet.mockResolvedValue('OK');

      const peers = await roomStore.joinRoom('TEST123', 'peer-1', 'Alice');

      expect(mockGet).toHaveBeenCalledWith('room:TEST123');
      expect(mockSet).toHaveBeenCalled();
      expect(peers).toHaveLength(1);
      expect(peers[0]).toMatchObject({
        peerId: 'peer-1',
        name: 'Alice',
      });
      expect(peers[0].timestamp).toBeDefined();
    });

    it('should add peer to existing room', async () => {
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);
      mockSet.mockResolvedValue('OK');

      const peers = await roomStore.joinRoom('TEST123', 'peer-2', 'Bob');

      expect(peers).toHaveLength(2);
      expect(peers.map(p => p.name).sort()).toEqual(['Alice', 'Bob']);
    });

    it('should cleanup stale peers when joining', async () => {
      const staleTimestamp = Date.now() - 60000; // 60 seconds ago (past 30s timeout)
      const existingRoom = {
        peers: {
          'stale-peer': { peerId: 'stale-peer', name: 'Stale', timestamp: staleTimestamp },
          'active-peer': { peerId: 'active-peer', name: 'Active', timestamp: Date.now() },
        },
        lastCleanup: staleTimestamp,
      };
      mockGet.mockResolvedValue(existingRoom);
      mockSet.mockResolvedValue('OK');

      const peers = await roomStore.joinRoom('TEST123', 'new-peer', 'New');

      // Should have active-peer and new-peer, stale-peer should be cleaned up
      expect(peers).toHaveLength(2);
      expect(peers.map(p => p.name).sort()).toEqual(['Active', 'New']);
    });

    it('should update existing peer if they rejoin', async () => {
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() - 5000 },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);
      mockSet.mockResolvedValue('OK');

      const peers = await roomStore.joinRoom('TEST123', 'peer-1', 'Alice Updated');

      expect(peers).toHaveLength(1);
      expect(peers[0].name).toBe('Alice Updated');
    });
  });

  describe('leaveRoom', () => {
    it('should remove peer from room', async () => {
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() },
          'peer-2': { peerId: 'peer-2', name: 'Bob', timestamp: Date.now() },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);
      mockSet.mockResolvedValue('OK');

      await roomStore.leaveRoom('TEST123', 'peer-1');

      expect(mockSet).toHaveBeenCalled();
      const setCall = mockSet.mock.calls[0];
      const savedRoom = setCall[1];
      expect(Object.keys(savedRoom.peers)).toEqual(['peer-2']);
    });

    it('should delete room when last peer leaves', async () => {
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);
      mockDel.mockResolvedValue(1);

      await roomStore.leaveRoom('TEST123', 'peer-1');

      expect(mockDel).toHaveBeenCalledWith('room:TEST123');
      expect(mockSet).not.toHaveBeenCalled();
    });

    it('should handle leaving non-existent room gracefully', async () => {
      mockGet.mockResolvedValue(null);

      await expect(roomStore.leaveRoom('NONEXISTENT', 'peer-1')).resolves.toBeUndefined();
      expect(mockSet).not.toHaveBeenCalled();
      expect(mockDel).not.toHaveBeenCalled();
    });
  });

  describe('getPeers', () => {
    it('should return empty array for non-existent room', async () => {
      mockGet.mockResolvedValue(null);

      const peers = await roomStore.getPeers('NONEXISTENT');

      expect(peers).toEqual([]);
    });

    it('should return active peers', async () => {
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() },
          'peer-2': { peerId: 'peer-2', name: 'Bob', timestamp: Date.now() },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);
      mockSet.mockResolvedValue('OK');

      const peers = await roomStore.getPeers('TEST123');

      expect(peers).toHaveLength(2);
    });

    it('should cleanup stale peers and delete room if all stale', async () => {
      const staleTimestamp = Date.now() - 60000;
      const existingRoom = {
        peers: {
          'stale-1': { peerId: 'stale-1', name: 'Stale1', timestamp: staleTimestamp },
          'stale-2': { peerId: 'stale-2', name: 'Stale2', timestamp: staleTimestamp },
        },
        lastCleanup: staleTimestamp,
      };
      mockGet.mockResolvedValue(existingRoom);
      mockDel.mockResolvedValue(1);

      const peers = await roomStore.getPeers('TEST123');

      expect(peers).toEqual([]);
      expect(mockDel).toHaveBeenCalledWith('room:TEST123');
    });
  });

  describe('heartbeat', () => {
    it('should update peer timestamp', async () => {
      const oldTimestamp = Date.now() - 10000;
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: oldTimestamp },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);
      mockSet.mockResolvedValue('OK');

      await roomStore.heartbeat('TEST123', 'peer-1');

      expect(mockSet).toHaveBeenCalled();
      const setCall = mockSet.mock.calls[0];
      const savedRoom = setCall[1];
      expect(savedRoom.peers['peer-1'].timestamp).toBeGreaterThan(oldTimestamp);
    });

    it('should handle heartbeat for non-existent room', async () => {
      mockGet.mockResolvedValue(null);

      await expect(roomStore.heartbeat('NONEXISTENT', 'peer-1')).resolves.toBeUndefined();
      expect(mockSet).not.toHaveBeenCalled();
    });

    it('should handle heartbeat for non-existent peer in room', async () => {
      const existingRoom = {
        peers: {
          'peer-1': { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() },
        },
        lastCleanup: Date.now(),
      };
      mockGet.mockResolvedValue(existingRoom);

      await roomStore.heartbeat('TEST123', 'peer-2');

      expect(mockSet).not.toHaveBeenCalled();
    });
  });
});

describe('Room Key Generation', () => {
  it('should generate consistent room keys', async () => {
    mockGet.mockResolvedValue(null);
    mockSet.mockResolvedValue('OK');

    await roomStore.joinRoom('ABC123', 'peer-1', 'Test');

    expect(mockGet).toHaveBeenCalledWith('room:ABC123');
  });
});
