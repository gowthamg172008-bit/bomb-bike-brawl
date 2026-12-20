const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const ARENA = { width: 900, height: 560, margin: 42 };
const MAX_HEALTH = 3;
const GAME_TYPES = new Set(["bike", "fight"]);
const POWER_COOLDOWNS = {
  dash: 6500,
  shockwave: 7000,
  shield: 8000
};
const PICKUP_TYPES = ["health", "speed", "bomb"];
const rooms = new Map();
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, `http://${request.headers.host}`).pathname;
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.resolve(ROOT, `.${requestedPath}`);

  if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end("Not found");
      return;
    }

    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    response.end(content);
  });
});

const wss = new WebSocketServer({ server });

function send(socket, type, data = {}) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, ...data }));
}

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function findAvailableSlot(room) {
  return [0, 1].find((id) => !room.players[id] || !room.players[id].socket) ?? -1;
}

function makePlayer(id, name) {
  return {
    id,
    name,
    x: id === 0 ? 255 : 645,
    y: ARENA.height / 2,
    faceX: id === 0 ? 1 : -1,
    faceY: 0,
    health: MAX_HEALTH,
    input: { x: 0, y: 0 },
    knockX: 0,
    knockY: 0,
    nextBombAt: 0,
    nextPunchAt: 0,
    nextKickAt: 0,
    attackUntil: 0,
    kickUntil: 0,
    powerReadyAt: { dash: 0, shockwave: 0, shield: 0 },
    dashUntil: 0,
    dashX: 0,
    dashY: 0,
    dashHit: false,
    shieldHits: 0,
    shieldUntil: 0,
    speedUntil: 0,
    bonusBombs: 0,
    pickupMessage: "",
    pickupMessageUntil: 0,
    socket: null
  };
}

function resetPlayer(player) {
  player.x = player.id === 0 ? 255 : 645;
  player.y = ARENA.height / 2;
  player.faceX = player.id === 0 ? 1 : -1;
  player.faceY = 0;
  player.health = MAX_HEALTH;
  player.input = { x: 0, y: 0 };
  player.knockX = 0;
  player.knockY = 0;
  player.nextBombAt = 0;
  player.nextPunchAt = 0;
  player.nextKickAt = 0;
  player.attackUntil = 0;
  player.kickUntil = 0;
  player.powerReadyAt = { dash: 0, shockwave: 0, shield: 0 };
  player.dashUntil = 0;
  player.dashX = 0;
  player.dashY = 0;
  player.dashHit = false;
  player.shieldHits = 0;
  player.shieldUntil = 0;
  player.speedUntil = 0;
  player.bonusBombs = 0;
  player.pickupMessage = "";
  player.pickupMessageUntil = 0;
}

function publicState(room, now) {
  return {
    code: room.code,
    gameType: room.gameType,
    status: room.status,
    startedAt: room.startedAt,
    winner: room.winner,
    maxHealth: MAX_HEALTH,
    players: room.players.map((player) => player && ({
      id: player.id,
      name: player.name,
      x: player.x,
      y: player.y,
      faceX: player.faceX,
      faceY: player.faceY,
      health: player.health,
      attacking: player.attackUntil > now,
      kicking: player.kickUntil > now,
      powerReadyAt: player.powerReadyAt,
      dashUntil: player.dashUntil,
      dashX: player.dashX,
      dashY: player.dashY,
      shieldHits: player.shieldHits,
      shieldUntil: player.shieldUntil,
      speedUntil: player.speedUntil,
      bonusBombs: player.bonusBombs,
      pickupMessage: now < player.pickupMessageUntil ? player.pickupMessage : "",
      connected: Boolean(player.socket && player.socket.readyState === WebSocket.OPEN)
    })),
    bombs: room.bombs,
    pickups: room.pickups,
    explosions: room.explosions,
    effects: room.effects
  };
}

function broadcast(room, type = "state", now = Date.now()) {
  const packet = JSON.stringify({ type, state: publicState(room, now) });
  for (const player of room.players) {
    if (player && player.socket && player.socket.readyState === WebSocket.OPEN) player.socket.send(packet);
  }
}

