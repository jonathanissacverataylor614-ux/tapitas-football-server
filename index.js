const express = require("express");
const crypto = require("crypto");

const app = express();

app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 3000;

const users = new Map();
const tokens = new Map();
const rooms = new Map();

function makeId() {
    return crypto.randomBytes(6).toString("hex");
}

function makeToken() {
    return crypto.randomBytes(32).toString("hex");
}

function sendError(res, status, message) {
    return res.status(status).json({
        success: false,
        message
    });
}

function getUser(req) {
    const token = req.headers.authorization;
    if (!token) return null;
    return tokens.get(token) || null;
}

function requireUser(req, res, next) {
    const user = getUser(req);

    if (!user) {
        return sendError(res, 401, "Debes registrarte primero");
    }

    user.lastSeen = Date.now();
    req.user = user;
    next();
}

function publicRoom(room) {
    return {
        id: room.id,
        name: room.name,
        creator: room.creator,
        players: room.players.length,
        maxPlayers: 2,
        private: room.private,
        status: room.status
    };
}

function deleteUser(user) {
    if (!user) return;

    tokens.delete(user.token);
    users.delete(user.name.toLowerCase());

    for (const room of rooms.values()) {
        room.players = room.players.filter(
            p => p.token !== user.token
        );

        if (room.players.length === 0) {
            rooms.delete(room.id);
        } else {
            room.status = "waiting";
        }
    }
}

// Estado del servidor.
app.get("/", (req, res) => {
    res.json({
        success: true,
        game: "Tapitas Football 3D",
        server: "FTIFA",
        status: "ONLINE",
        players: users.size,
        rooms: rooms.size
    });
});

// Registro.
app.post("/register", (req, res) => {
    const name = String(req.body.name || "").trim();

    if (name.length < 3 || name.length > 20) {
        return sendError(
            res, 400,
            "El nombre debe tener entre 3 y 20 caracteres"
        );
    }

    const key = name.toLowerCase();

    if (users.has(key)) {
        return sendError(
            res, 409,
            "Nombre Ocupado, Elige Otro"
        );
    }

    const token = makeToken();

    const user = {
        name,
        token,
        team: null,
        roomId: null,
        ready: false,
        lastSeen: Date.now()
    };

    users.set(key, user);
    tokens.set(token, user);

    res.json({
        success: true,
        username: name,
        token
    });
});

// Cambiar nombre.
app.post("/change-name", requireUser, (req, res) => {
    const name = String(req.body.name || "").trim();

    if (name.length < 3 || name.length > 20) {
        return sendError(res, 400, "Nombre inválido");
    }

    const oldKey = req.user.name.toLowerCase();
    const newKey = name.toLowerCase();

    if (oldKey !== newKey && users.has(newKey)) {
        return sendError(
            res, 409,
            "Nombre Ocupado, Elige Otro"
        );
    }

    users.delete(oldKey);
    req.user.name = name;
    users.set(newKey, req.user);

    res.json({
        success: true,
        username: name
    });
});

// Listar salas públicas.
app.get("/public-rooms", (req, res) => {
    const list = [];

    for (const room of rooms.values()) {
        if (!room.private &&
            room.status === "waiting" &&
            room.players.length < 2) {
            list.push(publicRoom(room));
        }
    }

    res.json({
        success: true,
        rooms: list
    });
});

// Crear sala.
app.post("/create-room", requireUser, (req, res) => {
    if (req.user.roomId) {
        return sendError(res, 400, "Ya estás en una sala");
    }

    const isPrivate = req.body.private === true;
    const name = String(req.body.name || "").trim();
    const password = String(req.body.password || "");

    if (isPrivate && (!name || !password)) {
        return sendError(
            res, 400,
            "La sala privada necesita nombre y contraseña"
        );
    }

    const room = {
        id: makeId(),
        name: name || req.user.name,
        creator: req.user.name,
        password: isPrivate ? password : null,
        private: isPrivate,
        players: [],
        status: "waiting",
        gameState: null,
        createdAt: Date.now()
    };

    rooms.set(room.id, room);

    room.players.push({
        token: req.user.token,
        name: req.user.name,
        team: null,
        ready: false
    });

    req.user.roomId = room.id;

    res.json({
        success: true,
        room: publicRoom(room)
    });
});

// Buscar sala privada por nombre.
app.post("/find-private-room", requireUser, (req, res) => {
    const name = String(req.body.name || "").trim();

    const room = [...rooms.values()].find(r =>
        r.private &&
        r.name.toLowerCase() === name.toLowerCase() &&
        r.players.length < 2
    );

    if (!room) {
        return sendError(res, 404, "No se encontró la sala");
    }

    res.json({
        success: true,
        room: publicRoom(room)
    });
});

