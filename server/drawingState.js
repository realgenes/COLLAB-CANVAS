// server/drawingState.js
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
    this.undoStack = []; // stores strokeIds for GLOBAL undo
    this.redoStack = []; // stores strokeIds for GLOBAL redo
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
    // Return minimal data needed to reconstruct canvas: all ops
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
      // GLOBAL UNDO
      const undoneStrokeId = this.undoStack.pop();
      if (undoneStrokeId) {
        this.redoStack.push(undoneStrokeId);
        // Mark all operations with this strokeId as undone
        for (const item of this.history) {
          const itemStrokeId = item.op.stroke?.id || item.op.strokeId;
          if (itemStrokeId === undoneStrokeId) {
            item.op._undone = true;
          }
        }
        enriched.op.strokeId = undoneStrokeId;
      }
      this.history.push(enriched);
    } else if (op.type === "redo") {
      // GLOBAL REDO
      const redoneStrokeId = this.redoStack.pop();
      if (redoneStrokeId) {
        this.undoStack.push(redoneStrokeId);
        // Mark all operations with this strokeId as not undone
        for (const item of this.history) {
          const itemStrokeId = item.op.stroke?.id || item.op.strokeId;
          if (itemStrokeId === redoneStrokeId) {
            item.op._undone = false;
          }
        }
        enriched.op.strokeId = redoneStrokeId;
      }
      this.history.push(enriched);
    } else {
      // Normal operation
      this.history.push(enriched);

      // If this is the end of a stroke, add it to the undo stack
      // and clear the redo stack
      if (op.type === "stroke-end" && op.stroke?.id) {
        this.undoStack.push(op.stroke.id);
        this.redoStack.length = 0; // Clear redo stack on new action
      }
    }

    return enriched;
  }
}

module.exports = { DrawingState };
