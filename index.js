
const express = require("express");
const crypto = require("crypto");

const app = express();
app.use(express.json({ limit: "100kb" }));

const PORT = process.env.PORT || 3000;

const users = new Map();
const rooms = new Map();
const tokens = new Map();

function id() {
    return crypto.randomBytes(16).toString("hex");
}

function cleanName(name) {
    return String(name || "").trim().replace(/\s+/g, " ");
}

function getUser(req) {
    const token = req.headers.authorization;
    const userId = tokens.get(token);
    return userId ? users.get(userId) : null;
}

function publicRoom(room) {
    return {
        id: room.id,
        name: room.name,
        creator: room.creatorName,
        players: room.players.length,
        maxPlayers: 2,
        status: room.status
    };
}

function roomFor(user) {
    return user && user.room ? rooms.get(user.room) : null;
}

app.get("/", (req, res) => {
    res.json({
        juego: "Tapitas Football 3D",
        servidor: "FTIFA",
        estado: "ONLINE",
        jugadores: users.size,
        salas: rooms.size
    });
});

// REGISTRO Y NOMBRES ÚNICOS
app.post("/register", (req, res) => {
    const name = cleanName(req.body.name);

    if (name.length < 3 || name.length > 18) {
        return res.json({
            success: false,
            message: "El nombre debe tener entre 3 y 18 caracteres."
        });
    }

    const normalized = name.toLowerCase();

    for (const user of users.values()) {
        if (user.name.toLowerCase() === normalized) {
            return res.json({
                success: false,
                message: "Nombre Ocupado, Elige Otro"
            });
        }
    }

    const userId = id();
    const token = id();

    const user = {
        id: userId,
        name,
        room: null,
        team: null,
        ready: false,
        lastSeen: Date.now()
    };

    users.set(userId, user);
    tokens.set(token, userId);

    res.json({
        success: true,
        token,
        username: name
    });
});

// CAMBIAR NOMBRE
app.post("/change-name", (req, res) => {
    const user = getUser(req);

    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Sesión no válida"
        });
    }

    const name = cleanName(req.body.name);

    if (name.length < 3 || name.length > 18) {
        return res.json({
            success: false,
            message: "El nombre debe tener entre 3 y 18 caracteres."
        });
    }

    const normalized = name.toLowerCase();

    for (const other of users.values()) {
        if (other.id !== user.id &&
            other.name.toLowerCase() === normalized) {
            return res.json({
                success: false,
                message: "Nombre Ocupado, Elige Otro"
            });
        }
    }

    user.name = name;

    const room = roomFor(user);
    if (room && room.creator === user.id) {
        room.creatorName = name;
    }

    res.json({
        success: true,
        username: name
    });
});

// LISTAR SALAS PÚBLICAS
app.get("/public-rooms", (req, res) => {
    const list = [];

    for (const room of rooms.values()) {
        if (!room.private && room.players.length < 2) {
            list.push(publicRoom(room));
        }
    }

    res.json({
        success: true,
        rooms: list
    });
});

// CREAR SALA
app.post("/create-room", (req, res) => {
    const user = getUser(req);

    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Primero elegí un nombre de usuario."
        });
    }

    if (roomFor(user)) {
        return res.json({
            success: false,
            message: "Ya estás en una sala."
        });
    }

    const privateRoom = req.body.private === true;
    const name = cleanName(req.body.name);
    const password = String(req.body.password || "");

    if (privateRoom && (!name || !password)) {
        return res.json({
            success: false,
            message: "La sala privada necesita nombre y contraseña."
        });
    }

    const roomId = id().substring(0, 8).toUpperCase();

    const room = {
        id: roomId,
        name: privateRoom ? name : "Partida pública",
        private: privateRoom,
        password: privateRoom ? password : null,
        creator: user.id,
        creatorName: user.name,
        players: [user.id],
        teams: {},
        ready: {},
        gameState: null,
        status: "waiting",
        messages: [],
        createdAt: Date.now()
    };

    rooms.set(roomId, room);
    user.room = roomId;

    res.json({
        success: true,
        room: publicRoom(room),
        roomId
    });
});

// UNIRSE A SALA PRIVADA O POR ID
app.post("/join-room", (req, res) => {
    const user = getUser(req);

    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Primero elegí un nombre de usuario."
        });
    }

    if (roomFor(user)) {
        return res.json({
            success: false,
            message: "Ya estás en una sala."
        });
    }

    const roomId = String(req.body.roomId || "")
        .trim().toUpperCase();

    const room = rooms.get(roomId);

    if (!room) {
        return res.json({
            success: false,
            message: "La sala no existe."
        });
    }

    if (room.private &&
        room.password !== String(req.body.password || "")) {
        return res.json({
            success: false,
            message: "Contraseña incorrecta."
        });
    }

    if (room.players.length >= 2) {
        return res.json({
            success: false,
            message: "La sala está llena."
        });
    }

    room.players.push(user.id);
    user.room = roomId;

    res.json({
        success: true,
        room: publicRoom(room),
        roomId
    });
});

