import { NextRequest, NextResponse } from "next/server";
import { roomStore } from "../store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await params;
  console.log("[Room API] GET /api/rooms/" + roomCode);
  const peers = await roomStore.getPeers(roomCode);
  console.log("[Room API] GET result:", JSON.stringify(peers));

  return NextResponse.json({ peers });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await params;
  const { peerId, name } = await request.json();
  console.log("[Room API] POST /api/rooms/" + roomCode, "peerId:", peerId, "name:", name);

  if (!peerId || !name) {
    return NextResponse.json(
      { error: "peerId and name are required" },
      { status: 400 }
    );
  }

  const peers = await roomStore.joinRoom(roomCode, peerId, name);
  console.log("[Room API] POST result:", JSON.stringify(peers));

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

  await roomStore.leaveRoom(roomCode, peerId);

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

  await roomStore.heartbeat(roomCode, peerId);

  return NextResponse.json({ success: true });
}