function finishRoom(room, winner, now) {
  if (room.status !== "fighting") return;
  room.status = "finished";
  room.winner = winner;
  broadcast(room, "finish", now);
}

function damagePlayer(room, target, sourceX, sourceY, now) {
  if (target.health <= 0) return;
  if (target.shieldHits > 0 && target.shieldUntil > now) {
    target.shieldHits = 0;
    room.effects.push({ kind: "block", owner: target.id, x: target.x, y: target.y, startedAt: now, endsAt: now + 500 });
    return;
  }
  target.health = Math.max(0, target.health - 1);
  let dx = target.x - sourceX;
  let dy = target.y - sourceY;
  const length = Math.hypot(dx, dy) || 1;
  target.knockX += dx / length * 260;
  target.knockY += dy / length * 260;
  if (target.health === 0) finishRoom(room, 1 - target.id, now);
}

function performPunch(room, attacker, now) {
  if (now < attacker.nextPunchAt || room.status !== "fighting") return;
  attacker.nextPunchAt = now + 600;
  attacker.attackUntil = now + 220;
  const target = room.players[1 - attacker.id];
  if (!target || target.health <= 0) return;
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const distance = Math.hypot(dx, dy);
  const facingDot = dx * attacker.faceX + dy * attacker.faceY;
  if (distance <= 82 && facingDot > -8) damagePlayer(room, target, attacker.x, attacker.y, now);
}

function performKick(room, attacker, now) {
  if (now < attacker.nextKickAt || room.status !== "fighting") return;
  attacker.nextKickAt = now + 900;
  attacker.kickUntil = now + 360;
  const target = room.players[1 - attacker.id];
  if (!target || target.health <= 0) return;
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const facingDot = dx * attacker.faceX + dy * attacker.faceY;
  if (Math.hypot(dx, dy) <= 112 && facingDot > -8) damagePlayer(room, target, attacker.x, attacker.y, now);
}

function throwBomb(room, player, now) {
  if ((now < player.nextBombAt && player.bonusBombs <= 0) || room.status !== "fighting") return;
  if (player.bonusBombs > 0) player.bonusBombs -= 1;
  else player.nextBombAt = now + 2100;
  room.bombs.push({
    owner: player.id,
    x: player.x + player.faceX * 28,
    y: player.y + player.faceY * 28,
    vx: player.faceX * 350,
    vy: player.faceY * 350,
    explodesAt: now + 1050
  });
}

function usePower(room, player, power, now) {
  if (!Object.hasOwn(POWER_COOLDOWNS, power) || now < player.powerReadyAt[power] || room.status !== "fighting") return;
  player.powerReadyAt[power] = now + POWER_COOLDOWNS[power];

  if (power === "dash") {
    player.dashUntil = now + 720;
    player.dashX = player.faceX;
    player.dashY = player.faceY;
    player.dashHit = false;
    room.effects.push({ kind: "dash", owner: player.id, x: player.x, y: player.y, startedAt: now, endsAt: now + 450 });
  } else if (power === "shockwave") {
    room.effects.push({ kind: "shockwave", owner: player.id, x: player.x, y: player.y, startedAt: now, endsAt: now + 520 });
    const target = room.players[1 - player.id];
    if (target && target.health > 0 && Math.hypot(target.x - player.x, target.y - player.y) <= 170) {
      damagePlayer(room, target, player.x, player.y, now);
    }
  } else {
    player.shieldHits = 1;
    player.shieldUntil = now + 3600;
    room.effects.push({ kind: "shield", owner: player.id, x: player.x, y: player.y, startedAt: now, endsAt: now + 900 });
  }
}

