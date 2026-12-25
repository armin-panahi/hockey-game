// One invitation, one reserved red mallet. Never replace a missing seat by name or order.
function setupPhone(load = () => import("https://controller.plus/sdk/src/relay-host.mjs")) {
    const el = key => document.getElementById("phone-" + key);
    const panel = el("panel"), pair = el("pair"), stop = el("stop");
    const status = el("status"), connect = el("connect");
    const qr = el("qr"), code = el("code");
    let session, timer, stick = null;

    function hideInvite() {
        qr.hidden = true;
        qr.removeAttribute("src");
        code.textContent = "";
    }

    function end(message = "") {
        if (!session && !panel.open) return;
        const old = session;
        session = stick = null;
        clearTimeout(timer);
        hideInvite();
        pair.textContent = "PAIR PHONE";
        stop.textContent = "";
        stop.hidden = true;
        connect.hidden = false;
        status.textContent = message;
        if (message) {
            setPaused(true);
            connect.textContent = "RETRY";
            if (!panel.open) panel.showModal();
        } else if (panel.open) panel.close();
        old?.request.abort();
        old?.room?.close();
    }

    function deadline(ms) {
        clearTimeout(timer);
        timer = setTimeout(() => end("Phone timed out. Check your connection."), ms);
    }

    function action() {
        if (state === "menu") return "START MATCH";
        if (state === "over") return "REMATCH";
        return paused ? "RESUME" : null;
    }

    function sync() {
        stick = null;
        if (!session?.id) return;
        stop.hidden = state === "menu";
        if (!session.ready) return;
        const { room, id, name } = session;
        pair.textContent = stop.textContent = "P2 · Paired · " + name + " · End phone";
        const title = "Neon Air Hockey · P2";
        const label = action();
        try {
            room.view(id, label ? {
                kind: "choices", title, text: label === "REMATCH" ? score.p + " – " + score.cpu : "Red mallet",
                choices: [{ id: label, label, color: "#ff2d55" }, { id: "exit", label: "Main menu" }]
            } : {
                kind: "gamepad", layout: "compact", title, modes: ["gamepad"], move: "stick",
                playerColor: "#ff2d55", playerLabel: "P2 RED MALLET",
                captions: { "stick.left": "P2 MALLET" },
                buttons: [{ id: "face.south", label: "PAUSE" }]
            });
        } catch {
            end("Could not send phone controls.");
        }
    }

    function attach(attempt, room, movement) {
        attempt.room = room;
        function away() {
            if (session !== attempt) return;
            stick = null;
            hideInvite();
            if (attempt.ready) {
                attempt.ready = false;
                setPaused(true);
                deadline(300000);
            }
            if (attempt.id) pair.textContent = stop.textContent = "P2 · Reconnecting · " + attempt.name + " · End phone";
            status.textContent = "Reconnecting…";
            attempt.waiting = false;
        }
        function roster() {
            if (session !== attempt) return;
            const p = attempt.id ? room.players.get(attempt.id) : room.players.values().next().value;
            if (!p) {
                if (attempt.id) return end("P2 seat expired.");
                if (attempt.waiting) return;
                attempt.waiting = true;
                status.textContent = room.qrSVG ? "Scan and tap Join in your browser on controller.plus." : "Open controller.plus.";
                code.textContent = room.joinCode ? "ENTER CODE · " + room.joinCode : "";
                if (room.qrSVG) {
                    qr.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(room.qrSVG);
                    qr.hidden = false;
                } else if (!room.joinCode) end("No invitation available.");
                return;
            }
            if (p.source !== "phone") return;
            attempt.id = p.id;
            if (attempt.ready && p.connected && p.link === attempt.link && p.name === attempt.name) return;
            attempt.name = p.name;
            if (!p.connected) return away();
            clearTimeout(timer);
            attempt.link = p.link;
            attempt.ready = true;
            attempt.down = false;
            hideInvite();
            panel.close();
            sync();
        }
        const owns = id => session === attempt && attempt.ready && attempt.id === id;
        // RelayRoom refreshes held packets and emits neutral on stale input.
        room.on("input", ({ playerId, source, input, recovered }) => {
            if (!owns(playerId) || source !== "phone") return;
            const down = input.buttons[0] >= 0.5;
            const press = down && !attempt.down && !recovered;
            attempt.down = down;
            if (action()) return;
            const [x, y] = movement(input);
            stick = x || y ? [x, y] : null;
            if (press) setPaused(true);
        });
        room.on("event", ({ playerId, event, payload }) => {
            if (!owns(playerId)) return;
            if (event === "controller-leave") return end();
            if (event !== "choice" || !action()) return;
            if (payload?.target === "exit") return goToMainMenu();
            if (payload?.target !== action()) return;
            if (state === "menu") beginMatch("pvp");
            else if (state === "over") startGame();
            else setPaused(false);
        });
        for (const event of ["leave", "disconnect"]) {
            room.on(event, ({ playerId }) => { if (owns(playerId)) away(); });
        }
        room.session.on("disconnected", away);
        // State includes initial joins, phone resumes and host-only reconnects.
        room.session.on("state", roster);
        room.on("error", ({ code }) => {
            if (session === attempt && (code || attempt.ready)) end("Phone connection failed.");
        });
        deadline(120000);
        roster();
    }

    pair.hidden = !panel.showModal;
    pair.onclick = () => {
        if (state !== "menu") return;
        if (session) return end();
        connect.textContent = "CONNECT P2";
        panel.showModal();
    };
    connect.onclick = async () => {
        if (session || !panel.open) return;
        const attempt = { request: new AbortController() };
        session = attempt;
        status.textContent = "Connecting…";
        connect.hidden = true;
        deadline(20000);
        try {
            const { createRoom, movement } = await load();
            if (session !== attempt) return;
            const room = await createRoom({
                game: { id: "neon-air-hockey", name: "Neon Air Hockey" },
                maxPlayers: 1, localControllers: false, relay: "https://controller.plus",
                fetchImpl: (url, options) => fetch(url, { ...options, signal: attempt.request.signal })
            });
            if (session !== attempt) return room.close();
            attach(attempt, room, movement);
        } catch {
            if (session === attempt) end("Unable to pair. Check internet or try localhost or HTTPS.");
        }
    };
    qr.onerror = () => {
        if (qr.hidden) return;
        qr.hidden = true;
        if (code.textContent) status.textContent = "Use ENTER CODE on controller.plus.";
        else end("Could not display QR.");
    };
    stop.onclick = panel.oncancel = el("cancel").onclick = () => end();
    window.addEventListener("pagehide", () => end());
    return { sync, end, get stick() { return stick; } };
}