// EMPAREJAMIENTO PÚBLICO AUTOMÁTICO
app.post("/quick-match", (req, res) => {
    const user = getUser(req);

    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Primero elegí un nombre de usuario."
        });
    }

    if (roomFor(user)) {
        return res.json({
            success: false,
            message: "Ya estás en una sala."
        });
    }

    let room = null;

    for (const candidate of rooms.values()) {
        if (!candidate.private &&
            candidate.players.length === 1 &&
            candidate.players[0] !== user.id) {
            room = candidate;
            break;
        }
    }

    if (!room) {
        const roomId = id().substring(0, 8).toUpperCase();

        room = {
            id: roomId,
            name: "Partida pública",
            private: false,
            password: null,
            creator: user.id,
            creatorName: user.name,
            players: [user.id],
            teams: {},
            ready: {},
            gameState: null,
            status: "waiting",
            messages: [],
            createdAt: Date.now()
        };

        rooms.set(roomId, room);
        user.room = roomId;

        return res.json({
            success: true,
            waiting: true,
            room: publicRoom(room),
            roomId
        });
    }

    room.players.push(user.id);
    user.room = room.id;

    res.json({
        success: true,
        waiting: false,
        room: publicRoom(room),
        roomId: room.id
    });
});

// ELEGIR EQUIPO
app.post("/select-team", (req, res) => {
    const user = getUser(req);
    const room = roomFor(user);

    if (!room) {
        return res.json({
            success: false,
            message: "No estás en una sala."
        });
    }

    const team = cleanName(req.body.team);

    if (!team || team.length > 40) {
        return res.json({
            success: false,
            message: "Equipo no válido."
        });
    }

    room.teams[user.id] = team;
    room.ready[user.id] = false;

    res.json({
        success: true,
        team
    });
});

// CONFIRMAR QUE ESTÁ LISTO
app.post("/ready", (req, res) => {
    const user = getUser(req);
    const room = roomFor(user);

    if (!room) {
        return res.json({
            success: false,
            message: "No estás en una sala."
        });
    }

    if (!room.teams[user.id]) {
        return res.json({
            success: false,
            message: "Primero elegí tu equipo."
        });
    }

    room.ready[user.id] = true;

    if (room.players.length === 2 &&
        room.players.every(p => room.ready[p])) {
        room.status = "playing";
    }

    res.json({
        success: true,
        status: room.status
    });
});

// SINCRONIZAR PARTIDO
app.post("/game-update", (req, res) => {
    const user = getUser(req);
    const room = roomFor(user);

    if (!room || room.status !== "playing") {
        return res.json({
            success: false,
            message: "El partido no está iniciado."
        });
    }

    room.gameState = {
        sender: user.id,
        data: req.body,
        updatedAt: Date.now()
    };

    res.json({ success: true });
});

// CONSULTAR ESTADO DE SALA
app.get("/room-state", (req, res) => {
    const user = getUser(req);
    const room = roomFor(user);

    if (!room) {
        return res.json({
            success: false,
            message: "No estás en una sala."
        });
    }

    const players = room.players.map(playerId => {
        const player = users.get(playerId);

        return {
            id: playerId,
            name: player ? player.name : "Desconocido",
            team: room.teams[playerId] || null,
            ready: !!room.ready[playerId]
        };
    });

    res.json({
        success: true,
        room: publicRoom(room),
        players,
        status: room.status,
        gameState: room.gameState &&
            room.gameState.sender !== user.id
            ? room.gameState
            : null
    });
});

// SALIR DE SALA
app.post("/leave-room", (req, res) => {
    const user = getUser(req);
    const room = roomFor(user);

    if (!user || !room) {
        return res.json({ success: true });
    }

    room.players = room.players.filter(p => p !== user.id);

    delete room.teams[user.id];
    delete room.ready[user.id];

    user.room = null;

    if (room.players.length === 0) {
        rooms.delete(room.id);
    } else {
        room.status = "waiting";
        room.gameState = null;
    }

    res.json({ success: true });
});

// DESCONEXIÓN / LATIDO
app.post("/heartbeat", (req, res) => {
    const user = getUser(req);

    if (!user) {
        return res.status(401).json({
            success: false
        });
    }

    user.lastSeen = Date.now();

    res.json({ success: true });
});

// LIMPIEZA DE JUGADORES DESCONECTADOS
setInterval(() => {
    const now = Date.now();

    for (const user of users.values()) {
        if (now - user.lastSeen > 60000) {
            const room = roomFor(user);

            if (room) {
                room.players = room.players.filter(
                    p => p !== user.id
                );

                delete room.teams[user.id];
                delete room.ready[user.id];

                if (room.players.length === 0) {
                    rooms.delete(room.id);
                } else {
                    room.status = "waiting";
                    room.gameState = null;
                }
            }

            users.delete(user.id);

            for (const [token, userId] of tokens.entries()) {
                if (userId === user.id) tokens.delete(token);
            }
        }
    }
}, 15000);

app.listen(PORT, "0.0.0.0", () => {
    console.log("================================");
    console.log("TAPITAS FOOTBALL 3D");
    console.log("SERVIDOR FTIFA MUNDIAL");
    console.log("Puerto: " + PORT);
    console.log("================================");
});
