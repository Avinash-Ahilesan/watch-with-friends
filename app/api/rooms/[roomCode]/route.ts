import { NextRequest, NextResponse } from "next/server";
import { roomStore } from "../store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await params;
  const peers = roomStore.getPeers(roomCode);

  return NextResponse.json({ peers });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await params;
  const { peerId, name } = await request.json();

  if (!peerId || !name) {
    return NextResponse.json(
      { error: "peerId and name are required" },
      { status: 400 }
    );
  }

  const peers = roomStore.joinRoom(roomCode, peerId, name);

  return NextResponse.json({ peers });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await params;
  const { peerId } = await request.json();

  if (!peerId) {
    return NextResponse.json(
      { error: "peerId is required" },
      { status: 400 }
    );
  }

  roomStore.leaveRoom(roomCode, peerId);

  return NextResponse.json({ success: true });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await params;
  const { peerId } = await request.json();

  if (!peerId) {
    return NextResponse.json(
      { error: "peerId is required" },
      { status: 400 }
    );
  }

  roomStore.heartbeat(roomCode, peerId);

  return NextResponse.json({ success: true });
}
