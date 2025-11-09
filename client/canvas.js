// client/canvas.js
class CanvasApp {
  constructor(canvasEl, usersEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d");
    this.usersEl = usersEl;

    // drawing state
    this.drawing = false;
    this.currentStroke = null; // { id, points:[], color, size, tool }
    this.strokes = []; // applied strokes (local + remote), stores {seq, op}
    this.pendingLocal = {}; // local strokeId -> temporary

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

    // smoothing threshold & throttling
    this.lastEmit = 0;
    this.emitInterval = 30; // ms throttle for sending points
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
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
      };
      // optimistic local draw of first point
      this.drawStrokePart(this.currentStroke, false);
      // send 'start' event (we treat as part of stroke)
      WS.sendOp({ type: "stroke-start", stroke: this.currentStroke });
      this.lastEmit = performance.now();
    });

    this.canvas.addEventListener("pointermove", (e) => {
      const [x, y] = toPoint(e);
      // always send cursor location
      WS.sendOp({ type: "cursor", x, y });

      if (!this.drawing) return;
      this.currentStroke.points.push([x, y]);

      const now = performance.now();
      if (now - this.lastEmit > this.emitInterval) {
        // batch the recent points and send
        WS.sendOp({
          type: "stroke-patch",
          strokeId: this.currentStroke.id,
          points: this.currentStroke.points.slice(-8),
        });
        this.lastEmit = now;
      }

      this.drawStrokePart(this.currentStroke, true);
    });

    this.canvas.addEventListener("pointerup", (e) => {
      if (!this.drawing) return;
      this.drawing = false;
      // finalize stroke
      WS.sendOp({ type: "stroke-end", stroke: this.currentStroke });
      // locally add to stroke list (will also be added again when server echoes with seq)
      this.currentStroke = null;
    });

    // Undo / Redo handlers are wired in main.js to send control ops
  }

  // draw stroke or a part of it
  drawStrokePart(stroke, isPartial) {
    const pts = stroke.points;
    if (pts.length < 2) return;

    const ctx = this.ctx;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = stroke.size;
    ctx.strokeStyle = stroke.color;

    // Draw the path
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();
  }

  // full redraw from strokes array (applies tombstones)
  redrawAll() {
    const rect = this.canvas.getBoundingClientRect();
    this.ctx.clearRect(0, 0, rect.width, rect.height);

    // Render all non-undone strokes
    for (const item of this.strokes) {
      const op = item.op;
      if (op._undone) continue;

      // Render any stroke-related operation that has a stroke object
      if (op.stroke) {
        this.renderStroke(op.stroke);
      }
    }
  }

  renderStroke(stroke) {
    if (!stroke || !stroke.points || stroke.points.length === 0) return;

    const ctx = this.ctx;
    ctx.save();

    if (stroke.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
    } else {
      ctx.globalCompositeOperation = "source-over";
    }

    ctx.strokeStyle = stroke.color;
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

  // process a server op (ordered by seq)
  applyServerOp(item) {
    const { seq, userId, op } = item;
   
    // store op
    this.strokes.push(item);

    if (op.type === "cursor") {
      this.updateCursor(userId, op.x, op.y);
    } else if (
      op.type === "stroke" ||
      op.type === "stroke-start" ||
      op.type === "stroke-patch" ||
      op.type === "stroke-end"
    ) {
      // For stroke operations, render the stroke if it exists and is not undone
      if (op.stroke && !op._undone) {
        this.renderStroke(op.stroke);
      }
    } else if (op.type === "undo" || op.type === "redo") {
      // Update the _undone flag for all operations with this strokeId
      if (op.strokeId) {
        const shouldBeUndone = op.type === "undo";
        for (const item of this.strokes) {
          const itemStrokeId = item.op.stroke?.id || item.op.strokeId;
          if (itemStrokeId === op.strokeId && item.userId === userId) {
            item.op._undone = shouldBeUndone;
          }
        }
      }
      // Redraw all to reflect the changes
      this.redrawAll();
    }
  }

  updateCursor(userId, x, y) {
    if (!this.cursors[userId]) {
      const el = document.createElement("div");
      el.className = "cursor";
      el.style.background = "#333";
      el.textContent = userId;
      el.style.left = x + "px";
      el.style.top = y + "px";
      this.canvas.parentElement.appendChild(el);
      this.cursors[userId] = { el };
    } else {
      this.cursors[userId].el.style.left = x + "px";
      this.cursors[userId].el.style.top = y + "px";
    }
  }

  setUserMeta(userId, color) {
    this.userId = userId;
    this.userColor = color;
    document.getElementById("me").textContent = `You: ${userId}`;
  }

  setUsersList(users) {
    this.usersEl.innerHTML = users
      .map((u) => `<div style="color:${u.color}">${u.id}</div>`)
      .join("");
  }
}
