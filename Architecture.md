# Architecture and Data Flow

This document details the architecture, WebSocket protocol, and state management strategies for the Collaborative Canvas application.

## 1. Data Flow Diagram

The flow of a single drawing operation ("op") is as follows:
[User A Client] --(pointerdown/move)--> [Client A: canvas.js] | +-- 1. Optimistic local draw (drawStrokePart) | +-- 2. Send Op via WebSocket (WS.sendOp) { type: 'stroke-start' | 'stroke-patch' | 'stroke-end', ... } | v [Server: server.js] --(socket.on 'draw-op')--> [Server: drawingState.js] | +-- 3. Assign global sequence number (seq++) | +-- 4. Store enriched op in history: { seq, userId, op } | +-- 5. Handle special ops (Undo/Redo logic) | +-- 6. Broadcast enriched op to all clients (io.emit 'op') { seq, userId, op } | v [User A Client] --(WS.onOp)--> [Client A: canvas.js] [User B Client] --(WS.onOp)--> [Client B: canvas.js] [User C Client] --(WS.onOp)--> [Client C: canvas.js] | +-- 7. All clients receive ordered op (applyServerOp) | +-- 8. (Client A ignores its own op, as it was drawn optimistically) | +-- 9. (Clients B, C render the stroke from the op) | +-- 10. All clients call redrawAll() for Undo/Redo ops to rebuild state.

## 2. WebSocket Protocol (Socket.io Events)

### Client-to-Server (`socket.emit`)

* `draw-op` (payload: `op`)
    * `op = { type: 'stroke-start', stroke }`: Sent on `pointerdown`.
    * `op = { type: 'stroke-patch', strokeId, points }`: Sent on `pointermove` (throttled).
    * `op = { type: 'stroke-end', stroke }`: Sent on `pointerup`.
    * `op = { type: 'cursor', x, y }`: Sent on `pointermove` (unthrottled).
    * `op = { type: 'undo' }`: Sent when user clicks "Undo".
    * `op = { type: 'redo' }`: Sent when user clicks "Redo".

### Server-to-Client (`socket.on`)

* `init` (payload: `{ userId, color, seq, history }`)
    * Sent to a client immediately on connection.
    * `history`: An array of all past `op` objects (with `seq` and `userId`) needed to rebuild the canvas.
* `users` (payload: `userList`)
    * Sent to all clients when any user connects or disconnects.
    * `userList`: `[{ id, color }, ...]
* `op` (payload: `item`)
    * Broadcast to all clients when any client sends a `draw-op`.
    * `item`: `{ seq, userId, op }`
    * This is the sequenced, "blessed" operation from the server that all clients must apply.

## 3. Undo/Redo Strategy (Global)

The "tricky part" of the assignment was implementing a **global** undo/redo. This implementation achieves this using two stacks on the server (`undoStack`, `redoStack`) inside the `DrawingState` class.

* **State:**
    * `history`: An array of *all* operations.
    * `undoStack`: A stack storing `strokeId` strings of strokes that can be undone.
    * `redoStack`: A stack storing `strokeId` strings of strokes that can be redone.
    * `op._undone` (boolean flag): Each operation in the `history` array has an `_undone` flag.

* **Drawing (`stroke-end`):**
    1.  When a `stroke-end` operation is received, its `stroke.id` is pushed onto the `undoStack`.
    2.  The `redoStack` is cleared, as a new action invalidates the previous redo path.

* **Undo Operation:**
    1.  Server receives a `{ type: 'undo' }` op.
    2.  It pops the most recent `strokeId` from the `undoStack`.
    3.  If a `strokeId` is popped, it is pushed onto the `redoStack`.
    4.  The server iterates through its *entire* `history` and marks `op._undone = true` for *all* operations (start, patch, end) matching that `strokeId`, regardless of which user drew it.
    5.  The server broadcasts an `op` of `{ type: 'undo', strokeId }` to all clients.
    6.  All clients receive this op, find all strokes in their local list with that `strokeId`, set their `_undone` flag to `true`, and trigger a full `redrawAll()`.

* **Redo Operation:**
    1.  Server receives a `{ type: 'redo' }` op.
    2.  It pops the most recent `strokeId` from the `redoStack`.
    3.  If a `strokeId` is popped, it is pushed back onto the `undoStack`.
    4.  The server iterates through its `history` and marks `op._undone = false` for all operations matching that `strokeId`.
    5.  The server broadcasts an `op` of `{ type: 'redo', strokeId }` to all clients.
    6.  All clients receive this op, find all strokes with that `strokeId`, set `_undone = false`, and trigger `redrawAll()`.

* **Client Redraw:**
    * The client's `redrawAll()` function iterates through its local `strokes` array and *skips* rendering any stroke where `op._undone` is `true`.

## 4. Performance Decisions

* **Throttling:** `pointermove` events fire extremely quickly. To avoid flooding the network, `stroke-patch` operations are batched and sent on a throttle (e.g., every 30ms) in `client/canvas.js`.
* **Optimistic UI:** The user drawing sees their own stroke immediately (`drawStrokePart`) without waiting for the server roundtrip. This feels instantaneous. The server's broadcasted "echo" of their own op is simply ignored.
* **Partial vs. Full Strokes:** The protocol sends `stroke-start`, `stroke-patch`, and `stroke-end` events. This allows other users to see strokes *as they are being drawn* (real-time sync) rather than only seeing the full stroke after the user lifts their pointer.
* **State Reconstruction:** New clients rebuild the canvas by re-playing the entire `history` array. This is simple and guarantees consistency but is not scalable. A snapshot-based approach (e.g., sending a base64 image of the current canvas + ops *since* the snapshot) would be a better production solution.

## 5. Conflict Resolution

Conflicts (e.g., two users drawing in the same place) are resolved implicitly by the server.

1.  All operations are sent to the central `server.js`.
2.  The server (`drawingState.js`) assigns a unique, global, sequential ID (`seq`) to every operation it receives, in the order it receives them.
3.  It broadcasts these sequenced operations to all clients.
4.  All clients apply the operations in the *exact same order* based on `seq`.

This creates a **strong eventual consistency** model. Because all clients have the same set of operations and apply them in the same order, their canvas state will inevitably converge to be identical, even if network latency causes them to receive ops in a slightly different order initially (they would be buffered and applied by `seq` in a more robust implementation; this one relies on TCP ordering).