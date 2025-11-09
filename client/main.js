
const canvasEl = document.getElementById("canvas");
const usersEl = document.getElementById("users");
const app = new CanvasApp(canvasEl, usersEl);

document
  .getElementById("tool")
  .addEventListener("change", (e) => app.setTool(e.target.value));
document
  .getElementById("color")
  .addEventListener("input", (e) => app.setColor(e.target.value));
document
  .getElementById("size")
  .addEventListener("input", (e) => app.setSize(parseInt(e.target.value)));

document
  .getElementById("undo")
  .addEventListener("click", () => WS.sendOp({ type: "undo" }));
document
  .getElementById("redo")
  .addEventListener("click", () => WS.sendOp({ type: "redo" }));

app.attachInput();

// socket events
WS.onInit((data) => {
  app.setUserMeta(data.userId, data.color);
  // hydrate history
  if (data.history && data.history.length) {
    // data.history is array of { seq, userId, op }
    for (const item of data.history) {
      app.strokes.push(item);
    }
    app.redrawAll();
  }
});

WS.onUsers((users) => {
  app.setUsersList(users);
});

WS.onOp((item) => {
  // item: { seq, userId, op }
  app.applyServerOp(item);
});
