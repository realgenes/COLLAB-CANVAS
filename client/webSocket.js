// client/websocket.js
const DEFAULT_WS_PORT = 3000;
// Allow overriding the websocket URL by defining window.COLLAB_CANVAS_WS_URL before this script loads
let socketBaseUrl = window.COLLAB_CANVAS_WS_URL;

if (!socketBaseUrl && typeof window !== "undefined") {
  const { protocol, hostname, port } = window.location;
  const normalizedPort = port || (protocol === "https:" ? "443" : "80");
  if (normalizedPort !== String(DEFAULT_WS_PORT)) {
    socketBaseUrl = `${protocol}//${hostname}:${DEFAULT_WS_PORT}`;
  }
}

const socket = socketBaseUrl
  ? io(socketBaseUrl, { withCredentials: false })
  : io();

// Add connection logging
socket.on("connect", () => {
  console.log("✅ Connected to server", socket.id);
});

socket.on("disconnect", () => {
  console.log("❌ Disconnected from server");
});

socket.on("connect_error", (err) => {
  console.error("Connection error:", err);
});

const WS = {
  onInit(cb) {
    socket.on("init", cb);
  },
  onOp(cb) {
    socket.on("op", cb);
  },
  onUsers(cb) {
    socket.on("users", cb);
  },
  sendOp(op) {
    socket.emit("draw-op", op);
  },
};
