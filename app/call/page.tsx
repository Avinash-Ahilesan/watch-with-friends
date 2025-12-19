"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import Peer, { MediaConnection } from "peerjs";

interface RemotePeer {
  peerId: string;
  name: string;
  stream: MediaStream;
}

interface ScreenShare {
  peerId: string;
  name: string;
  stream: MediaStream;
}

function CallContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const name = searchParams.get("name") || "Guest";
  const roomCode = searchParams.get("room") || "";

  const [peer, setPeer] = useState<Peer | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeer[]>([]);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [connectionStatus, setConnectionStatus] = useState("Connecting...");
  const [activeSpeaker, setActiveSpeaker] = useState<string | null>(null);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [screenShares, setScreenShares] = useState<ScreenShare[]>([]);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const peersRef = useRef<Map<string, MediaConnection>>(new Map());
  const roomPeersRef = useRef<Set<string>>(new Set());
  const peerInstanceRef = useRef<Peer | null>(null);
  const audioAnalyzersRef = useRef<Map<string, { analyzer: AnalyserNode; dataArray: Uint8Array<ArrayBuffer> }>>(new Map());
  const screenShareConnectionsRef = useRef<Map<string, MediaConnection>>(new Map());

  useEffect(() => {
    if (localStream && localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (!roomCode) {
      router.push("/");
      return;
    }

    let peerInstance: Peer | null = null;
    let stream: MediaStream | null = null;
    let pollInterval: NodeJS.Timeout | null = null;
    let heartbeatInterval: NodeJS.Timeout | null = null;

    const initializePeer = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        setLocalStream(stream);

        const myPeerId = `${roomCode}-${Math.random().toString(36).substring(2, 9)}`;
        peerInstance = new Peer(myPeerId, {
          host: "0.peerjs.com",
          port: 443,
          secure: true,
          config: {
            iceServers: [
              { urls: "stun:stun.l.google.com:19302" },
              { urls: "stun:stun1.l.google.com:19302" },
            ],
          },
        });

        peerInstance.on("open", async (id) => {
          console.log("My peer ID:", id);
          setConnectionStatus("Connected");
          setPeer(peerInstance);
          peerInstanceRef.current = peerInstance;

          const existingPeers = await joinRoomAPI(id, name);
          console.log("Joined room, existing peers:", existingPeers);

          if (existingPeers && existingPeers.length > 0) {
            existingPeers.forEach((remotePeer: { peerId: string; name: string }) => {
              if (remotePeer.peerId !== id) {
                console.log("Calling existing peer:", remotePeer.peerId);
                roomPeersRef.current.add(remotePeer.peerId);
                setTimeout(() => {
                  if (stream && peerInstance) {
                    callPeer(peerInstance, remotePeer.peerId, remotePeer.name, stream, name);
                  }
                }, 1000);
              }
            });
          }

          pollInterval = setInterval(() => {
            pollForNewPeers(peerInstance, stream, name);
          }, 3000);

          heartbeatInterval = setInterval(() => {
            sendHeartbeat(id);
          }, 10000);
        });

        peerInstance.on("call", (call) => {
          console.log("Receiving call from:", call.peer, "type:", call.metadata?.type);

          if (call.metadata?.type === "screen") {
            call.answer(stream || undefined);

            call.on("stream", (remoteStream) => {
              console.log("Received screen share from:", call.peer);
              addScreenShare(call.peer, call.metadata?.name || "Unknown", remoteStream);
              screenShareConnectionsRef.current.set(call.peer, call);
            });

            call.on("close", () => {
              console.log("Screen share closed:", call.peer);
              removeScreenShare(call.peer);
            });

            call.on("error", (err) => {
              console.error("Screen share error:", err);
              removeScreenShare(call.peer);
            });
          } else {
            if (stream) {
              call.answer(stream);

              call.on("stream", (remoteStream) => {
                console.log("Received remote stream from:", call.peer);
                addRemotePeer(call.peer, call.metadata?.name || "Unknown", remoteStream);
                peersRef.current.set(call.peer, call);
              });

              call.on("close", () => {
                console.log("Call closed:", call.peer);
                removeRemotePeer(call.peer);
              });

              call.on("error", (err) => {
                console.error("Call error:", err);
                removeRemotePeer(call.peer);
              });
            }
          }
        });

        peerInstance.on("error", (err) => {
          console.error("Peer error:", err);
          setConnectionStatus("Connection error");
        });
      } catch (err) {
        console.error("Failed to get media:", err);
        setConnectionStatus("Failed to access camera/microphone");
      }
    };

    initializePeer();

    return () => {
      if (pollInterval) clearInterval(pollInterval);
      if (heartbeatInterval) clearInterval(heartbeatInterval);
      stream?.getTracks().forEach((track) => track.stop());
      peersRef.current.forEach((call) => call.close());
      peerInstance?.destroy();
      if (peerInstance) {
        leaveRoomAPI(peerInstance.id);
      }
    };
  }, [roomCode, router]);

  useEffect(() => {
    if (!localStream) return;

    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(localStream);
    const analyzer = audioContext.createAnalyser();
    analyzer.fftSize = 256;
    source.connect(analyzer);

    const dataArray = new Uint8Array(analyzer.frequencyBinCount);
    audioAnalyzersRef.current.set("local", { analyzer, dataArray });

    const checkAudioLevels = setInterval(() => {
      const speakers: { id: string; level: number }[] = [];

      audioAnalyzersRef.current.forEach((data, id) => {
        data.analyzer.getByteFrequencyData(data.dataArray);
        const average = data.dataArray.reduce((a, b) => a + b) / data.dataArray.length;
        speakers.push({ id, level: average });
      });

      speakers.sort((a, b) => b.level - a.level);

      if (speakers.length > 0 && speakers[0].level > 20) {
        setActiveSpeaker(speakers[0].id);
      }
    }, 200);

    return () => {
      clearInterval(checkAudioLevels);
      audioContext.close();
      audioAnalyzersRef.current.delete("local");
    };
  }, [localStream]);

  const setupAudioAnalyzer = (peerId: string, stream: MediaStream) => {
    try {
      const audioContext = new AudioContext();
      const source = audioContext.createMediaStreamSource(stream);
      const analyzer = audioContext.createAnalyser();
      analyzer.fftSize = 256;
      source.connect(analyzer);

      const dataArray = new Uint8Array(analyzer.frequencyBinCount);
      audioAnalyzersRef.current.set(peerId, { analyzer, dataArray });
    } catch (err) {
      console.error("Failed to setup audio analyzer for", peerId, err);
    }
  };

  const joinRoomAPI = async (peerId: string, peerName: string) => {
    try {
      const response = await fetch(`/api/rooms/${roomCode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId, name: peerName }),
      });
      const data = await response.json();
      return data.peers || [];
    } catch (err) {
      console.error("Failed to join room:", err);
      return [];
    }
  };

  const leaveRoomAPI = async (peerId: string) => {
    try {
      await fetch(`/api/rooms/${roomCode}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId }),
      });
    } catch (err) {
      console.error("Failed to leave room:", err);
    }
  };

  const sendHeartbeat = async (peerId: string) => {
    try {
      await fetch(`/api/rooms/${roomCode}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId }),
      });
    } catch (err) {
      console.error("Failed to send heartbeat:", err);
    }
  };

  const pollForNewPeers = async (peerInstance: Peer | null, stream: MediaStream | null, myName: string) => {
    if (!peerInstance || !stream) return;

    try {
      const response = await fetch(`/api/rooms/${roomCode}`);
      const data = await response.json();
      const roomPeers = data.peers || [];
      const roomPeerIds = new Set(roomPeers.map((p: { peerId: string }) => p.peerId));

      roomPeers.forEach((remotePeer: { peerId: string; name: string }) => {
        if (
          remotePeer.peerId !== peerInstance.id &&
          !roomPeersRef.current.has(remotePeer.peerId) &&
          !peersRef.current.has(remotePeer.peerId)
        ) {
          console.log("Discovered new peer:", remotePeer.peerId);
          roomPeersRef.current.add(remotePeer.peerId);
          callPeer(peerInstance, remotePeer.peerId, remotePeer.name, stream, myName);
        }
      });

      peersRef.current.forEach((call, peerId) => {
        if (!roomPeerIds.has(peerId)) {
          console.log("Peer left the room:", peerId);
          removeRemotePeer(peerId);
          call.close();
        }
      });

      screenShareConnectionsRef.current.forEach((call, peerId) => {
        if (!roomPeerIds.has(peerId)) {
          console.log("Screen share peer left:", peerId);
          removeScreenShare(peerId);
          call.close();
        }
      });
    } catch (err) {
      console.error("Failed to poll for peers:", err);
    }
  };

  const callPeer = (peerInstance: Peer, peerId: string, peerName: string, stream: MediaStream, myName: string) => {
    if (peersRef.current.has(peerId)) {
      console.log("Already connected to peer:", peerId);
      return;
    }

    console.log("Initiating call to peer:", peerId, "with name:", peerName);
    const call = peerInstance.call(peerId, stream, { metadata: { name: myName } });

    call.on("stream", (remoteStream) => {
      console.log("Received remote stream from:", peerId, "tracks:", remoteStream.getTracks().length);
      addRemotePeer(peerId, peerName, remoteStream);
      peersRef.current.set(peerId, call);
    });

    call.on("close", () => {
      console.log("Call closed with:", peerId);
      removeRemotePeer(peerId);
    });

    call.on("error", (err) => {
      console.error("Call error with", peerId, err);
      removeRemotePeer(peerId);
    });
  };

  const addRemotePeer = (peerId: string, peerName: string, stream: MediaStream) => {
    console.log("Adding remote peer to UI:", peerId, peerName);
    setupAudioAnalyzer(peerId, stream);
    setRemotePeers((prev) => {
      if (prev.some((p) => p.peerId === peerId)) {
        console.log("Peer already in list:", peerId);
        return prev;
      }
      console.log("New peer added to participants:", peerId);
      return [...prev, { peerId, name: peerName, stream }];
    });
  };

  const removeRemotePeer = (peerId: string) => {
    setRemotePeers((prev) => prev.filter((p) => p.peerId !== peerId));
    peersRef.current.delete(peerId);
    roomPeersRef.current.delete(peerId);
    audioAnalyzersRef.current.delete(peerId);
    if (activeSpeaker === peerId) {
      setActiveSpeaker(null);
    }
  };

  const toggleAudio = () => {
    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !track.enabled;
      });
      setIsAudioEnabled(!isAudioEnabled);
    }
  };

  const toggleVideo = () => {
    if (localStream) {
      localStream.getVideoTracks().forEach((track) => {
        track.enabled = !track.enabled;
      });
      setIsVideoEnabled(!isVideoEnabled);
    }
  };

  const leaveCall = () => {
    if (peer) {
      leaveRoomAPI(peer.id);
    }
    router.push("/");
  };

  const startScreenShare = async () => {
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      } as DisplayMediaStreamOptions);

      const compositeStream = new MediaStream();
      screen.getVideoTracks().forEach((track) => compositeStream.addTrack(track));

      if (localStream) {
        localStream.getAudioTracks().forEach((track) => compositeStream.addTrack(track));
      }

      setScreenStream(screen);
      setIsScreenSharing(true);

      screen.getVideoTracks()[0].onended = () => {
        stopScreenShare();
      };

      if (peerInstanceRef.current) {
        roomPeersRef.current.forEach((remotePeerId) => {
          const call = peerInstanceRef.current!.call(remotePeerId, compositeStream, {
            metadata: { name, type: "screen" },
          });
          screenShareConnectionsRef.current.set(remotePeerId, call);
        });
      }
    } catch (err) {
      console.error("Failed to start screen share:", err);
    }
  };

  const stopScreenShare = () => {
    if (screenStream) {
      screenStream.getTracks().forEach((track) => track.stop());
      setScreenStream(null);
      setIsScreenSharing(false);

      screenShareConnectionsRef.current.forEach((call) => call.close());
      screenShareConnectionsRef.current.clear();
    }
  };

  const addScreenShare = (peerId: string, peerName: string, stream: MediaStream) => {
    console.log("Adding screen share from:", peerId, peerName);
    setScreenShares((prev) => {
      if (prev.some((s) => s.peerId === peerId)) return prev;
      return [...prev, { peerId, name: peerName, stream }];
    });
  };

  const removeScreenShare = (peerId: string) => {
    console.log("Removing screen share from:", peerId);
    setScreenShares((prev) => prev.filter((s) => s.peerId !== peerId));
    screenShareConnectionsRef.current.delete(peerId);
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-900 text-white">
      <header className="border-b border-zinc-800 p-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div>
            <h1 className="text-xl font-semibold">Room: {roomCode}</h1>
            <p className="text-sm text-zinc-400">{connectionStatus}</p>
          </div>
          <span className="text-zinc-400">{name}</span>
        </div>
      </header>

      <main className="flex-1 p-6 overflow-hidden">
        <div className="max-w-7xl mx-auto h-full">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 h-full">
            <div className="lg:col-span-2 h-full">
              <div className="bg-zinc-800 rounded-lg h-full flex items-center justify-center relative overflow-hidden">
                {(() => {
                  const remoteScreenShare = screenShares[0];

                  if (remoteScreenShare) {
                    return (
                      <>
                        <video
                          autoPlay
                          playsInline
                          ref={(videoElement) => {
                            if (videoElement && remoteScreenShare.stream) {
                              videoElement.srcObject = remoteScreenShare.stream;
                            }
                          }}
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute bottom-4 left-4 bg-black/50 px-3 py-1 rounded flex items-center gap-2">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                          {remoteScreenShare.name}'s screen
                        </div>
                      </>
                    );
                  }

                  if (screenStream) {
                    return (
                      <>
                        <video
                          autoPlay
                          playsInline
                          ref={(videoElement) => {
                            if (videoElement && screenStream) {
                              videoElement.srcObject = screenStream;
                            }
                          }}
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute bottom-4 left-4 bg-black/50 px-3 py-1 rounded flex items-center gap-2">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                          Your screen
                        </div>
                      </>
                    );
                  }

                  const activePeer = remotePeers.find((p) => p.peerId === activeSpeaker);

                  if (activePeer) {
                    return (
                      <>
                        <video
                          autoPlay
                          playsInline
                          ref={(videoElement) => {
                            if (videoElement && activePeer.stream) {
                              videoElement.srcObject = activePeer.stream;
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute bottom-4 left-4 bg-black/50 px-3 py-1 rounded flex items-center gap-2">
                          <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                          {activePeer.name}
                        </div>
                      </>
                    );
                  }

                  if (localStream) {
                    return (
                      <>
                        <video
                          ref={localVideoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute bottom-4 left-4 bg-black/50 px-3 py-1 rounded">
                          {name} (You)
                        </div>
                      </>
                    );
                  }

                  return <p className="text-zinc-400">Loading camera...</p>;
                })()}
              </div>
            </div>

            <div className="lg:col-span-1">
              <div className="bg-zinc-800 rounded-lg p-4 h-full overflow-y-auto">
                <h2 className="text-lg font-semibold mb-4">
                  Participants ({remotePeers.length + 1})
                </h2>
                <div className="space-y-3">
                  {activeSpeaker !== "local" && (
                    <div className="space-y-2">
                      <div className="bg-zinc-700 rounded p-2 flex items-center justify-between">
                        <p className="text-sm font-medium">{name} (You)</p>
                        {activeSpeaker === "local" && <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>}
                      </div>
                      <video
                        ref={(videoElement) => {
                          if (videoElement && localStream) {
                            videoElement.srcObject = localStream;
                          }
                        }}
                        autoPlay
                        playsInline
                        muted
                        className="w-full rounded bg-black aspect-video object-cover"
                      />
                    </div>
                  )}
                  {remotePeers.map((remotePeer) => {
                    if (remotePeer.peerId === activeSpeaker) return null;
                    return (
                      <div key={remotePeer.peerId} className="space-y-2">
                        <div className="bg-zinc-700 rounded p-2 flex items-center justify-between">
                          <p className="text-sm font-medium">{remotePeer.name}</p>
                        </div>
                        <video
                          autoPlay
                          playsInline
                          ref={(videoElement) => {
                            if (videoElement && remotePeer.stream) {
                              videoElement.srcObject = remotePeer.stream;
                            }
                          }}
                          className="w-full rounded bg-black aspect-video object-cover"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-zinc-800 p-4">
        <div className="flex items-center justify-center gap-4 max-w-7xl mx-auto">
          <button
            onClick={toggleAudio}
            className={`p-4 rounded-full transition-colors ${
              isAudioEnabled
                ? "bg-zinc-700 hover:bg-zinc-600"
                : "bg-red-600 hover:bg-red-700"
            }`}
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              {isAudioEnabled ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2"
                />
              )}
            </svg>
          </button>

          <button
            onClick={toggleVideo}
            className={`p-4 rounded-full transition-colors ${
              isVideoEnabled
                ? "bg-zinc-700 hover:bg-zinc-600"
                : "bg-red-600 hover:bg-red-700"
            }`}
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              {isVideoEnabled ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
                />
              )}
            </svg>
          </button>

          <button
            onClick={isScreenSharing ? stopScreenShare : startScreenShare}
            className={`p-4 rounded-full transition-colors ${
              isScreenSharing
                ? "bg-blue-600 hover:bg-blue-700"
                : "bg-zinc-700 hover:bg-zinc-600"
            }`}
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
              />
            </svg>
          </button>

          <button
            onClick={leaveCall}
            className="p-4 bg-red-600 hover:bg-red-700 rounded-full transition-colors"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </footer>
    </div>
  );
}

export default function CallPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-900 text-white">
          Loading...
        </div>
      }
    >
      <CallContent />
    </Suspense>
  );
}