// Entrar a una sala.
app.post("/join-room", requireUser, (req, res) => {
    if (req.user.roomId) {
        return sendError(res, 400, "Ya estás en una sala");
    }

    const roomId = String(req.body.roomId || "");
    const password = String(req.body.password || "");

    const room = rooms.get(roomId);

    if (!room) {
        return sendError(res, 404, "Sala inexistente");
    }

    if (room.players.length >= 2) {
        return sendError(res, 400, "Sala completa");
    }

    if (room.private && room.password !== password) {
        return sendError(res, 403, "Contraseña incorrecta");
    }

    room.players.push({
        token: req.user.token,
        name: req.user.name,
        team: null,
        ready: false
    });

    room.status = "waiting";
    req.user.roomId = room.id;

    res.json({
        success: true,
        room: publicRoom(room)
    });
});

// Partida rápida: entrar a una sala pública o crear una.
app.post("/quick-match", requireUser, (req, res) => {
    if (req.user.roomId) {
        return sendError(res, 400, "Ya estás en una sala");
    }

    let room = [...rooms.values()].find(r =>
        !r.private &&
        r.status === "waiting" &&
        r.players.length === 1
    );

    if (room) {
        room.players.push({
            token: req.user.token,
            name: req.user.name,
            team: null,
            ready: false
        });

        req.user.roomId = room.id;

    } else {
        room = {
            id: makeId(),
            name: "Partida pública",
            creator: req.user.name,
            password: null,
            private: false,
            players: [{
                token: req.user.token,
                name: req.user.name,
                team: null,
                ready: false
            }],
            status: "waiting",
            gameState: null,
            createdAt: Date.now()
        };

        rooms.set(room.id, room);
        req.user.roomId = room.id;
    }

    res.json({
        success: true,
        room: publicRoom(room)
    });
});

// Seleccionar equipo.
app.post("/select-team", requireUser, (req, res) => {
    const room = rooms.get(req.user.roomId);

    if (!room) {
        return sendError(res, 404, "No estás en una sala");
    }

    const team = String(req.body.team || "").trim();

    if (!team) {
        return sendError(res, 400, "Equipo inválido");
    }

    const player = room.players.find(
        p => p.token === req.user.token
    );

    player.team = team;
    req.user.team = team;

    res.json({
        success: true,
        team
    });
});

// Marcar listo.
app.post("/ready", requireUser, (req, res) => {
    const room = rooms.get(req.user.roomId);

    if (!room) {
        return sendError(res, 404, "No estás en una sala");
    }

    const player = room.players.find(
        p => p.token === req.user.token
    );

    if (!player || !player.team) {
        return sendError(
            res, 400,
            "Primero debes elegir un equipo"
        );
    }

    player.ready = true;

    if (room.players.length === 2 &&
        room.players.every(p => p.ready)) {
        room.status = "playing";
    }

    res.json({
        success: true,
        status: room.status
    });
});

// Consultar estado de sala.
app.get("/room-state", requireUser, (req, res) => {
    const room = rooms.get(req.user.roomId);

    if (!room) {
        return sendError(res, 404, "Sala inexistente");
    }

    res.json({
        success: true,
        room: publicRoom(room),
        players: room.players.map(p => ({
            name: p.name,
            team: p.team,
            ready: p.ready
        })),
        gameState: room.gameState
    });
});

// Actualizar estado de partida.
app.post("/game-update", requireUser, (req, res) => {
    const room = rooms.get(req.user.roomId);

    if (!room || room.status !== "playing") {
        return sendError(
            res, 400,
            "La partida no está iniciada"
        );
    }

    room.gameState = {
        data: req.body,
        updatedBy: req.user.name,
        updatedAt: Date.now()
    };

    res.json({ success: true });
});

// Salir de la sala.
app.post("/leave-room", requireUser, (req, res) => {
    const room = rooms.get(req.user.roomId);

    if (room) {
        room.players = room.players.filter(
            p => p.token !== req.user.token
        );

        if (room.players.length === 0) {
            rooms.delete(room.id);
        } else {
            room.status = "waiting";
            room.players.forEach(p => p.ready = false);
        }
    }

    req.user.roomId = null;
    req.user.team = null;

    res.json({ success: true });
});

// Mantener conexión.
app.post("/heartbeat", requireUser, (req, res) => {
    res.json({
        success: true,
        username: req.user.name
    });
});

// Errores JSON.
app.use((req, res) => {
    sendError(res, 404, "Ruta no encontrada");
});

app.use((err, req, res, next) => {
    sendError(res, 500, "Error interno del servidor");
});

// Limpiar usuarios desconectados.
setInterval(() => {
    const now = Date.now();

    for (const user of [...users.values()]) {
        if (now - user.lastSeen > 60000) {
            deleteUser(user);
        }
    }
}, 15000);

app.listen(PORT, "0.0.0.0", () => {
    console.log("FTIFA ONLINE en puerto " + PORT);
});
