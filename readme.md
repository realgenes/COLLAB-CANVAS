# Real-Time Collaborative Canvas

This project is a multi-user, real-time collaborative drawing application built with Node.js, Express, Socket.io, and vanilla JavaScript (HTML5 Canvas).

## Features

* **Real-time Drawing:** See other users' strokes appear on your canvas instantly.
* **Shared Tools:** Includes Brush and Eraser tools.
* **Stroke Customization:** Adjust stroke color and size.
* **Presence:** See a list of all currently connected users.
* **Live Cursors:** See the cursor positions of other users as they move.
* **Global Undo/Redo:** Undo or redo the last strokes drawn by *any* user on the canvas.
* **Persistence:** The canvas state is stored on the server and sent to new users on connection.

## Technical Stack

* **Backend:** Node.js, Express, Socket.io
* **Frontend:** Vanilla JavaScript (ES6+), HTML5 Canvas, CSS3

## Setup and Running

The `package.json` is located within the `/server` directory.

1.  **Clone the repository:**
    ```sh
    git clone <your-repo-url>
    cd collaborative-canvas
    ```

2.  **Navigate to the server directory and install dependencies:**
    ```sh
    cd server
    npm install
    ```

3.  **Start the server:**
    * For development (with auto-restarting via `nodemon`):
        ```sh
        npm run dev
        ```
    * For production:
        ```sh
        npm start
        ```

4.  **Access the application:**
    The server will start (by default) on `http://localhost:3000`.

5.  **Test with multiple users:**
    Open `http://localhost:3000` in two or more separate browser windows or tabs. Drawing in one window will appear in all other windows. You can also test the global undo/redo functionality.

## Known Limitations

* **Single Room:** This implementation supports a single, global canvas. It does not have discrete, joinable rooms.
* **Performance:** The server sends the *entire* drawing history to new users, which could be slow for a very long-running session. A production app might use canvas state snapshotting.
* **Stroke Smoothing:** Strokes are rendered as raw points, without Bezier curve smoothing, which can make fast strokes look angular.

