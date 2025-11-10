// client/canvas.js
class CanvasApp {
  constructor(canvasEl, usersEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d");
    this.usersEl = usersEl;

    // drawing state
    this.drawing = false;
    this.currentStroke = null; // { id, points:[], color, size, tool, patchBuffer:[] }
    this.strokes = []; // applied strokes (local + remote), stores {seq, userId, op}

    this.resize();
    window.addEventListener("resize", () => this.resize());

    // Input settings
    this.tool = "brush";
    this.color = "#000";
    this.size = 4;

    // user meta
    this.userId = null;
    this.userColor = null;

    // remote cursors: userId -> {x,y,el}
    this.cursors = {};

    // throttling
    this.lastEmit = 0;
    this.emitInterval = 30; // ms throttle for sending points
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.canvas.width = rect.width * devicePixelRatio;
    this.canvas.height = rect.height * devicePixelRatio;
    this.ctx.scale(devicePixelRatio, devicePixelRatio);
    this.redrawAll();
  }

  setTool(tool) {
    this.tool = tool;
  }
  setColor(c) {
    this.color = c;
  }
  setSize(s) {
    this.size = s;
  }

  attachInput() {
    const toPoint = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      return [x, y];
    };

    this.canvas.addEventListener("pointerdown", (e) => {
      this.drawing = true;
      const [x, y] = toPoint(e);
      this.currentStroke = {
        id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        points: [[x, y]],
        color: this.tool === "eraser" ? "#ffffff" : this.color,
        size: this.size,
        tool: this.tool,
        patchBuffer: [], // <-- FIX: Initialize the patch buffer
      };

      this.redrawAll();

      WS.sendOp({ type: "stroke-start", stroke: this.currentStroke });
      this.lastEmit = performance.now();
    });

    this.canvas.addEventListener("pointermove", (e) => {
      const [x, y] = toPoint(e);
      if (this.userId) {
        WS.sendOp({ type: "cursor", x, y });
      }
      if (!this.drawing) return;

      // Add point to both the full stroke (for optimistic render)
      // and the patch buffer (for sending)
      this.currentStroke.points.push([x, y]);
      this.currentStroke.patchBuffer.push([x, y]); // <-- FIX

      this.redrawAll();

      const now = performance.now();
      if (now - this.lastEmit > this.emitInterval) {
        if (this.currentStroke.patchBuffer.length > 0) {
          WS.sendOp({
            type: "stroke-patch",
            strokeId: this.currentStroke.id,
            points: this.currentStroke.patchBuffer, // <-- FIX: Send the buffer
          });
          this.currentStroke.patchBuffer = []; // <-- FIX: Clear the buffer
        }
        this.lastEmit = now;
      }
    });

    const onPointerUp = () => {
      if (!this.drawing) return;
      this.drawing = false;

      // FIX: Send any remaining points in the buffer
      if (
        this.currentStroke.patchBuffer &&
        this.currentStroke.patchBuffer.length > 0
      ) {
        WS.sendOp({
          type: "stroke-patch",
          strokeId: this.currentStroke.id,
          points: this.currentStroke.patchBuffer,
        });
      }

      WS.sendOp({ type: "stroke-end", stroke: this.currentStroke });
      this.currentStroke = null;
    };

    this.canvas.addEventListener("pointerup", onPointerUp);
    this.canvas.addEventListener("pointerleave", onPointerUp);
  }

  redrawAll() {
    const rect = this.canvas.getBoundingClientRect();
    this.ctx.clearRect(0, 0, rect.width, rect.height);

    this.strokes.sort((a, b) => a.seq - b.seq);

    const strokeMap = {};

    // First pass: build stroke map
    for (const item of this.strokes) {
      const op = item.op;
      if (op.type === "stroke-start") {
        strokeMap[op.stroke.id] = {
          ...op.stroke,
          points: [...op.stroke.points],
          _undone: false,
        };
      } else if (op.type === "stroke-patch" && strokeMap[op.strokeId]) {
        strokeMap[op.strokeId].points.push(...op.points);
      }
    }

    // Second pass: apply undo/redo
    for (const item of this.strokes) {
      const op = item.op;
      if (op.type === "undo" && op.strokeId && strokeMap[op.strokeId]) {
        strokeMap[op.strokeId]._undone = true;
      } else if (op.type === "redo" && op.strokeId && strokeMap[op.strokeId]) {
        strokeMap[op.strokeId]._undone = false;
      }
    }

    // Render visible strokes
    for (const strokeId in strokeMap) {
      const stroke = strokeMap[strokeId];
      if (!stroke._undone) {
        this.renderStroke(stroke);
      }
    }

    // Always render the current optimistic stroke on top
    if (this.currentStroke) {
      this.renderStroke(this.currentStroke);
    }
  }

  renderStroke(stroke) {
    if (!stroke || !stroke.points || stroke.points.length === 0) return;
    const ctx = this.ctx;
    ctx.save();
    if (stroke.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "#ffffff";
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = stroke.color;
    }
    ctx.lineWidth = stroke.size;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(stroke.points[0][0], stroke.points[0][1]);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i][0], stroke.points[i][1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  applyServerOp(item) {
    const { userId, op } = item;
    this.strokes.push(item);

    if (op.type === "cursor") {
      if (userId !== this.userId) {
        this.updateCursor(userId, op.x, op.y);
      }
    } else {
      this.redrawAll();
    }
  }

  updateCursor(userId, x, y) {
    let user = this.usersEl.querySelector(`[data-id="${userId}"]`);
    if (!user) return;
    const color = user.style.color;

    if (!this.cursors[userId]) {
      const el = document.createElement("div");
      el.className = "cursor";
      el.style.background = color || "#333";
      el.textContent = user.textContent;
      this.canvas.parentElement.appendChild(el);
      this.cursors[userId] = { el };
    }
    this.cursors[userId].el.style.left = x + "px";
    this.cursors[userId].el.style.top = y + "px";
  }

  setUserMeta(userId, color) {
    this.userId = userId;
    this.userColor = color;
    const meEl = document.getElementById("me");
    if (meEl) {
      meEl.textContent = `You: ${userId}`;
      meEl.style.color = color;
    }
  }

  setUsersList(users) {
    this.usersEl.innerHTML = users
      .map(
        (u) => `<div style="color:${u.color}" data-id="${u.id}">${u.id}</div>`
      )
      .join("");

    const connectedUserIds = new Set(users.map((u) => u.id));
    for (const userId in this.cursors) {
      if (!connectedUserIds.has(userId)) {
        this.cursors[userId].el.remove();
        delete this.cursors[userId];
      }
    }
  }
}
