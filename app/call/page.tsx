"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import Peer, { DataConnection, MediaConnection } from "peerjs";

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

interface FloatingReaction {
  id: string;
  emoji: string;
  x: number;
  sender: string;
}

const REACTION_EMOJIS = ['👏', '😂', '🔥', '❤️', '🍿', '🎬', '😮', '🍑', '🍆', '💀'];

function RemoteVideo({
  stream,
  className,
  isLocal = false,
}: {
  stream: MediaStream | null;
  className?: string;
  isLocal?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement || !stream) {
      console.log("[RemoteVideo] Missing element or stream:", { hasElement: !!videoElement, hasStream: !!stream });
      return;
    }

    const trackDetails = stream.getTracks().map(t => ({
      kind: t.kind,
      enabled: t.enabled,
      readyState: t.readyState,
      muted: t.muted,
      id: t.id.slice(0, 8)
    }));
    console.log("[RemoteVideo] Attaching stream with tracks:", trackDetails, "isLocal:", isLocal);

    // Check if any tracks are ended
    const deadTracks = stream.getTracks().filter(t => t.readyState === 'ended');
    if (deadTracks.length > 0) {
      console.error("[RemoteVideo] WARNING: Stream has", deadTracks.length, "dead tracks!");
    }

    // Set video element attributes BEFORE attaching stream (critical for mobile)
    if (!isLocal) {
      videoElement.muted = true;
    }
    videoElement.autoplay = true;
    videoElement.playsInline = true;
    (videoElement as any).setAttribute('webkit-playsinline', 'true');
    (videoElement as any).setAttribute('playsinline', 'true');

    console.log("[RemoteVideo] Video element configured, muted:", videoElement.muted, "autoplay:", videoElement.autoplay);

    videoElement.srcObject = stream;

    // NOTE: Do NOT call video.load() with MediaStream - it clears srcObject!
    console.log("[RemoteVideo] Stream attached, readyState:", videoElement.readyState, "srcObject:", !!videoElement.srcObject);

    let playAttempts = 0;
    const maxAttempts = 10;
    let playbackStarted = false;

    const playVideo = async () => {
      if (playbackStarted) {
        console.log("[RemoteVideo] Playback already started, skipping");
        return;
      }

      playAttempts++;
      try {
        console.log("[RemoteVideo] Attempt", playAttempts, "- Playing video, muted:", videoElement.muted, "readyState:", videoElement.readyState);
        await videoElement.play();
        console.log("[RemoteVideo] ✓ Video playing successfully!");
        playbackStarted = true;
      } catch (error) {
        console.error("[RemoteVideo] Play attempt", playAttempts, "failed:", error);

        // Retry with exponential backoff
        if (playAttempts < maxAttempts) {
          const delay = 100 * Math.min(playAttempts, 5);
          console.log("[RemoteVideo] Retrying in", delay, "ms...");
          setTimeout(playVideo, delay);
        } else {
          console.error("[RemoteVideo] ✗ Failed to play after", maxAttempts, "attempts");
        }
      }
    };

    // Multiple fallback strategies for mobile
    const handleLoadedMetadata = () => {
      console.log("[RemoteVideo] loadedmetadata event fired");
      playVideo();
    };

    const handleLoadedData = () => {
      console.log("[RemoteVideo] loadeddata event fired");
      playVideo();
    };

    const handleCanPlay = () => {
      console.log("[RemoteVideo] canplay event fired");
      playVideo();
    };

    console.log("[RemoteVideo] Initial readyState:", videoElement.readyState);

    // Strategy 1: If metadata already loaded, play immediately
    if (videoElement.readyState >= 1) {
      console.log("[RemoteVideo] Metadata already loaded (readyState >= 1)");
      playVideo();
    } else {
      console.log("[RemoteVideo] Waiting for metadata, adding event listeners");
    }

    // Strategy 2: Listen for various ready events
    videoElement.addEventListener('loadedmetadata', handleLoadedMetadata);
    videoElement.addEventListener('loadeddata', handleLoadedData);
    videoElement.addEventListener('canplay', handleCanPlay);

    // Strategy 3: Force play after delays (mobile Chrome often needs this)
    const forcePlayTimeouts: NodeJS.Timeout[] = [];

    forcePlayTimeouts.push(setTimeout(() => {
      console.log("[RemoteVideo] Force play attempt after 200ms");
      playVideo();
    }, 200));

    forcePlayTimeouts.push(setTimeout(() => {
      console.log("[RemoteVideo] Force play attempt after 500ms");
      playVideo();
    }, 500));

    forcePlayTimeouts.push(setTimeout(() => {
      console.log("[RemoteVideo] Force play attempt after 1000ms");
      playVideo();
    }, 1000));

    return () => {
      videoElement.removeEventListener('loadedmetadata', handleLoadedMetadata);
      videoElement.removeEventListener('loadeddata', handleLoadedData);
      videoElement.removeEventListener('canplay', handleCanPlay);
      forcePlayTimeouts.forEach(timeout => clearTimeout(timeout));
      if (videoElement.srcObject) {
        videoElement.srcObject = null;
      }
    };
  }, [stream, isLocal]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={!isLocal}
      className={className}
      controls={false}
      preload="auto"
      style={{ minWidth: '100px', minHeight: '100px' }}
      // @ts-ignore - webkit attributes for mobile
      webkit-playsinline="true"
      x-webkit-airplay="allow"
    />
  );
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
  const [isLocalSpeaking, setIsLocalSpeaking] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [screenShares, setScreenShares] = useState<ScreenShare[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [showReactionPicker, setShowReactionPicker] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const peersRef = useRef<Map<string, MediaConnection>>(new Map());
  const roomPeersRef = useRef<Set<string>>(new Set());
  const peerInstanceRef = useRef<Peer | null>(null);
  const audioAnalyzersRef = useRef<Map<string, { analyzer: AnalyserNode; dataArray: Uint8Array<ArrayBuffer> }>>(new Map());
  const screenShareConnectionsRef = useRef<Map<string, MediaConnection>>(new Map());
  const addedPeersRef = useRef<Set<string>>(new Set());
  const dataConnectionsRef = useRef<Map<string, DataConnection>>(new Map());
  const initializedRef = useRef(false);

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

    // Prevent double initialization from React Strict Mode
    if (initializedRef.current) {
      console.log("[Init] Already initialized, skipping duplicate initialization");
      return;
    }
    initializedRef.current = true;

    let peerInstance: Peer | null = null;
    let stream: MediaStream | null = null;
    let pollInterval: NodeJS.Timeout | null = null;
    let heartbeatInterval: NodeJS.Timeout | null = null;

    const initializePeer = async () => {
      try {
        console.log("[Init] Starting getUserMedia...");
        console.log("[Init] User agent:", navigator.userAgent);
        console.log("[Init] Platform:", navigator.platform);

        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
            facingMode: "user",
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        console.log("[Init] getUserMedia successful, tracks:", stream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled, readyState: t.readyState })));
        setLocalStream(stream);

        const myPeerId = `${roomCode}-${Math.random().toString(36).substring(2, 9)}`;
        console.log("[Init] Creating peer with ID:", myPeerId);

        peerInstance = new Peer(myPeerId, {
          host: "0.peerjs.com",
          port: 443,
          secure: true,
          debug: 3,
        });

        peerInstance.on("open", async (id) => {
          console.log("My peer ID:", id);
          setConnectionStatus("Connected");
          setPeer(peerInstance);
          peerInstanceRef.current = peerInstance;

          const existingPeers = await joinRoomAPI(id, name);
          console.log("Joined room, existing peers:", existingPeers);

          if (existingPeers && existingPeers.length > 0) {
            existingPeers.forEach((remotePeer: { peerId: string; name: string }, index: number) => {
              if (remotePeer.peerId !== id) {
                roomPeersRef.current.add(remotePeer.peerId);
                // Only initiate call if our ID is lower (prevents both peers calling each other)
                if (id < remotePeer.peerId) {
                  console.log("Will call existing peer (we have lower ID):", remotePeer.peerId);
                  const delay = 1000 + index * 300;
                  setTimeout(() => {
                    if (stream && peerInstance && !peerInstance.destroyed) {
                      callPeer(peerInstance, remotePeer.peerId, remotePeer.name, stream, name);
                    }
                  }, delay);
                } else {
                  console.log("Waiting for peer to call us (they have lower ID):", remotePeer.peerId);
                }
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
          console.log("[Incoming Call] From:", call.peer, "type:", call.metadata?.type, "name:", call.metadata?.name);

          // Setup ICE debugging for incoming calls too
          const setupIncomingICEDebugging = () => {
            const pc = (call as any).peerConnection as RTCPeerConnection | undefined;
            if (!pc) {
              setTimeout(setupIncomingICEDebugging, 100);
              return;
            }

            console.log("[Incoming ICE] PeerConnection available");

            pc.onicecandidate = (event) => {
              if (event.candidate) {
                console.log("[Incoming ICE] Local candidate:", {
                  type: event.candidate.type,
                  protocol: event.candidate.protocol
                });
              }
            };

            pc.oniceconnectionstatechange = () => {
              console.log("[Incoming ICE] Connection state:", pc.iceConnectionState);
              if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
                console.log("[Incoming ICE] ✓ Connection established!");
              }
              if (pc.iceConnectionState === 'failed') {
                console.error("[Incoming ICE] Connection FAILED!");
                pc.restartIce();
              }
            };

            pc.onicecandidateerror = (event: RTCPeerConnectionIceErrorEvent) => {
              console.error("[Incoming ICE] Candidate error:", event.errorText);
            };
          };

          if (call.metadata?.type === "screen") {
            console.log("[Screen Share] Answering screen share call");
            call.answer(stream || undefined);

            call.on("stream", (remoteStream) => {
              console.log("[Screen Share] Received stream from:", call.peer, "tracks:", remoteStream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled })));
              addScreenShare(call.peer, call.metadata?.name || "Unknown", remoteStream);
              screenShareConnectionsRef.current.set(call.peer, call);
            });

            call.on("close", () => {
              console.log("[Screen Share] Closed:", call.peer);
              removeScreenShare(call.peer);
            });

            call.on("error", (err) => {
              console.error("[Screen Share] Error:", err);
              removeScreenShare(call.peer);
            });
          } else {
            if (stream) {
              console.log("[Incoming Call] Answering with local stream, tracks:", stream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled })));

              // Only accept incoming call if we don't already have a connection
              if (!peersRef.current.has(call.peer)) {
                console.log("[Incoming Call] No existing connection, accepting call");
                peersRef.current.set(call.peer, call);
              } else {
                console.log("[Incoming Call] Already have connection, but will still answer for stream exchange");
              }

              call.answer(stream);
              setupIncomingICEDebugging();

              call.on("stream", (remoteStream) => {
                console.log("[Incoming Call] Received remote stream from:", call.peer);
                console.log("[Incoming Call] Remote stream tracks:", remoteStream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled, readyState: t.readyState })));
                addRemotePeer(call.peer, call.metadata?.name || "Unknown", remoteStream);
              });

              call.on("close", () => {
                console.log("[Incoming Call] Closed:", call.peer);
                removeRemotePeer(call.peer);
              });

              call.on("error", (err) => {
                console.error("[Incoming Call] Error:", err);
                removeRemotePeer(call.peer);
              });
            } else {
              console.error("[Incoming Call] No local stream available to answer call");
            }
          }
        });

        // Handle incoming data connections for reactions
        peerInstance.on("connection", (conn) => {
          console.log("[Data] Incoming connection from:", conn.peer);

          conn.on("open", () => {
            console.log("[Data] Connection opened with:", conn.peer);
            dataConnectionsRef.current.set(conn.peer, conn);
          });

          conn.on("data", (data: unknown) => {
            const message = data as { type: string; emoji: string; sender: string };
            if (message.type === "reaction") {
              console.log("[Data] Received reaction:", message.emoji, "from:", message.sender);
              addFloatingReaction(message.emoji, message.sender);
            }
          });

          conn.on("close", () => {
            console.log("[Data] Connection closed with:", conn.peer);
            dataConnectionsRef.current.delete(conn.peer);
          });

          conn.on("error", (err) => {
            console.error("[Data] Connection error with:", conn.peer, err);
            dataConnectionsRef.current.delete(conn.peer);
          });
        });

        peerInstance.on("error", (err: any) => {
          console.error("Peer error:", err);

          // Handle "peer not found" errors - clean up stale peer
          if (err.type === "peer-unavailable") {
            const peerId = err.message?.match(/peer\s+(\S+)/i)?.[1];
            if (peerId) {
              console.log("[Peer Error] Peer unavailable, cleaning up:", peerId);
              roomPeersRef.current.delete(peerId);
              peersRef.current.delete(peerId);
              addedPeersRef.current.delete(peerId);
            }
          } else {
            setConnectionStatus("Connection error - retrying...");
            // Try to reconnect after a short delay
            setTimeout(() => {
              if (peerInstance && !peerInstance.destroyed) {
                setConnectionStatus("Connected");
              }
            }, 2000);
          }
        });
      } catch (err) {
        console.error("Failed to get media:", err);
        setConnectionStatus("Failed to access camera/microphone");
      }
    };

    initializePeer();

    return () => {
      console.log("[Cleanup] Cleaning up peer connection...");
      if (pollInterval) clearInterval(pollInterval);
      if (heartbeatInterval) clearInterval(heartbeatInterval);
      stream?.getTracks().forEach((track) => track.stop());
      peersRef.current.forEach((call) => call.close());
      dataConnectionsRef.current.forEach((conn) => conn.close());
      screenShareConnectionsRef.current.forEach((call) => call.close());
      peerInstance?.destroy();
      if (peerInstance) {
        leaveRoomAPI(peerInstance.id);
      }
      // Clear all refs
      peersRef.current.clear();
      roomPeersRef.current.clear();
      addedPeersRef.current.clear();
      dataConnectionsRef.current.clear();
      screenShareConnectionsRef.current.clear();
      audioAnalyzersRef.current.clear();
      peerInstanceRef.current = null;
      // Reset initialization flag for genuine remounts (Strict Mode is disabled)
      initializedRef.current = false;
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

      // Check if local user is speaking
      const localSpeaker = speakers.find(s => s.id === "local");
      setIsLocalSpeaking(localSpeaker ? localSpeaker.level > 20 : false);

      // Only consider remote speakers for the main view
      const remoteSpeakers = speakers.filter(s => s.id !== "local");
      remoteSpeakers.sort((a, b) => b.level - a.level);

      if (remoteSpeakers.length > 0 && remoteSpeakers[0].level > 20) {
        setActiveSpeaker(remoteSpeakers[0].id);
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
      console.log("[Outgoing Call] Already connected to peer:", peerId);
      return;
    }

    console.log("[Outgoing Call] Initiating call to peer:", peerId, "with name:", peerName);
    console.log("[Outgoing Call] Local stream tracks:", stream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled, readyState: t.readyState })));

    // Mark this peer as being connected to prevent duplicate connections
    const call = peerInstance.call(peerId, stream, { metadata: { name: myName } });

    if (!call) {
      console.error("[Outgoing Call] Failed to create call to peer:", peerId);
      // Remove stale peer from room
      roomPeersRef.current.delete(peerId);
      return;
    }

    peersRef.current.set(peerId, call);

    // Setup comprehensive ICE debugging
    const setupICEDebugging = () => {
      const pc = (call as any).peerConnection as RTCPeerConnection | undefined;
      if (!pc) {
        console.log("[ICE] PeerConnection not available yet, retrying...");
        setTimeout(setupICEDebugging, 100);
        return;
      }

      console.log("[ICE] PeerConnection available, setting up debugging");

      // Log current configuration
      const config = pc.getConfiguration();
      console.log("[ICE] Configuration:", JSON.stringify(config, null, 2));

      // ICE candidate handler
      const originalOnIceCandidate = pc.onicecandidate;
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          console.log("[ICE] Local candidate:", {
            type: event.candidate.type,
            protocol: event.candidate.protocol,
            address: event.candidate.address,
            port: event.candidate.port,
            relatedAddress: event.candidate.relatedAddress,
            relatedPort: event.candidate.relatedPort
          });
        } else {
          console.log("[ICE] ICE gathering complete (null candidate)");
        }
        // Call original handler if exists (PeerJS needs this)
        if (originalOnIceCandidate) {
          originalOnIceCandidate.call(pc, event);
        }
      };

      // Monitor for remote candidates being added
      const originalAddIceCandidate = pc.addIceCandidate.bind(pc);
      pc.addIceCandidate = async (candidate: RTCIceCandidateInit | null | undefined) => {
        console.log("[ICE] Adding REMOTE candidate:", candidate ? {
          candidate: candidate.candidate?.substring(0, 50),
          sdpMid: candidate.sdpMid
        } : "null/empty");
        return originalAddIceCandidate(candidate as RTCIceCandidateInit);
      };

      // ICE connection state change
      pc.oniceconnectionstatechange = () => {
        console.log("[ICE] Connection state changed:", pc.iceConnectionState);
        if (pc.iceConnectionState === 'failed') {
          console.error("[ICE] Connection FAILED! Attempting ICE restart...");
          // Try restarting ICE
          pc.restartIce();
        }
        if (pc.iceConnectionState === 'disconnected') {
          console.warn("[ICE] Connection disconnected");
        }
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          console.log("[ICE] ✓ Connection established!");
          logConnectionDetails(pc);
        }
      };

      // Connection state change
      pc.onconnectionstatechange = () => {
        console.log("[RTC] Connection state:", pc.connectionState);
      };

      // ICE gathering state change
      pc.onicegatheringstatechange = () => {
        console.log("[ICE] Gathering state:", pc.iceGatheringState);
      };

      // Track when remote track is received (preserve original handler!)
      const originalOnTrack = pc.ontrack;
      pc.ontrack = (event) => {
        console.log("[RTC] ontrack event - track kind:", event.track.kind, "readyState:", event.track.readyState);
        console.log("[RTC] ontrack streams:", event.streams.length);
        // CRITICAL: Call the original handler so PeerJS can emit the "stream" event
        if (originalOnTrack) {
          originalOnTrack.call(pc, event);
        }
      };

      // ICE candidate error (for debugging TURN failures)
      pc.onicecandidateerror = (event: RTCPeerConnectionIceErrorEvent) => {
        console.error("[ICE] Candidate error:", {
          errorCode: event.errorCode,
          errorText: event.errorText,
          url: event.url,
          address: event.address,
          port: event.port
        });
      };
    };

    const logConnectionDetails = (pc: RTCPeerConnection) => {
      pc.getStats().then(stats => {
        stats.forEach(report => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            console.log("[ICE] Successful candidate pair:", {
              localCandidateId: report.localCandidateId,
              remoteCandidateId: report.remoteCandidateId,
              bytesReceived: report.bytesReceived,
              bytesSent: report.bytesSent
            });
          }
          if (report.type === 'local-candidate') {
            console.log("[ICE] Local candidate used:", {
              candidateType: report.candidateType,
              protocol: report.protocol,
              address: report.address,
              port: report.port
            });
          }
          if (report.type === 'remote-candidate') {
            console.log("[ICE] Remote candidate used:", {
              candidateType: report.candidateType,
              protocol: report.protocol,
              address: report.address,
              port: report.port
            });
          }
        });
      });
    };

    // Log RTCPeerConnection state
    const logConnectionState = () => {
      const pc = (call as any).peerConnection as RTCPeerConnection | undefined;
      if (pc) {
        console.log("[RTCPeerConnection] State:", {
          connectionState: pc.connectionState,
          iceConnectionState: pc.iceConnectionState,
          iceGatheringState: pc.iceGatheringState,
          signalingState: pc.signalingState
        });

        // Log stats
        pc.getStats().then(stats => {
          stats.forEach(report => {
            if (report.type === 'inbound-rtp' && report.kind === 'video') {
              console.log("[RTCStats] Inbound video:", {
                bytesReceived: report.bytesReceived,
                packetsReceived: report.packetsReceived,
                framesDecoded: report.framesDecoded,
                framesDropped: report.framesDropped
              });
            }
          });
        });
      } else {
        console.log("[RTCPeerConnection] Not available yet");
      }
    };

    // Setup ICE debugging immediately
    setupICEDebugging();

    // Log state periodically
    setTimeout(logConnectionState, 1000);
    setTimeout(logConnectionState, 3000);
    setTimeout(logConnectionState, 5000);
    setTimeout(logConnectionState, 10000);

    call.on("stream", (remoteStream) => {
      console.log("[Outgoing Call] Received remote stream from:", peerId);
      console.log("[Outgoing Call] Remote stream tracks:", remoteStream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled, readyState: t.readyState })));
      logConnectionState();
      addRemotePeer(peerId, peerName, remoteStream);
    });

    call.on("close", () => {
      console.log("[Outgoing Call] Call closed with:", peerId);
      removeRemotePeer(peerId);
      // Also remove from room tracking so polling can rediscover if peer rejoined
      roomPeersRef.current.delete(peerId);
    });

    call.on("error", (err) => {
      console.error("[Outgoing Call] Call error with", peerId, err);
      removeRemotePeer(peerId);
      // Remove from tracking so we can retry with fresh discovery
      roomPeersRef.current.delete(peerId);
      peersRef.current.delete(peerId);
    });
  };

  const addRemotePeer = (peerId: string, peerName: string, stream: MediaStream) => {
    // Use ref to prevent duplicate additions immediately
    if (addedPeersRef.current.has(peerId)) {
      console.log("[addRemotePeer] Peer already added, ignoring duplicate:", peerId);
      return;
    }

    console.log("[addRemotePeer] Adding remote peer to UI:", peerId, peerName);
    addedPeersRef.current.add(peerId);
    setupAudioAnalyzer(peerId, stream);

    // Establish data connection for reactions
    setTimeout(() => {
      establishDataConnection(peerId);
    }, 1000);

    setRemotePeers((prev) => {
      if (prev.some((p) => p.peerId === peerId)) {
        console.log("[addRemotePeer] Peer already in state list:", peerId);
        return prev;
      }
      console.log("[addRemotePeer] New peer added to participants:", peerId);
      return [...prev, { peerId, name: peerName, stream }];
    });
  };

  const removeRemotePeer = (peerId: string) => {
    console.log("[removeRemotePeer] Removing peer:", peerId);
    setRemotePeers((prev) => prev.filter((p) => p.peerId !== peerId));
    peersRef.current.delete(peerId);
    roomPeersRef.current.delete(peerId);
    audioAnalyzersRef.current.delete(peerId);
    addedPeersRef.current.delete(peerId);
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

  // Establish data connection with a peer for reactions
  const establishDataConnection = (peerId: string) => {
    if (!peerInstanceRef.current || dataConnectionsRef.current.has(peerId)) {
      return;
    }

    console.log("[Data] Establishing connection to:", peerId);
    const conn = peerInstanceRef.current.connect(peerId, { reliable: true });

    conn.on("open", () => {
      console.log("[Data] Outgoing connection opened with:", peerId);
      dataConnectionsRef.current.set(peerId, conn);
    });

    conn.on("data", (data: unknown) => {
      const message = data as { type: string; emoji: string; sender: string };
      if (message.type === "reaction") {
        console.log("[Data] Received reaction:", message.emoji, "from:", message.sender);
        addFloatingReaction(message.emoji, message.sender);
      }
    });

    conn.on("close", () => {
      console.log("[Data] Outgoing connection closed with:", peerId);
      dataConnectionsRef.current.delete(peerId);
    });

    conn.on("error", (err) => {
      console.error("[Data] Outgoing connection error with:", peerId, err);
      dataConnectionsRef.current.delete(peerId);
    });
  };

  // Add a floating reaction to the screen
  const addFloatingReaction = (emoji: string, sender: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const x = 10 + Math.random() * 80; // Random horizontal position (10-90%)

    setReactions((prev) => [...prev, { id, emoji, x, sender }]);

    // Remove reaction after animation completes
    setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 3000);
  };

  // Send a reaction to all connected peers
  const sendReaction = (emoji: string) => {
    console.log("[Reaction] Sending:", emoji);

    // Show locally
    addFloatingReaction(emoji, name);

    // Send to all connected peers
    dataConnectionsRef.current.forEach((conn, peerId) => {
      if (conn.open) {
        console.log("[Reaction] Sending to peer:", peerId);
        conn.send({ type: "reaction", emoji, sender: name });
      }
    });

    // Also try to establish connections with peers we haven't connected to yet
    roomPeersRef.current.forEach((peerId) => {
      if (!dataConnectionsRef.current.has(peerId)) {
        establishDataConnection(peerId);
      }
    });

    setShowReactionPicker(false);
  };

  return (
    <div className="flex min-h-screen flex-col" style={{ background: 'var(--charcoal)' }}>
      {/* Film grain overlay */}
      <div className="film-grain" />

      {/* Floating Reactions */}
      <div className="floating-reactions-container">
        {reactions.map((reaction) => (
          <div
            key={reaction.id}
            className="floating-reaction"
            style={{ left: `${reaction.x}%` }}
          >
            <span className="reaction-emoji">{reaction.emoji}</span>
            <span className="reaction-sender">{reaction.sender}</span>
          </div>
        ))}
      </div>

      {/* Header */}
      <header className="relative z-10 px-6 py-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center gap-6">
            <div className="room-badge">
              {roomCode}
            </div>
            <div className="status-connected">
              {connectionStatus === "Connected" ? "Live" : connectionStatus}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm" style={{ color: 'var(--cream-muted)', fontFamily: 'var(--font-body)' }}>
              {name}
            </span>
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium"
              style={{
                background: 'linear-gradient(135deg, var(--burgundy) 0%, var(--burgundy-glow) 100%)',
                color: 'var(--cream)',
                fontFamily: 'var(--font-display)'
              }}
            >
              {name.charAt(0).toUpperCase()}
            </div>
          </div>
        </div>
        <div className="header-divider mt-4" />
      </header>

      {/* Main Content */}
      <main className="flex-1 px-6 pb-6 overflow-hidden relative z-10">
        <div className="max-w-7xl mx-auto h-full">
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-full" style={{ minHeight: 'calc(100vh - 180px)' }}>

            {/* Main Cinema Screen */}
            <div className="lg:col-span-3 h-full">
              <div className="cinema-screen corner-accents h-full flex items-center justify-center relative" style={{ minHeight: '400px' }}>
                {(() => {
                  const remoteScreenShare = screenShares[0];

                  if (remoteScreenShare) {
                    return (
                      <>
                        <video
                          autoPlay
                          playsInline
                          muted
                          ref={(el) => {
                            if (el && remoteScreenShare.stream && el.srcObject !== remoteScreenShare.stream) {
                              console.log("[Video] Setting screen share stream");
                              el.srcObject = remoteScreenShare.stream;
                              el.play().catch(e => console.error("[Video] Screen share play failed:", e));
                            }
                          }}
                          className="w-full h-full object-contain relative z-0"
                        />
                        <div
                          className="absolute bottom-6 left-6 px-4 py-2 rounded-lg flex items-center gap-3 z-10"
                          style={{
                            background: 'rgba(20, 19, 22, 0.9)',
                            border: '1px solid var(--border)',
                            backdropFilter: 'blur(8px)'
                          }}
                        >
                          <svg className="w-4 h-4" style={{ color: 'var(--amber)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                          <span className="text-sm" style={{ color: 'var(--cream)', fontFamily: 'var(--font-body)' }}>
                            {remoteScreenShare.name}&apos;s screen
                          </span>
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
                          muted
                          ref={(el) => {
                            if (el && screenStream && el.srcObject !== screenStream) {
                              el.srcObject = screenStream;
                            }
                          }}
                          className="w-full h-full object-contain relative z-0"
                        />
                        <div
                          className="absolute bottom-6 left-6 px-4 py-2 rounded-lg flex items-center gap-3 z-10"
                          style={{
                            background: 'rgba(20, 19, 22, 0.9)',
                            border: '1px solid var(--border)',
                            backdropFilter: 'blur(8px)'
                          }}
                        >
                          <svg className="w-4 h-4" style={{ color: 'var(--amber)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                          <span className="text-sm" style={{ color: 'var(--cream)', fontFamily: 'var(--font-body)' }}>
                            Your screen
                          </span>
                        </div>
                      </>
                    );
                  }

                  // Show active speaker if someone is speaking, otherwise show first remote peer
                  const activePeer = activeSpeaker
                    ? remotePeers.find((p) => p.peerId === activeSpeaker)
                    : null;

                  // Default to first remote peer if no one is actively speaking
                  const displayPeer = activePeer || remotePeers[0];
                  const isActiveSpeaker = activePeer !== null;

                  if (displayPeer) {
                    return (
                      <>
                        <video
                          autoPlay
                          playsInline
                          ref={(el) => {
                            if (el && displayPeer.stream && el.srcObject !== displayPeer.stream) {
                              console.log("[Video] Setting main view stream for:", displayPeer.peerId);
                              el.srcObject = displayPeer.stream;
                              el.play().catch(e => console.error("[Video] Main view play failed:", e));
                            }
                          }}
                          className="w-full h-full object-cover relative z-0"
                        />
                        <div
                          className="absolute bottom-6 left-6 px-4 py-2 rounded-lg flex items-center gap-3 z-10"
                          style={{
                            background: 'rgba(20, 19, 22, 0.9)',
                            border: '1px solid var(--border)',
                            backdropFilter: 'blur(8px)'
                          }}
                        >
                          {isActiveSpeaker && <span className="speaking-indicator"></span>}
                          <span className="text-sm" style={{ color: 'var(--cream)', fontFamily: 'var(--font-body)' }}>
                            {displayPeer.name}
                          </span>
                        </div>
                      </>
                    );
                  }

                  // Only show empty state when truly alone
                  return (
                    <div className="text-center px-8">
                      <div
                        className="font-display text-2xl mb-3"
                        style={{ color: 'var(--cream-muted)', opacity: 0.6 }}
                      >
                        The Stage Awaits
                      </div>
                      <p
                        className="text-sm"
                        style={{ color: 'var(--cream-muted)', opacity: 0.4, fontFamily: 'var(--font-body)' }}
                      >
                        Share the room code to invite others
                      </p>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Participants Sidebar */}
            <div className="lg:col-span-1">
              <div
                className="h-full rounded-xl p-5 overflow-y-auto deco-border"
                style={{ background: 'var(--surface)' }}
              >
                <h2
                  className="font-display text-lg mb-1"
                  style={{ color: 'var(--amber)' }}
                >
                  Participants
                </h2>
                <p
                  className="text-xs mb-5 uppercase tracking-wider"
                  style={{ color: 'var(--cream-muted)', opacity: 0.6 }}
                >
                  {remotePeers.length + 1} in room
                </p>

                <div className="space-y-4">
                  {/* Local user card */}
                  <div className="participant-card animate-fade-up">
                    <div className="video-frame aspect-video">
                      <video
                        autoPlay
                        playsInline
                        muted
                        ref={(el) => {
                          if (el && localStream && el.srcObject !== localStream) {
                            el.srcObject = localStream;
                          }
                        }}
                      />
                    </div>
                    <div
                      className="px-3 py-2 flex items-center justify-between"
                      style={{ borderTop: '1px solid var(--border)' }}
                    >
                      <span
                        className="text-sm font-medium"
                        style={{ color: 'var(--cream)', fontFamily: 'var(--font-body)' }}
                      >
                        {name}
                        <span style={{ color: 'var(--cream-muted)', opacity: 0.6 }}> (You)</span>
                      </span>
                      {isLocalSpeaking && <span className="speaking-indicator"></span>}
                    </div>
                  </div>

                  {/* Remote peer cards */}
                  {remotePeers.map((remotePeer, index) => {
                    // Hide the peer that's displayed in the main view
                    // (either the active speaker or the first peer if no one is speaking)
                    const mainViewPeerId = activeSpeaker || remotePeers[0]?.peerId;
                    if (remotePeer.peerId === mainViewPeerId) return null;
                    return (
                      <div
                        key={remotePeer.peerId}
                        className="participant-card animate-fade-up"
                        style={{ animationDelay: `${(index + 1) * 100}ms` }}
                      >
                        <div className="video-frame aspect-video">
                          <video
                            autoPlay
                            playsInline
                            ref={(el) => {
                              if (el && remotePeer.stream && el.srcObject !== remotePeer.stream) {
                                console.log("[Video] Setting sidebar stream for:", remotePeer.peerId);
                                const clonedStream = new MediaStream();
                                remotePeer.stream.getTracks().forEach(track => {
                                  clonedStream.addTrack(track);
                                });
                                el.srcObject = clonedStream;
                                const tryPlay = () => {
                                  el.play().catch(() => {});
                                };
                                tryPlay();
                                setTimeout(tryPlay, 500);
                              }
                            }}
                          />
                        </div>
                        <div
                          className="px-3 py-2"
                          style={{ borderTop: '1px solid var(--border)' }}
                        >
                          <span
                            className="text-sm font-medium"
                            style={{ color: 'var(--cream)', fontFamily: 'var(--font-body)' }}
                          >
                            {remotePeer.name}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Control Bar */}
      <footer className="relative z-10 px-6 py-5">
        <div className="header-divider mb-5" />
        <div className="flex items-center justify-center gap-4 max-w-7xl mx-auto">
          <button
            onClick={toggleAudio}
            className={`btn-cinema ${!isAudioEnabled ? 'btn-cinema-active' : ''}`}
            title={isAudioEnabled ? 'Mute microphone' : 'Unmute microphone'}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {isAudioEnabled ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2"
                />
              )}
            </svg>
          </button>

          <button
            onClick={toggleVideo}
            className={`btn-cinema ${!isVideoEnabled ? 'btn-cinema-active' : ''}`}
            title={isVideoEnabled ? 'Turn off camera' : 'Turn on camera'}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {isVideoEnabled ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
                />
              )}
            </svg>
          </button>

          <button
            onClick={isScreenSharing ? stopScreenShare : startScreenShare}
            className={`btn-cinema ${isScreenSharing ? 'glow-amber' : ''}`}
            style={isScreenSharing ? { borderColor: 'var(--amber)', color: 'var(--amber)' } : {}}
            title={isScreenSharing ? 'Stop sharing' : 'Share screen'}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
              />
            </svg>
          </button>

          {/* Reaction Picker */}
          <div className="relative" style={{ zIndex: 50 }}>
            <button
              onClick={() => setShowReactionPicker(!showReactionPicker)}
              className={`btn-cinema ${showReactionPicker ? 'glow-amber' : ''}`}
              style={showReactionPicker ? { borderColor: 'var(--amber)', color: 'var(--amber)' } : {}}
              title="Send reaction"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </button>

            {showReactionPicker && (
              <div className="reaction-picker">
                {REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => sendReaction(emoji)}
                    className="reaction-picker-item"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="w-px h-8 mx-2" style={{ background: 'var(--border)' }} />

          <button
            onClick={leaveCall}
            className="btn-cinema btn-cinema-danger"
            title="Leave call"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M16 8l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M5 3a2 2 0 00-2 2v1c0 8.284 6.716 15 15 15h1a2 2 0 002-2v-3.28a1 1 0 00-.684-.948l-4.493-1.498a1 1 0 00-1.21.502l-1.13 2.257a11.042 11.042 0 01-5.516-5.517l2.257-1.128a1 1 0 00.502-1.21L9.228 3.683A1 1 0 008.279 3H5z"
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
        <div
          className="flex min-h-screen items-center justify-center"
          style={{ background: 'var(--charcoal)' }}
        >
          <div className="text-center">
            <div
              className="font-display text-2xl mb-2"
              style={{ color: 'var(--amber)' }}
            >
              Preparing the Stage
            </div>
            <p
              className="text-sm"
              style={{ color: 'var(--cream-muted)', opacity: 0.6 }}
            >
              Setting up your experience...
            </p>
          </div>
        </div>
      }
    >
      <CallContent />
    </Suspense>
  );
}