function collectPickup(room, player, pickup, now) {
  if (pickup.type === "health") {
    player.health = Math.min(MAX_HEALTH, player.health + 1);
  } else if (pickup.type === "speed") {
    player.speedUntil = now + 4000;
  } else {
    player.bonusBombs += 1;
  }
  player.pickupMessage = `${pickup.type.toUpperCase()} PICKED UP!`;
  player.pickupMessageUntil = now + 1800;
  const colors = { health: "#ff6d79", speed: "#ffd15c", bomb: "#a991ff" };
  room.effects.push({ kind: "pickup", owner: player.id, x: player.x, y: player.y, color: colors[pickup.type], startedAt: now, endsAt: now + 650 });
}

function makePickup(now, gameType) {
  const types = gameType === "fight" ? ["health", "speed"] : PICKUP_TYPES;
  return {
    id: `${now}-${Math.floor(Math.random() * 10000)}`,
    type: types[Math.floor(Math.random() * types.length)],
    x: 165 + Math.random() * (ARENA.width - 330),
    y: 120 + Math.random() * (ARENA.height - 240),
    bornAt: now
  };
}

function removePlayer(socket) {
  const room = socket.room;
  if (!room) return;
  const player = room.players[socket.playerId];
  if (player && player.socket === socket) {
    player.socket = null;
    room.status = "waiting";
    room.startedAt = null;
    room.winner = null;
    room.bombs = [];
    room.pickups = [];
    room.explosions = [];
    room.effects = [];
    broadcast(room, "opponent-left");
    if (room.players.every((roomPlayer) => !roomPlayer || !roomPlayer.socket)) rooms.delete(room.code);
  }
  socket.room = null;
}

wss.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      send(socket, "error", { message: "Invalid message." });
      return;
    }

    if (message.type === "create" || message.type === "join") {
      if (socket.room) {
        send(socket, "error", { message: "You are already in a room." });
        return;
      }

      const code = message.type === "create" ? makeRoomCode() : String(message.code || "").trim().toUpperCase();
      const gameType = GAME_TYPES.has(message.gameType) ? message.gameType : "bike";
      let room = rooms.get(code);
      if (message.type === "join" && (!room || room.status !== "waiting" || findAvailableSlot(room) === -1)) {
        send(socket, "error", { message: "Room not found or already full." });
        return;
      }
      if (message.type === "join" && room.gameType !== gameType) {
        const roomName = room.gameType === "fight" ? "Men's Fight" : "Bike Brawl";
        send(socket, "error", { message: `This room is for ${roomName}. Select that game and try again.` });
        return;
      }
      if (message.type === "create") {
        room = {
          code,
          gameType,
          status: "waiting",
          startedAt: null,
          winner: null,
          players: [],
          bombs: [],
          pickups: [],
          explosions: [],
          effects: [],
          nextPickupAt: 0
        };
        rooms.set(code, room);
      }

      const id = findAvailableSlot(room);
      const name = String(message.name || `Rider ${id + 1}`).trim().slice(0, 16) || `Rider ${id + 1}`;
      const player = room.players[id] || makePlayer(id, name);
      player.name = name;
      player.socket = socket;
      room.players[id] = player;
      socket.room = room;
      socket.playerId = id;
      send(socket, "joined", { playerId: id, state: publicState(room, Date.now()) });

      if (room.players[0]?.socket && room.players[1]?.socket) {
        room.players.forEach(resetPlayer);
        room.winner = null;
        room.bombs = [];
        room.pickups = [];
        room.explosions = [];
        room.effects = [];
        room.status = "countdown";
        room.startedAt = Date.now() + 3000;
        broadcast(room, "countdown");
      }
      return;
    }

    const room = socket.room;
    if (!room || room.players[socket.playerId]?.socket !== socket || room.status !== "fighting") return;
    const player = room.players[socket.playerId];
    if (message.type === "move") {
      const x = Number(message.x);
      const y = Number(message.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const magnitude = Math.hypot(x, y);
        player.input.x = magnitude > 1 ? x / magnitude : Math.max(-1, Math.min(1, x));
        player.input.y = magnitude > 1 ? y / magnitude : Math.max(-1, Math.min(1, y));
        if (Math.hypot(player.input.x, player.input.y) > 0.1) {
          player.faceX = player.input.x;
          player.faceY = player.input.y;
        }
      }
    } else if (message.type === "action") {
      const now = Date.now();
      if (message.action === "punch") performPunch(room, player, now);
      if (message.action === "kick" && room.gameType === "fight") performKick(room, player, now);
      if (message.action === "bomb" && room.gameType === "bike") throwBomb(room, player, now);
      if (Object.hasOwn(POWER_COOLDOWNS, message.action)) usePower(room, player, message.action, now);
    }
  });

  socket.on("close", () => removePlayer(socket));
  socket.on("error", () => removePlayer(socket));
});

