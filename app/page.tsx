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
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-900">
      <div className="flex flex-col items-center gap-6 p-8">
        <h1 className="text-4xl font-bold text-zinc-900 dark:text-zinc-50">
          Video Call
        </h1>
        <div className="flex flex-col gap-4 w-80">
          <input
            type="text"
            placeholder="Enter your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <div className="border-t border-zinc-300 dark:border-zinc-600 my-2"></div>

          <button
            onClick={handleCreateRoom}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={!name.trim()}
          >
            Create New Room
          </button>

          <div className="flex items-center gap-2">
            <div className="flex-1 border-t border-zinc-300 dark:border-zinc-600"></div>
            <span className="text-sm text-zinc-500 dark:text-zinc-400">OR</span>
            <div className="flex-1 border-t border-zinc-300 dark:border-zinc-600"></div>
          </div>

          <input
            type="text"
            placeholder="Enter room code"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
            onKeyPress={(e) => e.key === "Enter" && handleJoinRoom()}
            className="px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-green-500"
          />

          <button
            onClick={handleJoinRoom}
            className="px-6 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={!name.trim() || !roomCode.trim()}
          >
            Join Existing Room
          </button>
        </div>
      </div>
    </div>
  );
}
