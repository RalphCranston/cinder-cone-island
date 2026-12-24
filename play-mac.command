#!/bin/bash
# Double-click this file in Finder to play Cinder Cone Island (WebXR).
# Serves HTTPS so Meta Quest 3 / 3S Browser can enter WebXR immediately.
cd "$(dirname "$0")" || exit 1

if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js / npm is required."
  read -r -p "Press Enter to close..."
  exit 1
fi

LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "localhost")
echo "=========================================================="
echo "  CINDER CONE ISLAND — WebXR (Three.js + Quest 3 / 3S)"
echo "=========================================================="
echo "  Desktop Browser : https://localhost:5173"
echo "  Meta Quest 3/3S : https://${LAN_IP}:5173"
echo "  (Accept the self-signed certificate warning in Quest Browser)"
echo "=========================================================="
echo "Close this window or press Ctrl+C to stop."

(sleep 2 && open "https://localhost:5173") &
npm run dev
