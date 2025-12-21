"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Home() {
  const [name, setName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const router = useRouter();

  const generateRoomCode = () => {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  };

  const handleCreateRoom = () => {
    if (name.trim()) {
      const newRoomCode = generateRoomCode();
      router.push(`/call?name=${encodeURIComponent(name)}&room=${newRoomCode}`);
    }
  };

  const handleJoinRoom = () => {
    if (name.trim() && roomCode.trim()) {
      router.push(`/call?name=${encodeURIComponent(name)}&room=${roomCode.toUpperCase()}`);
    }
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center relative overflow-hidden"
      style={{ background: 'var(--charcoal)' }}
    >
      {/* Film grain overlay */}
      <div className="film-grain" />

      {/* Ambient glow */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full opacity-20 blur-3xl pointer-events-none"
        style={{
          background: 'radial-gradient(circle, var(--burgundy-glow) 0%, transparent 70%)'
        }}
      />

      {/* Content */}
      <div className="relative z-10 flex flex-col items-center gap-8 p-8 animate-fade-up">
        {/* Logo/Title */}
        <div className="text-center mb-4">
          <h1
            className="font-display text-5xl mb-3"
            style={{ color: 'var(--cream)' }}
          >
            Watch With Friends
          </h1>
          <p
            className="text-sm uppercase tracking-[0.3em]"
            style={{ color: 'var(--amber)', fontFamily: 'var(--font-body)' }}
          >
            Private Screening Room
          </p>
        </div>

        {/* Card */}
        <div
          className="w-96 p-8 rounded-2xl corner-accents"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)'
          }}
        >
          {/* Name Input */}
          <div className="mb-6">
            <label
              className="block text-xs uppercase tracking-wider mb-2"
              style={{ color: 'var(--cream-muted)', fontFamily: 'var(--font-body)' }}
            >
              Your Name
            </label>
            <input
              type="text"
              placeholder="Enter your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 rounded-lg transition-all duration-300 focus:outline-none"
              style={{
                background: 'var(--charcoal)',
                border: '1px solid var(--border)',
                color: 'var(--cream)',
                fontFamily: 'var(--font-body)'
              }}
              onFocus={(e) => e.target.style.borderColor = 'var(--border-active)'}
              onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
            />
          </div>

          {/* Create Room Button */}
          <button
            onClick={handleCreateRoom}
            disabled={!name.trim()}
            className="w-full py-4 rounded-xl font-medium transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed mb-6"
            style={{
              background: name.trim()
                ? 'linear-gradient(135deg, var(--burgundy) 0%, var(--burgundy-glow) 100%)'
                : 'var(--charcoal-lighter)',
              border: '1px solid var(--burgundy-glow)',
              color: 'var(--cream)',
              fontFamily: 'var(--font-display)',
              fontSize: '1rem',
              letterSpacing: '0.05em'
            }}
          >
            Create New Room
          </button>

          {/* Divider */}
          <div className="flex items-center gap-4 mb-6">
            <div className="flex-1 h-px" style={{ background: 'var(--border)' }} />
            <span
              className="text-xs uppercase tracking-wider"
              style={{ color: 'var(--cream-muted)', opacity: 0.5 }}
            >
              or join existing
            </span>
            <div className="flex-1 h-px" style={{ background: 'var(--border)' }} />
          </div>

          {/* Room Code Input */}
          <div className="mb-4">
            <input
              type="text"
              placeholder="Enter room code"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              onKeyPress={(e) => e.key === "Enter" && handleJoinRoom()}
              className="w-full px-4 py-3 rounded-lg transition-all duration-300 focus:outline-none text-center tracking-[0.2em]"
              style={{
                background: 'var(--charcoal)',
                border: '1px solid var(--border)',
                color: 'var(--amber)',
                fontFamily: 'var(--font-display)',
                fontSize: '1.1rem'
              }}
              onFocus={(e) => e.target.style.borderColor = 'var(--border-active)'}
              onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
            />
          </div>

          {/* Join Room Button */}
          <button
            onClick={handleJoinRoom}
            disabled={!name.trim() || !roomCode.trim()}
            className="w-full py-4 rounded-xl font-medium transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border)',
              color: 'var(--cream)',
              fontFamily: 'var(--font-body)'
            }}
          >
            Join Room
          </button>
        </div>

        {/* Footer */}
        <p
          className="text-xs"
          style={{ color: 'var(--cream-muted)', opacity: 0.4 }}
        >
          Peer-to-peer video calls. No account required.
        </p>
      </div>
    </div>
  );
}
