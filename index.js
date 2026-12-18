
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.use(express.json());

app.get("/", (req, res) => {
    res.json({
        juego: "Tapitas Football 3D",
        servidor: "FTIFA",
        estado: "ONLINE",
        salas: rooms.size
    });
});

function generateCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code;

    do {
        code = "";
        for (let i = 0; i < 6; i++) {
            code += chars[Math.floor(Math.random() * chars.length)];
        }
    } while (rooms.has(code));

    return code;
}

io.on("connection", (socket) => {
    console.log("Jugador conectado:", socket.id);

    socket.on("createRoom", (callback) => {
        const code = generateCode();

        rooms.set(code, {
            players: [socket.id]
        });

        socket.join(code);
        socket.data.room = code;

        if (typeof callback === "function") {
            callback({
                success: true,
                code,
                message: "Sala creada correctamente"
            });
        }

        console.log("Sala creada:", code);
    });

    socket.on("joinRoom", (code, callback) => {
        code = String(code || "").trim().toUpperCase();

        const room = rooms.get(code);

        if (!room) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: "La sala no existe"
                });
            }
            return;
        }

        if (room.players.length >= 2) {
            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: "La sala está llena"
                });
            }
            return;
        }

        room.players.push(socket.id);
        socket.join(code);
        socket.data.room = code;

        if (typeof callback === "function") {
            callback({
                success: true,
                code,
                message: "Te uniste a la sala"
            });
        }

        io.to(code).emit("playerJoined", {
            players: room.players.length
        });

        console.log("Jugador unido:", code);
    });

    socket.on("gameUpdate", (data) => {
        const code = socket.data.room;

        if (!code || !rooms.has(code)) return;

        socket.to(code).emit("gameUpdate", data);
    });

    socket.on("disconnect", () => {
        const code = socket.data.room;

        if (code && rooms.has(code)) {
            const room = rooms.get(code);

            room.players = room.players.filter(
                id => id !== socket.id
            );

            socket.to(code).emit("playerLeft");

            if (room.players.length === 0) {
                rooms.delete(code);
            }
        }

        console.log("Jugador desconectado:", socket.id);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("================================");
    console.log("TAPITAS FOOTBALL 3D");
    console.log("SERVIDOR FTIFA ONLINE");
    console.log("Puerto: " + PORT);
    console.log("================================");
});
