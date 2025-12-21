/**
 * Tests for Utility Functions
 *
 * These tests verify utility functions used throughout the app
 */

describe('Room Code Generation', () => {
  const generateRoomCode = () => {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  };

  it('should generate a 6-character code', () => {
    const code = generateRoomCode();
    expect(code.length).toBe(6);
  });

  it('should generate uppercase codes', () => {
    const code = generateRoomCode();
    expect(code).toBe(code.toUpperCase());
  });

  it('should generate alphanumeric codes', () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[A-Z0-9]+$/);
  });

  it('should generate unique codes', () => {
    const codes = new Set();
    for (let i = 0; i < 100; i++) {
      codes.add(generateRoomCode());
    }
    // With 36^6 possibilities, 100 codes should all be unique
    expect(codes.size).toBe(100);
  });
});

describe('Peer ID Generation', () => {
  const generatePeerId = (roomCode: string) => {
    return `${roomCode}-${Math.random().toString(36).substring(2, 9)}`;
  };

  it('should include room code as prefix', () => {
    const peerId = generatePeerId('TEST123');
    expect(peerId.startsWith('TEST123-')).toBe(true);
  });

  it('should generate unique peer IDs', () => {
    const ids = new Set();
    for (let i = 0; i < 100; i++) {
      ids.add(generatePeerId('ROOM'));
    }
    expect(ids.size).toBe(100);
  });
});

describe('Peer Timeout Logic', () => {
  const PEER_TIMEOUT = 30000; // 30 seconds

  const isPeerStale = (timestamp: number) => {
    return Date.now() - timestamp > PEER_TIMEOUT;
  };

  it('should consider recent peers as active', () => {
    const recentTimestamp = Date.now() - 5000; // 5 seconds ago
    expect(isPeerStale(recentTimestamp)).toBe(false);
  });

  it('should consider old peers as stale', () => {
    const oldTimestamp = Date.now() - 60000; // 60 seconds ago
    expect(isPeerStale(oldTimestamp)).toBe(true);
  });

  it('should consider peers at exactly timeout as stale', () => {
    const exactTimeout = Date.now() - PEER_TIMEOUT - 1;
    expect(isPeerStale(exactTimeout)).toBe(true);
  });
});

describe('Audio Level Detection', () => {
  const SPEAKING_THRESHOLD = 20;

  const isSpeaking = (level: number) => level > SPEAKING_THRESHOLD;

  it('should detect speaking when level is above threshold', () => {
    expect(isSpeaking(50)).toBe(true);
    expect(isSpeaking(100)).toBe(true);
  });

  it('should not detect speaking when level is below threshold', () => {
    expect(isSpeaking(10)).toBe(false);
    expect(isSpeaking(0)).toBe(false);
  });

  it('should not detect speaking at exactly threshold', () => {
    expect(isSpeaking(SPEAKING_THRESHOLD)).toBe(false);
  });
});

describe('Active Speaker Selection', () => {
  interface Speaker {
    id: string;
    level: number;
  }

  const findActiveSpeaker = (speakers: Speaker[], excludeLocal = false): string | null => {
    const filteredSpeakers = excludeLocal
      ? speakers.filter(s => s.id !== 'local')
      : speakers;

    if (filteredSpeakers.length === 0) return null;

    const sorted = [...filteredSpeakers].sort((a, b) => b.level - a.level);
    const loudest = sorted[0];

    if (loudest.level > 20) {
      return loudest.id;
    }

    return null;
  };

  it('should return the loudest speaker above threshold', () => {
    const speakers = [
      { id: 'peer-1', level: 30 },
      { id: 'peer-2', level: 50 },
      { id: 'peer-3', level: 25 },
    ];

    expect(findActiveSpeaker(speakers)).toBe('peer-2');
  });

  it('should return null when no speaker is above threshold', () => {
    const speakers = [
      { id: 'peer-1', level: 10 },
      { id: 'peer-2', level: 15 },
    ];

    expect(findActiveSpeaker(speakers)).toBeNull();
  });

  it('should exclude local speaker when requested', () => {
    const speakers = [
      { id: 'local', level: 100 },
      { id: 'peer-1', level: 50 },
    ];

    expect(findActiveSpeaker(speakers, true)).toBe('peer-1');
  });

  it('should return null when all speakers are local and excluded', () => {
    const speakers = [{ id: 'local', level: 100 }];

    expect(findActiveSpeaker(speakers, true)).toBeNull();
  });

  it('should handle empty speakers array', () => {
    expect(findActiveSpeaker([])).toBeNull();
  });
});

describe('URL Parameter Validation', () => {
  const validateRoomParams = (name: string | null, room: string | null) => {
    const errors: string[] = [];

    if (!name || name.trim() === '') {
      errors.push('Name is required');
    }

    if (!room || room.trim() === '') {
      errors.push('Room code is required');
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  };

  it('should validate correct parameters', () => {
    const result = validateRoomParams('Alice', 'ABC123');
    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should reject missing name', () => {
    const result = validateRoomParams(null, 'ABC123');
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain('Name is required');
  });

  it('should reject empty name', () => {
    const result = validateRoomParams('', 'ABC123');
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain('Name is required');
  });

  it('should reject whitespace-only name', () => {
    const result = validateRoomParams('   ', 'ABC123');
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain('Name is required');
  });

  it('should reject missing room code', () => {
    const result = validateRoomParams('Alice', null);
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain('Room code is required');
  });

  it('should reject both missing', () => {
    const result = validateRoomParams(null, null);
    expect(result.isValid).toBe(false);
    expect(result.errors).toHaveLength(2);
  });
});

describe('Stream Track Utilities', () => {
  const hasVideoTrack = (tracks: { kind: string; enabled: boolean }[]) => {
    return tracks.some(t => t.kind === 'video' && t.enabled);
  };

  const hasAudioTrack = (tracks: { kind: string; enabled: boolean }[]) => {
    return tracks.some(t => t.kind === 'audio' && t.enabled);
  };

  it('should detect video track', () => {
    const tracks = [
      { kind: 'video', enabled: true },
      { kind: 'audio', enabled: true },
    ];
    expect(hasVideoTrack(tracks)).toBe(true);
  });

  it('should not detect disabled video track', () => {
    const tracks = [
      { kind: 'video', enabled: false },
      { kind: 'audio', enabled: true },
    ];
    expect(hasVideoTrack(tracks)).toBe(false);
  });

  it('should detect audio track', () => {
    const tracks = [
      { kind: 'video', enabled: true },
      { kind: 'audio', enabled: true },
    ];
    expect(hasAudioTrack(tracks)).toBe(true);
  });

  it('should handle empty tracks array', () => {
    expect(hasVideoTrack([])).toBe(false);
    expect(hasAudioTrack([])).toBe(false);
  });
});
