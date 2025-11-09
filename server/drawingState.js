// server/drawing-state.js
const COLORS = [
  "#e6194b",
  "#3cb44b",
  "#ffe119",
  "#4363d8",
  "#f58231",
  "#911eb4",
  "#46f0f0",
  "#f032e6",
  "#bcf60c",
  "#fabebe",
];

class DrawingState {
  constructor() {
    this.seq = 0; // global sequence counter
    this.history = []; // ordered list of ops { seq, op }
    this.users = {}; // socketId -> { id, color }
    this.nextUserId = 1;
    this.undoStack = []; // for global undo history (store seq of user ops)
    this.redoStack = [];
  }

  addUser(socketId) {
    const id = `u${this.nextUserId++}`;
    const color = COLORS[(this.nextUserId - 2) % COLORS.length];
    const user = { id, color, socketId };
    this.users[socketId] = user;
    return user;
  }

  removeUser(socketId) {
    delete this.users[socketId];
  }

  getUsersList() {
    return Object.values(this.users).map((u) => ({ id: u.id, color: u.color }));
  }

  nextSeq() {
    return ++this.seq;
  }

  getHistorySnapshot() {
    // Return minimal data needed to reconstruct canvas: all stroke ops
    // (You may compress or snapshot in production)
    return this.history.slice();
  }

  applyOp(op, socketId) {
    const seq = this.nextSeq();
    const user = this.users[socketId];
    const userId = user ? user.id : "unknown";
    const enriched = {
      seq,
      userId,
      op,
    };

    if (op.type === "undo") {
      // Find last stroke-end by THIS user that is not undone
      let undoneStrokeId = null;
      for (let i = this.history.length - 1; i >= 0; i--) {
        const candidate = this.history[i];
        if (
          candidate.userId === userId &&
          !candidate.op._undone &&
          candidate.op.type === "stroke-end"
        ) {
          // Found the last stroke-end, mark all operations with this strokeId as undone
          undoneStrokeId = candidate.op.stroke?.id;
          if (undoneStrokeId) {
            // Mark all operations with this strokeId as undone
            for (const item of this.history) {
              if (item.userId === userId) {
                const itemStrokeId = item.op.stroke?.id || item.op.strokeId;
                if (itemStrokeId === undoneStrokeId) {
                  item.op._undone = true;
                }
              }
            }
          }
          break;
        }
      }
      // Include the strokeId in the enriched op so clients know what to undo
      enriched.op.strokeId = undoneStrokeId;
      this.history.push(enriched);
    } else if (op.type === "redo") {
      // Find last undone stroke-end by THIS user
      let redoneStrokeId = null;
      for (let i = this.history.length - 1; i >= 0; i--) {
        const candidate = this.history[i];
        if (
          candidate.userId === userId &&
          candidate.op._undone &&
          candidate.op.type === "stroke-end"
        ) {
          // Found the last undone stroke-end, mark all operations with this strokeId as not undone
          redoneStrokeId = candidate.op.stroke?.id;
          if (redoneStrokeId) {
            // Mark all operations with this strokeId as not undone
            for (const item of this.history) {
              if (item.userId === userId) {
                const itemStrokeId = item.op.stroke?.id || item.op.strokeId;
                if (itemStrokeId === redoneStrokeId) {
                  item.op._undone = false;
                }
              }
            }
          }
          break;
        }
      }
      // Include the strokeId in the enriched op so clients know what to redo
      enriched.op.strokeId = redoneStrokeId;
      this.history.push(enriched);
    } else {
      this.history.push(enriched);
    }

    return enriched;
  }
}

module.exports = { DrawingState };
