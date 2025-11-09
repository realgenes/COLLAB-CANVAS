// server/server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { DrawingState } = require("./drawingState.js");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

app.use(express.static(__dirname + "/../client"));

const state = new DrawingState();

io.on("connection", (socket) => {
  const user = state.addUser(socket.id);
  socket.emit("init", {
    userId: user.id,
    color: user.color,
    seq: state.seq,
    history: state.getHistorySnapshot(),
  });

  io.emit("users", state.getUsersList());

  socket.on("draw-op", (op) => {
    // op: { type: 'stroke'|'cursor'|'erase'|'undo'|'redo', stroke }
    const applied = state.applyOp(op, socket.id);
    // broadcast the ordered op
    io.emit("op", applied);
  });

  socket.on("disconnect", () => {
    state.removeUser(socket.id);
    io.emit("users", state.getUsersList());
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Server listening on", PORT));
