/**
 * Tests for API Routes
 *
 * These tests verify the HTTP API endpoints including:
 * - GET /api/rooms/[roomCode] - Get peers in room
 * - POST /api/rooms/[roomCode] - Join room
 * - DELETE /api/rooms/[roomCode] - Leave room
 * - PATCH /api/rooms/[roomCode] - Heartbeat
 */

import { NextRequest } from 'next/server';

// Mock the room store
const mockJoinRoom = jest.fn();
const mockLeaveRoom = jest.fn();
const mockGetPeers = jest.fn();
const mockHeartbeat = jest.fn();

jest.mock('../app/api/rooms/store', () => ({
  roomStore: {
    joinRoom: (...args: unknown[]) => mockJoinRoom(...args),
    leaveRoom: (...args: unknown[]) => mockLeaveRoom(...args),
    getPeers: (...args: unknown[]) => mockGetPeers(...args),
    heartbeat: (...args: unknown[]) => mockHeartbeat(...args),
  },
}));

// Import routes after mocking
import { GET, POST, DELETE, PATCH } from '../app/api/rooms/[roomCode]/route';

describe('Room API Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/rooms/[roomCode]', () => {
    it('should return peers in room', async () => {
      const mockPeers = [
        { peerId: 'peer-1', name: 'Alice', timestamp: Date.now() },
        { peerId: 'peer-2', name: 'Bob', timestamp: Date.now() },
      ];
      mockGetPeers.mockResolvedValue(mockPeers);

      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123');
      const response = await GET(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(mockGetPeers).toHaveBeenCalledWith('TEST123');
      expect(data.peers).toHaveLength(2);
      expect(data.peers[0].name).toBe('Alice');
    });

    it('should return empty array for non-existent room', async () => {
      mockGetPeers.mockResolvedValue([]);

      const request = new NextRequest('http://localhost:3000/api/rooms/EMPTY');
      const response = await GET(request, { params: Promise.resolve({ roomCode: 'EMPTY' }) });
      const data = await response.json();

      expect(data.peers).toEqual([]);
    });
  });

  describe('POST /api/rooms/[roomCode]', () => {
    it('should join room successfully', async () => {
      const mockPeers = [{ peerId: 'peer-1', name: 'Alice', timestamp: Date.now() }];
      mockJoinRoom.mockResolvedValue(mockPeers);

      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'POST',
        body: JSON.stringify({ peerId: 'peer-1', name: 'Alice' }),
      });

      const response = await POST(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(mockJoinRoom).toHaveBeenCalledWith('TEST123', 'peer-1', 'Alice');
      expect(data.peers).toHaveLength(1);
    });

    it('should return 400 if peerId is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'POST',
        body: JSON.stringify({ name: 'Alice' }),
      });

      const response = await POST(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('peerId and name are required');
    });

    it('should return 400 if name is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'POST',
        body: JSON.stringify({ peerId: 'peer-1' }),
      });

      const response = await POST(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('peerId and name are required');
    });
  });

  describe('DELETE /api/rooms/[roomCode]', () => {
    it('should leave room successfully', async () => {
      mockLeaveRoom.mockResolvedValue(undefined);

      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'DELETE',
        body: JSON.stringify({ peerId: 'peer-1' }),
      });

      const response = await DELETE(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(mockLeaveRoom).toHaveBeenCalledWith('TEST123', 'peer-1');
      expect(data.success).toBe(true);
    });

    it('should return 400 if peerId is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'DELETE',
        body: JSON.stringify({}),
      });

      const response = await DELETE(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('peerId is required');
    });
  });

  describe('PATCH /api/rooms/[roomCode]', () => {
    it('should send heartbeat successfully', async () => {
      mockHeartbeat.mockResolvedValue(undefined);

      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'PATCH',
        body: JSON.stringify({ peerId: 'peer-1' }),
      });

      const response = await PATCH(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(mockHeartbeat).toHaveBeenCalledWith('TEST123', 'peer-1');
      expect(data.success).toBe(true);
    });

    it('should return 400 if peerId is missing', async () => {
      const request = new NextRequest('http://localhost:3000/api/rooms/TEST123', {
        method: 'PATCH',
        body: JSON.stringify({}),
      });

      const response = await PATCH(request, { params: Promise.resolve({ roomCode: 'TEST123' }) });
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('peerId is required');
    });
  });
});
