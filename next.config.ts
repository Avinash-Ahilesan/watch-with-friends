import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Disable React Strict Mode to prevent double-mounting issues with WebRTC/PeerJS
  // WebRTC connections are stateful and don't work well with Strict Mode's double-mount behavior
  reactStrictMode: false,
};

export default nextConfig;