function updateRoom(room, now) {
  if (room.status === "countdown" && now >= room.startedAt) {
    room.status = "fighting";
    room.nextPickupAt = now + 3500;
    broadcast(room, "start", now);
    return;
  }
  if (room.status !== "fighting") return;

  const seconds = 0.05;
  for (const player of room.players) {
    const inputLength = Math.hypot(player.input.x, player.input.y) || 1;
    const speed = player.speedUntil > now ? 315 : 210;
    player.x += player.input.x / inputLength * speed * seconds + player.knockX * seconds;
    player.y += player.input.y / inputLength * speed * seconds + player.knockY * seconds;
    if (player.dashUntil > now) {
      player.x += player.dashX * 420 * seconds;
      player.y += player.dashY * 420 * seconds;
    }
    player.knockX *= 0.76;
    player.knockY *= 0.76;
    player.x = Math.max(ARENA.margin, Math.min(ARENA.width - ARENA.margin, player.x));
    player.y = Math.max(ARENA.margin, Math.min(ARENA.height - ARENA.margin, player.y));
  }

  for (const player of room.players) {
    const target = room.players[1 - player.id];
    if (player.dashUntil > now && !player.dashHit && Math.hypot(target.x - player.x, target.y - player.y) < 52) {
      player.dashHit = true;
      damagePlayer(room, target, player.x, player.y, now);
    }
  }

  if (now >= room.nextPickupAt) {
    if (room.pickups.length < 2) room.pickups.push(makePickup(now, room.gameType));
    room.nextPickupAt = now + 7000 + Math.random() * 3000;
  }
  for (const player of room.players) {
    const index = room.pickups.findIndex((pickup) => Math.hypot(player.x - pickup.x, player.y - pickup.y) < 32);
    if (index >= 0) collectPickup(room, player, room.pickups.splice(index, 1)[0], now);
  }

  for (const bomb of room.bombs) {
    bomb.x += bomb.vx * seconds;
    bomb.y += bomb.vy * seconds;
    if (bomb.x < ARENA.margin || bomb.x > ARENA.width - ARENA.margin) bomb.vx *= -0.75;
    if (bomb.y < ARENA.margin || bomb.y > ARENA.height - ARENA.margin) bomb.vy *= -0.75;
    bomb.x = Math.max(ARENA.margin, Math.min(ARENA.width - ARENA.margin, bomb.x));
    bomb.y = Math.max(ARENA.margin, Math.min(ARENA.height - ARENA.margin, bomb.y));
  }

  const exploding = room.bombs.filter((bomb) => now >= bomb.explodesAt);
  room.bombs = room.bombs.filter((bomb) => now < bomb.explodesAt);
  for (const bomb of exploding) {
    room.explosions.push({ x: bomb.x, y: bomb.y, startedAt: now, endsAt: now + 430 });
    for (const player of room.players) {
      if (player.health > 0 && Math.hypot(player.x - bomb.x, player.y - bomb.y) <= 100) {
        damagePlayer(room, player, bomb.x, bomb.y, now);
      }
    }
  }
  room.explosions = room.explosions.filter((explosion) => now < explosion.endsAt);
  room.effects = room.effects.filter((effect) => now < effect.endsAt);
  broadcast(room, room.status === "finished" ? "finish" : "state", now);
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) updateRoom(room, now);
}, 50);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Bomb Bike Brawl is running on http://localhost:${PORT}`);
  console.log("For hotspot play, have both phones use the host computer's local IP address.");
});
