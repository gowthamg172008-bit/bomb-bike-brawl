const $ = (selector) => document.querySelector(selector);
const canvas = $("#arena-canvas");
const context = canvas.getContext("2d");
const ARENA = { width: 900, height: 560, margin: 42 };
const MAX_HEALTH = 3;
const GAME_TYPES = {
  bike: { title: "BIKE BRAWL", name: "RIDER", action: "THROW BOMB", pickup: "Ride over a glowing pickup to collect it!" },
  fight: { title: "MEN'S FIGHT", name: "FIGHTER", action: "KICK", pickup: "Walk over a glowing pickup to collect it!" }
};
const RIDER_STYLE = { color: "#ff704d", helmet: "#ffd166" };
const POWERS = {
  dash: { cooldown: 6500, label: "DASH", name: "Flame Dash" },
  shockwave: { cooldown: 7000, label: "SHOCK", name: "Shockwave" },
  shield: { cooldown: 8000, label: "SHIELD", name: "Power Shield" }
};
const PICKUPS = {
  health: { label: "HEART", color: "#ff6d79" },
  speed: { label: "TURBO", color: "#ffd15c" },
  bomb: { label: "BONUS BOMB", color: "#a991ff" }
};
const state = {
  mode: null,
  gameType: "bike",
  socket: null,
  playerId: 0,
  roomCode: "",
  players: [],
  bombs: [],
  pickups: [],
  explosions: [],
  effects: [],
  status: "waiting",
  winner: null,
  keys: new Set(),
  touchKeys: new Set(),
  lastFrame: 0,
  lastInputSentAt: 0,
  aiNextBombAt: 0,
  aiNextPunchAt: 0,
  aiNextKickAt: 0,
  soloNextPickupAt: 0,
  countdownTimer: null
};

function showScreen(name) {
  $("#lobby").classList.toggle("hidden", name !== "lobby");
  $("#waiting-screen").classList.toggle("hidden", name !== "waiting");
  $("#game-screen").classList.toggle("hidden", name !== "game");
}

function setMessage(text) {
  $("#lobby-message").textContent = text;
}

function getName(selector) {
  return $(selector).value.trim().slice(0, 16) || "Rider";
}

function setGameType(gameType) {
  state.gameType = GAME_TYPES[gameType] ? gameType : "bike";
  const isFight = state.gameType === "fight";
  const mode = GAME_TYPES[state.gameType];
  document.querySelectorAll(".game-mode-option").forEach((button) => {
    const selected = button.dataset.gameMode === state.gameType;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  $("#game-mode-title").textContent = mode.title;
  $("#game-mode-description").textContent = isFight
    ? "Choose your fighter, then punch, kick, and use your special powers."
    : "Choose your rider, use three powers, and knock out your rival.";
  $("#solo-mode-description").textContent = isFight
    ? "Punch and kick the CPU, and use all three special powers."
    : "Use your powers and collect supplies in the arena.";
  $("#friend-mode-description").textContent = isFight
    ? "Choose Men's Fight on both phones, then share the room code."
    : "Choose Bike Brawl on both phones, then share the room code.";
  $("#solo-name-label").textContent = `YOUR ${mode.name} NAME`;
  $("#friend-name-label").textContent = `YOUR ${mode.name} NAME`;
  $("#secondary-action-hint").textContent = mode.action;
  $("#secondary-control").textContent = isFight ? "KICK" : "BOMB";
  $("#secondary-control").setAttribute("aria-label", isFight ? "Kick a nearby fighter" : "Throw a bomb");
  $("#game-mode-footer").textContent = isFight ? "HAND-TO-HAND COMBAT" : "BIKE COMBAT";
}

function makeFighter(id, name) {
  return {
    id,
    name,
    x: id === 0 ? 255 : 645,
    y: ARENA.height / 2,
    faceX: id === 0 ? 1 : -1,
    faceY: 0,
    health: MAX_HEALTH,
    attacking: false,
    attackUntil: 0,
    nextBombAt: 0,
    nextPunchAt: 0,
    nextKickAt: 0,
    powerReadyAt: { dash: 0, shockwave: 0, shield: 0 },
    dashUntil: 0,
    dashX: 0,
    dashY: 0,
    dashHit: false,
    kickUntil: 0,
    shieldHits: 0,
    shieldUntil: 0,
    speedUntil: 0,
    bonusBombs: 0,
    pickupMessage: "",
    pickupMessageUntil: 0,
    knockX: 0,
    knockY: 0
  };
}

function startSolo() {
  closeSocket();
  state.mode = "solo";
  state.status = "fighting";
  state.winner = null;
  state.players = [
    makeFighter(0, getName("#player-name")),
    makeFighter(1, "CPU")
  ];
  state.bombs = [];
  state.pickups = [];
  state.explosions = [];
  state.effects = [];
  state.aiNextBombAt = Date.now() + 4000;
  state.aiNextPunchAt = Date.now() + 2300;
  state.aiNextKickAt = Date.now() + 2800;
  state.soloNextPickupAt = Date.now() + 3500;
  $("#connection-label").textContent = `${state.gameType === "fight" ? "FIGHT" : "BIKE"} · VS CPU`;
  $("#result-overlay").classList.add("hidden");
  $("#countdown-overlay").classList.add("hidden");
  $("#game-kicker").textContent = state.gameType === "fight" ? "STREET FIGHT" : "LAST RIDER STANDING";
  $("#fight-title").textContent = state.gameType === "fight" ? "MEN'S FIGHT" : "BIKE ARENA";
  $("#pickup-status").textContent = GAME_TYPES[state.gameType].pickup;
  $("#arena-canvas").setAttribute("aria-label", state.gameType === "fight" ? "Men's fight arena" : "Bike brawl arena");
  showScreen("game");
  updateFighterBar();
}

function openSocket() {
  if (state.socket && state.socket.readyState === WebSocket.OPEN) return state.socket;
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}`);
  state.socket = socket;
  socket.addEventListener("message", (event) => {
    const packet = JSON.parse(event.data);
    if (packet.type === "error") {
      setMessage(packet.message);
      $("#room-status").textContent = packet.message;
      return;
    }
    if (packet.type === "joined") {
      state.mode = "lan";
      setGameType(packet.state.gameType || state.gameType);
      state.playerId = packet.playerId;
      state.roomCode = packet.state.code;
      state.status = packet.state.status;
      state.players = packet.state.players || [];
      $("#room-code-display").textContent = state.roomCode;
      $("#waiting-mode-label").textContent = `${GAME_TYPES[state.gameType].title} ROOM`;
      $("#waiting-mode-description").textContent = "Open the same game link on your friend's phone. They can join with this code.";
      $("#room-status").textContent = `Waiting for another ${GAME_TYPES[state.gameType].name.toLowerCase()}…`;
      $("#connection-label").textContent = `ROOM ${state.roomCode}`;
      showScreen("waiting");
      return;
    }
    if (packet.state) applyNetworkState(packet.state, packet.type);
  });
  socket.addEventListener("close", () => {
    if (state.socket !== socket) return;
    state.socket = null;
    if (state.mode === "lan" && !["finished", "left"].includes(state.status)) {
      state.status = "left";
      showResult(false, "Connection lost. Return to the lobby and reconnect.");
    }
  });
  socket.addEventListener("error", () => {
    setMessage("Couldn't connect. Check that the host game is running on this address.");
    $("#room-status").textContent = "Connection failed. Check the host address and try again.";
  });
  return socket;
}

function sendRoomAction(type, code = "") {
  setMessage("");
  const socket = openSocket();
  const name = getName("#friend-name");
  const action = () => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type, code, name, gameType: state.gameType }));
    }
  };
  if (socket.readyState === WebSocket.OPEN) action();
  else socket.addEventListener("open", action, { once: true });
}

function closeSocket() {
  if (state.socket) {
    const socket = state.socket;
    state.socket = null;
    socket.close();
  }
}

function applyNetworkState(network, eventType) {
  state.mode = "lan";
  if (network.gameType && network.gameType !== state.gameType) setGameType(network.gameType);
  state.roomCode = network.code;
  state.status = network.status;
  state.winner = network.winner;
  state.players = network.players || [];
  state.bombs = network.bombs || [];
  state.pickups = network.pickups || [];
  state.explosions = network.explosions || [];
  state.effects = network.effects || [];

  if (eventType === "countdown") {
    state.status = "countdown";
    $("#room-status").textContent = `Both ${GAME_TYPES[state.gameType].name.toLowerCase()}s ready. Fight starts now…`;
    $("#countdown-overlay").classList.remove("hidden");
    $("#result-overlay").classList.add("hidden");
    $("#fight-title").textContent = "GET READY";
    showScreen("game");
    runCountdown();
  } else if (eventType === "start") {
    state.status = "fighting";
    $("#countdown-overlay").classList.add("hidden");
    $("#game-kicker").textContent = state.gameType === "fight" ? "STREET FIGHT" : "LAST RIDER STANDING";
    $("#fight-title").textContent = state.gameType === "fight" ? "MEN'S FIGHT" : "BIKE ARENA";
  } else if (eventType === "opponent-left") {
    state.status = "waiting";
    showScreen("waiting");
    $("#room-status").textContent = "Your rival left. Waiting for another rider…";
  } else if (eventType === "finish") {
    state.status = "finished";
    const won = state.winner === state.playerId;
    showResult(won, won ? "You are the last one standing." : "You were knocked out. Try another round!");
  }

  if (["state", "countdown", "start", "finish"].includes(eventType)) {
    updateFighterBar();
    updatePowerStatus();
    if (state.status === "countdown" || state.status === "fighting" || state.status === "finished") showScreen("game");
  }
}

function runCountdown() {
  clearInterval(state.countdownTimer);
  let count = 3;
  $("#countdown-overlay").textContent = count;
  state.countdownTimer = setInterval(() => {
    count -= 1;
    $("#countdown-overlay").textContent = count > 0 ? count : "FIGHT!";
    if (count < 0) {
      clearInterval(state.countdownTimer);
      $("#countdown-overlay").classList.add("hidden");
    }
  }, 1000);
}

function showResult(won, subtitle) {
  $("#result-title").textContent = won ? "YOU WIN!" : "KNOCKED OUT";
  $("#result-subtitle").textContent = subtitle;
  $("#result-overlay").classList.remove("hidden");
  $("#countdown-overlay").classList.add("hidden");
  $("#fight-title").textContent = won ? "ARENA CHAMPION" : "FIGHT OVER";
  $("#connection-label").textContent = "FIGHT FINISHED";
}

function updateFighterBar() {
  for (let id = 0; id < 2; id += 1) {
    const player = state.players[id];
    if (!player) continue;
    $(`#fighter-name-${id}`).textContent = player.name || (id === state.playerId ? "YOU" : "RIVAL");
    $(`#health-${id}`).textContent = "♥ ".repeat(Math.max(0, player.health)).trim() || "OUT";
    $(`#health-${id}`).setAttribute("aria-label", `${player.health} health points`);
    $(`#fighter-power-${id}`).textContent = "ALL 3 POWERS";
    $(`#fighter-power-${id}`).style.color = "#c9f36a";
  }
}

function updatePowerStatus() {
  const player = state.players[state.mode === "lan" ? state.playerId : 0];
  if (!player) return;
  document.querySelectorAll(".power-button").forEach((button) => {
    const power = button.dataset.power;
    const remaining = Math.max(0, Math.ceil(((player.powerReadyAt || {})[power] - Date.now()) / 1000));
    button.querySelector("small").textContent = remaining ? `${remaining}s` : POWERS[power].label;
    button.setAttribute("aria-label", remaining ? `${POWERS[power].name} cooldown ${remaining} seconds` : `Use ${POWERS[power].name}`);
    button.disabled = remaining > 0;
  });
  const pickupMessage = state.mode === "lan" ? player.pickupMessage : player.pickupMessageUntil > Date.now() ? player.pickupMessage : "";
  const pickupHint = state.gameType === "fight"
    ? "Glowing pickups: ♥ restore health · ⚡ boost speed"
    : "Glowing pickups: ♥ restore health · ⚡ turbo · ✹ bonus bomb";
  $("#pickup-status").textContent = pickupMessage || pickupHint;
}

function heldDirection() {
  const pressed = (key) => state.keys.has(key) || state.touchKeys.has(key);
  return {
    x: Number(pressed("d") || pressed("arrowright") || pressed("right")) - Number(pressed("a") || pressed("arrowleft") || pressed("left")),
    y: Number(pressed("s") || pressed("arrowdown") || pressed("down")) - Number(pressed("w") || pressed("arrowup") || pressed("up"))
  };
}

function sendMove() {
  const direction = heldDirection();
  if (state.mode === "solo") {
    const player = state.players[0];
    if (player && state.status === "fighting") setMovement(player, direction.x, direction.y);
  } else if (state.mode === "lan" && state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify({ type: "move", ...direction }));
  }
}

function sendAction(action) {
  if (state.status !== "fighting") return;
  if (action === "secondary") action = state.gameType === "fight" ? "kick" : "bomb";
  if (state.mode === "solo") {
    const now = Date.now();
    if (action === "punch") performPunch(state.players, state.effects, 0, now);
    if (action === "kick" && state.gameType === "fight") performKick(state.players, state.effects, 0, now);
    if (action === "bomb") throwBomb(state.players, state.bombs, 0, now);
    if (POWERS[action]) usePower(state.players, state.effects, 0, action, now);
    return;
  }
  if (state.mode === "lan" && state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify({ type: "action", action }));
  }
}

function setMovement(player, x, y) {
  const magnitude = Math.hypot(x, y);
  if (magnitude > 1) {
    x /= magnitude;
    y /= magnitude;
  }
  if (Math.hypot(x, y) > 0.1) {
    player.faceX = x;
    player.faceY = y;
  }
  player.moveX = x;
  player.moveY = y;
}

function performPunch(players, effects, attackerId, now) {
  const attacker = players[attackerId];
  const target = players[1 - attackerId];
  if (!attacker || !target || target.health <= 0 || now < attacker.nextPunchAt) return;
  attacker.nextPunchAt = now + 600;
  attacker.attackUntil = now + 260;
  if (Math.hypot(target.x - attacker.x, target.y - attacker.y) <= 84 &&
      (target.x - attacker.x) * attacker.faceX + (target.y - attacker.y) * attacker.faceY > -8) {
    damageSolo(target, attacker.x, attacker.y, effects, now);
  }
}

function performKick(players, effects, attackerId, now) {
  const attacker = players[attackerId];
  const target = players[1 - attackerId];
  if (!attacker || !target || target.health <= 0 || now < attacker.nextKickAt) return;
  attacker.nextKickAt = now + 900;
  attacker.kickUntil = now + 360;
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  if (Math.hypot(dx, dy) <= 112 && dx * attacker.faceX + dy * attacker.faceY > -8) {
    damageSolo(target, attacker.x, attacker.y, effects, now);
  }
}

function throwBomb(players, bombs, playerId, now) {
  const player = players[playerId];
  if (!player || (now < player.nextBombAt && player.bonusBombs <= 0)) return;
  if (player.bonusBombs > 0) player.bonusBombs -= 1;
  else player.nextBombAt = now + 2100;
  bombs.push({
    owner: player.id,
    x: player.x + player.faceX * 28,
    y: player.y + player.faceY * 28,
    vx: player.faceX * 350,
    vy: player.faceY * 350,
    explodesAt: now + 1050
  });
}

function usePower(players, effects, playerId, power, now) {
  const player = players[playerId];
  if (!player || !POWERS[power] || now < (player.powerReadyAt || {})[power]) return;
  player.powerReadyAt[power] = now + POWERS[power].cooldown;

  if (power === "dash") {
    player.dashUntil = now + 720;
    player.dashX = player.faceX;
    player.dashY = player.faceY;
    player.dashHit = false;
    effects.push({ kind: "dash", owner: player.id, x: player.x, y: player.y, startedAt: now, endsAt: now + 450 });
  } else if (power === "shockwave") {
    effects.push({ kind: "shockwave", owner: player.id, x: player.x, y: player.y, startedAt: now, endsAt: now + 520 });
    const target = players[1 - playerId];
    if (target && target.health > 0 && Math.hypot(target.x - player.x, target.y - player.y) <= 170) {
      damageSolo(target, player.x, player.y, effects, now);
    }
  } else {
    player.shieldHits = 1;
    player.shieldUntil = now + 3600;
    effects.push({ kind: "shield", owner: player.id, x: player.x, y: player.y, startedAt: now, endsAt: now + 900 });
  }
}

function damageSolo(target, sourceX, sourceY, effects, now) {
  if (target.health <= 0) return;
  if (target.shieldHits > 0 && target.shieldUntil > now) {
    target.shieldHits = 0;
    effects.push({ kind: "block", owner: target.id, x: target.x, y: target.y, startedAt: now, endsAt: now + 500 });
    return;
  }
  target.health = Math.max(0, target.health - 1);
  const dx = target.x - sourceX;
  const dy = target.y - sourceY;
  const length = Math.hypot(dx, dy) || 1;
  target.knockX = (target.knockX || 0) + dx / length * 250;
  target.knockY = (target.knockY || 0) + dy / length * 250;
  updateFighterBar();
  if (target.health === 0) {
    state.status = "finished";
    state.winner = 1 - target.id;
    showResult(state.winner === 0, state.winner === 0 ? "You are the last one standing." : "The CPU knocked you out. Try again!");
  }
}

function applyPickup(player, pickup, now, effects) {
  if (pickup.type === "health") {
    player.health = Math.min(MAX_HEALTH, player.health + 1);
  } else if (pickup.type === "speed") {
    player.speedUntil = now + 4000;
  } else {
    player.bonusBombs += 1;
  }
  player.pickupMessage = `${PICKUPS[pickup.type].label} PICKED UP!`;
  player.pickupMessageUntil = now + 1800;
  effects.push({ kind: "pickup", owner: player.id, x: player.x, y: player.y, color: PICKUPS[pickup.type].color, startedAt: now, endsAt: now + 650 });
  updateFighterBar();
}

function spawnPickup(pickups, now) {
  const types = state.gameType === "fight" ? ["health", "speed"] : Object.keys(PICKUPS);
  const type = types[Math.floor(Math.random() * types.length)];
  pickups.push({
    id: `${now}-${Math.floor(Math.random() * 10000)}`,
    type,
    x: 165 + Math.random() * (ARENA.width - 330),
    y: 120 + Math.random() * (ARENA.height - 240),
    bornAt: now
  });
}

function updateSolo(deltaSeconds, now) {
  if (state.status !== "fighting") return;
  const [player, cpu] = state.players;
  const direction = heldDirection();
  setMovement(player, direction.x, direction.y);

  const dx = player.x - cpu.x;
  const dy = player.y - cpu.y;
  const distance = Math.hypot(dx, dy) || 1;
  const aimX = dx / distance;
  const aimY = dy / distance;
  cpu.faceX = aimX;
  cpu.faceY = aimY;
  if (distance > 128) setMovement(cpu, aimX, aimY);
  else if (distance < 78) setMovement(cpu, -aimX, -aimY);
  else setMovement(cpu, -aimY * 0.45, aimX * 0.45);

  if (distance < 80 && now >= state.aiNextPunchAt) {
    performPunch(state.players, state.effects, 1, now);
    state.aiNextPunchAt = now + 1900 + Math.random() * 900;
  }
  if (state.gameType === "bike" && distance > 100 && now >= state.aiNextBombAt) {
    throwBomb(state.players, state.bombs, 1, now);
    state.aiNextBombAt = now + 3600 + Math.random() * 1200;
  }
  if (state.gameType === "fight" && distance >= 80 && distance <= 112 && now >= state.aiNextKickAt) {
    performKick(state.players, state.effects, 1, now);
    state.aiNextKickAt = now + 1800 + Math.random() * 800;
  }
  if (cpu.health <= 2 && !cpu.shieldHits && now >= cpu.powerReadyAt.shield) {
    usePower(state.players, state.effects, 1, "shield", now);
  } else if (distance < 155 && now >= cpu.powerReadyAt.shockwave) {
    usePower(state.players, state.effects, 1, "shockwave", now);
  } else if (distance > 78 && distance < 220 && now >= cpu.powerReadyAt.dash) {
    usePower(state.players, state.effects, 1, "dash", now);
  }

  for (const fighter of state.players) {
    const baseSpeed = fighter.id === 1 ? 155 : 210;
    const speed = fighter.speedUntil > now ? baseSpeed * 1.65 : baseSpeed;
    fighter.x += (fighter.moveX || 0) * speed * deltaSeconds + (fighter.knockX || 0) * deltaSeconds;
    fighter.y += (fighter.moveY || 0) * speed * deltaSeconds + (fighter.knockY || 0) * deltaSeconds;
    if (fighter.dashUntil > now) {
      fighter.x += fighter.dashX * 420 * deltaSeconds;
      fighter.y += fighter.dashY * 420 * deltaSeconds;
    }
    fighter.knockX = (fighter.knockX || 0) * 0.76;
    fighter.knockY = (fighter.knockY || 0) * 0.76;
    fighter.x = Math.max(ARENA.margin, Math.min(ARENA.width - ARENA.margin, fighter.x));
    fighter.y = Math.max(ARENA.margin, Math.min(ARENA.height - ARENA.margin, fighter.y));
  }

  for (const fighter of state.players) {
    const target = state.players[1 - fighter.id];
    if (fighter.dashUntil > now && !fighter.dashHit && Math.hypot(target.x - fighter.x, target.y - fighter.y) < 52) {
      fighter.dashHit = true;
      damageSolo(target, fighter.x, fighter.y, state.effects, now);
    }
  }

  for (const bomb of state.bombs) {
    bomb.x += bomb.vx * deltaSeconds;
    bomb.y += bomb.vy * deltaSeconds;
    if (bomb.x < ARENA.margin || bomb.x > ARENA.width - ARENA.margin) bomb.vx *= -0.75;
    if (bomb.y < ARENA.margin || bomb.y > ARENA.height - ARENA.margin) bomb.vy *= -0.75;
    bomb.x = Math.max(ARENA.margin, Math.min(ARENA.width - ARENA.margin, bomb.x));
    bomb.y = Math.max(ARENA.margin, Math.min(ARENA.height - ARENA.margin, bomb.y));
  }

  if (now >= state.soloNextPickupAt) {
    if (state.pickups.length < 2) spawnPickup(state.pickups, now);
    state.soloNextPickupAt = now + 7000 + Math.random() * 3000;
  }
  for (const fighter of state.players) {
    const index = state.pickups.findIndex((pickup) => Math.hypot(fighter.x - pickup.x, fighter.y - pickup.y) < 32);
    if (index >= 0) applyPickup(fighter, state.pickups.splice(index, 1)[0], now, state.effects);
  }

  const exploding = state.bombs.filter((bomb) => now >= bomb.explodesAt);
  state.bombs = state.bombs.filter((bomb) => now < bomb.explodesAt);
  for (const bomb of exploding) {
    state.explosions.push({ x: bomb.x, y: bomb.y, startedAt: now, endsAt: now + 520 });
    for (const fighter of state.players) {
      if (fighter.health > 0 && Math.hypot(fighter.x - bomb.x, fighter.y - bomb.y) <= 100) {
        damageSolo(fighter, bomb.x, bomb.y, state.effects, now);
      }
    }
  }
  state.explosions = state.explosions.filter((explosion) => now < explosion.endsAt);
  state.effects = state.effects.filter((effect) => now < effect.endsAt);
}

function drawArena() {
  if (state.gameType === "fight") {
    drawFightArena();
    return;
  }
  const w = canvas.width;
  const h = canvas.height;
  const floor = context.createLinearGradient(0, 0, w, h);
  floor.addColorStop(0, "#853e82");
  floor.addColorStop(1, "#253e7b");
  context.fillStyle = floor;
  context.fillRect(0, 0, w, h);
  context.fillStyle = "rgba(255,225,164,.1)";
  for (let row = 0; row < 7; row += 1) {
    for (let column = 0; column < 12; column += 1) {
      if ((row + column) % 2 === 0) context.fillRect(48 + column * 70, 49 + row * 67, 28, 17);
    }
  }

  context.fillStyle = "#38294f";
  context.beginPath();
  context.roundRect(24, 24, w - 48, h - 48, 34);
  context.fill();
  const inside = context.createLinearGradient(0, 45, 0, h - 35);
  inside.addColorStop(0, "#89d96b");
  inside.addColorStop(.5, "#43d2ae");
  inside.addColorStop(1, "#5ea9ea");
  context.fillStyle = inside;
  context.beginPath();
  context.roundRect(38, 38, w - 76, h - 76, 26);
  context.fill();

  context.strokeStyle = "rgba(255,231,141,.88)";
  context.lineWidth = 6;
  context.beginPath();
  context.ellipse(w / 2, h / 2, 145, 95, 0, 0, Math.PI * 2);
  context.stroke();
  context.strokeStyle = "rgba(255,250,205,.34)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(w / 2, 40);
  context.lineTo(w / 2, h - 40);
  context.stroke();
  context.fillStyle = "rgba(255,225,124,.32)";
  context.beginPath();
  context.ellipse(w / 2, h / 2, 85, 53, 0, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "rgba(48,57,79,.38)";
  context.font = "900 54px Arial, sans-serif";
  context.textAlign = "center";
  context.fillText("BRAWL", w / 2, h / 2 + 17);

  const bumpers = [
    [85, 82, "#ff9866"],
    [w - 85, 82, "#f7d366"],
    [85, h - 82, "#8de4d0"],
    [w - 85, h - 82, "#bca4ff"]
  ];
  for (const [x, y, color] of bumpers) {
    context.fillStyle = "rgba(34,37,56,.38)";
    context.beginPath();
    context.ellipse(x, y + 7, 26, 19, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#48394d";
    context.beginPath();
    context.arc(x, y, 20, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, 14, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "rgba(255,255,255,.55)";
    context.beginPath();
    context.arc(x - 4, y - 5, 5, 0, Math.PI * 2);
    context.fill();
  }

  context.strokeStyle = "#e5bd69";
  context.lineWidth = 8;
  context.beginPath();
  context.roundRect(28, 28, w - 56, h - 56, 32);
  context.stroke();
  context.strokeStyle = "rgba(255,244,197,.68)";
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(36, 36, w - 72, h - 72, 26);
  context.stroke();
}

function drawFightArena() {
  const w = canvas.width;
  const h = canvas.height;
  const floor = context.createLinearGradient(0, 0, w, h);
  floor.addColorStop(0, "#272d3b");
  floor.addColorStop(1, "#171b28");
  context.fillStyle = floor;
  context.fillRect(0, 0, w, h);

  context.strokeStyle = "rgba(227,219,207,.07)";
  context.lineWidth = 2;
  for (let y = 44; y < h; y += 42) {
    context.beginPath();
    context.moveTo(20, y);
    context.lineTo(w - 20, y);
    context.stroke();
  }

  context.fillStyle = "#121721";
  context.beginPath();
  context.roundRect(86, 56, w - 172, h - 112, 22);
  context.fill();

  const mat = context.createLinearGradient(0, 90, 0, h - 85);
  mat.addColorStop(0, "#987553");
  mat.addColorStop(1, "#614a3b");
  context.fillStyle = mat;
  context.beginPath();
  context.roundRect(126, 112, w - 252, h - 224, 10);
  context.fill();
  context.strokeStyle = "rgba(255,235,203,.3)";
  context.lineWidth = 3;
  context.stroke();

  const ropeRects = [
    { x: 105, y: 84, width: w - 210, height: h - 168, color: "#e95855" },
    { x: 115, y: 94, width: w - 230, height: h - 188, color: "#f6eee0" },
    { x: 125, y: 104, width: w - 250, height: h - 208, color: "#527fe1" }
  ];
  for (const rope of ropeRects) {
    context.strokeStyle = rope.color;
    context.lineWidth = 7;
    context.beginPath();
    context.roundRect(rope.x, rope.y, rope.width, rope.height, 12);
    context.stroke();
  }

  for (const [x, y, color] of [
    [109, 91, "#e95855"],
    [w - 109, 91, "#527fe1"],
    [109, h - 91, "#527fe1"],
    [w - 109, h - 91, "#e95855"]
  ]) {
    context.fillStyle = "#f4e3c9";
    context.beginPath();
    context.arc(x, y, 14, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, 9, 0, Math.PI * 2);
    context.fill();
  }

  context.fillStyle = "rgba(31,35,48,.24)";
  context.font = "900 48px Arial, sans-serif";
  context.textAlign = "center";
  context.fillText("FIGHT", w / 2, h / 2 + 15);
  context.strokeStyle = "rgba(255,237,210,.16)";
  context.lineWidth = 3;
  context.beginPath();
  context.ellipse(w / 2, h / 2, 112, 56, 0, 0, Math.PI * 2);
  context.stroke();
}

function drawHumanFighter(player, now) {
  const colors = player.id === 0
    ? { shirt: "#e85e4b", trim: "#ffc46b", glove: "#f3c14d" }
    : { shirt: "#5078df", trim: "#b9d1ff", glove: "#e7edf7" };
  const angle = Math.atan2(player.faceY || 0, player.faceX || 1);
  const bob = Math.sin(now / 110 + player.id * 2) * 1.5;
  const attacking = player.attackUntil > now || player.attacking;
  const kicking = player.kickUntil > now || player.kicking;

  context.save();
  context.translate(player.x, player.y + bob);
  context.fillStyle = "rgba(9,12,18,.38)";
  context.beginPath();
  context.ellipse(0, 24, 25, 10, 0, 0, Math.PI * 2);
  context.fill();

  if (player.speedUntil > now || player.dashUntil > now || (player.shieldUntil > now && player.shieldHits > 0)) {
    context.fillStyle = player.dashUntil > now ? "rgba(255,177,77,.36)"
      : player.shieldUntil > now && player.shieldHits > 0 ? "rgba(158,255,236,.36)" : "rgba(255,209,92,.3)";
    context.beginPath();
    context.ellipse(0, 2, 36, 45, 0, 0, Math.PI * 2);
    context.fill();
  }

  context.rotate(angle);
  context.scale(1.35, 1.35);
  if (player.health <= 0) context.globalAlpha = .35;
  context.lineCap = "round";
  context.lineJoin = "round";

  context.strokeStyle = "#29313d";
  context.lineWidth = 10;
  context.beginPath();
  context.moveTo(-4, 3);
  context.lineTo(-8, 17);
  context.lineTo(-13, 30);
  context.moveTo(4, 3);
  context.lineTo(9, 17);
  context.lineTo(kicking ? 27 : 14, kicking ? 10 : 30);
  context.stroke();

  context.strokeStyle = "#171b23";
  context.lineWidth = 7;
  context.beginPath();
  context.moveTo(-13, 30);
  context.lineTo(-5, 30);
  context.moveTo(kicking ? 27 : 14, kicking ? 10 : 30);
  context.lineTo(kicking ? 35 : 22, kicking ? 10 : 30);
  context.stroke();

  context.strokeStyle = "#f0b18c";
  context.lineWidth = 8;
  context.beginPath();
  context.moveTo(-8, -15);
  context.lineTo(-17, -5);
  context.lineTo(-11, 1);
  context.stroke();
  context.fillStyle = colors.glove;
  context.beginPath();
  context.arc(-11, 2, 6, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = "#f0b18c";
  context.lineWidth = 8;
  context.beginPath();
  context.moveTo(8, -15);
  context.lineTo(attacking ? 22 : 15, attacking ? -18 : -7);
  context.stroke();
  context.fillStyle = colors.glove;
  context.beginPath();
  context.arc(attacking ? 24 : 16, attacking ? -20 : -5, 7, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = colors.shirt;
  context.strokeStyle = "#fff0d3";
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(-12, -22, 24, 32, 8);
  context.fill();
  context.stroke();
  context.fillStyle = colors.trim;
  context.fillRect(-10, 4, 20, 4);

  context.fillStyle = "#f0b18c";
  context.beginPath();
  context.arc(0, -31, 11, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#33252a";
  context.beginPath();
  context.arc(0, -36, 10, Math.PI, Math.PI * 2);
  context.lineTo(10, -31);
  context.quadraticCurveTo(0, -35, -10, -31);
  context.closePath();
  context.fill();
  context.fillStyle = "#231e23";
  context.beginPath();
  context.arc(5, -31, 1.5, 0, Math.PI * 2);
  context.fill();

  if (kicking) {
    context.strokeStyle = "rgba(255,241,172,.9)";
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(18, 8);
    context.lineTo(33, 8);
    context.stroke();
  }
  context.restore();

  if (player.shieldHits > 0 && player.shieldUntil > now) {
    context.strokeStyle = "rgba(176,243,255,.92)";
    context.lineWidth = 4;
    context.fillStyle = "rgba(130,223,255,.12)";
    context.beginPath();
    context.ellipse(player.x, player.y - 2, 40, 54, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }

  context.font = "bold 12px Arial, sans-serif";
  const nameWidth = Math.max(55, context.measureText(player.name).width + 20);
  context.fillStyle = "rgba(25,29,39,.9)";
  context.beginPath();
  context.roundRect(player.x - nameWidth / 2, player.y - 69, nameWidth, 24, 10);
  context.fill();
  context.strokeStyle = colors.trim;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = "#fff9e8";
  context.textAlign = "center";
  context.fillText(player.name.slice(0, 14), player.x, player.y - 53);

  if (player.dashUntil > now) {
    context.strokeStyle = "rgba(255,247,153,.78)";
    context.lineWidth = 7;
    context.beginPath();
    context.moveTo(player.x - player.dashX * 48, player.y - player.dashY * 48);
    context.lineTo(player.x - player.dashX * 80, player.y - player.dashY * 80);
    context.stroke();
  }
}

function drawFighter(player, now) {
  if (state.gameType === "fight") {
    drawHumanFighter(player, now);
    return;
  }
  const palette = RIDER_STYLE;
  const fighter = "blaze";
  const angle = Math.atan2(player.faceY || 0, player.faceX || 1);
  const bob = Math.sin(now / 95 + player.id * 2) * 1.4;
  context.save();
  context.translate(player.x, player.y + bob);

  if (player.speedUntil > now || player.dashUntil > now || (player.shieldUntil > now && player.shieldHits > 0)) {
    context.globalAlpha = .48;
    context.fillStyle = player.dashUntil > now ? "#ffb14d"
      : player.shieldUntil > now && player.shieldHits > 0 ? "#9effec" : "#ffd15c";
    context.beginPath();
    context.ellipse(-17, 3, fighter === "aegis" ? 43 : 35, fighter === "aegis" ? 28 : 20, 0, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 1;
  }
  context.fillStyle = "rgba(27,39,23,.4)";
  context.beginPath();
  context.ellipse(2, 13, 39, 23, 0, 0, Math.PI * 2);
  context.fill();

  context.rotate(angle);
  context.scale(1.65, 1.65);
  if (player.health <= 0) context.globalAlpha = .35;
  context.fillStyle = "#26302a";
  context.strokeStyle = "#f4e8c1";
  context.lineWidth = 2;
  for (const x of [-25, 25]) {
    context.beginPath();
    if (fighter === "volt") context.ellipse(x, 0, 7, 12, 0, 0, Math.PI * 2);
    else context.roundRect(x - (fighter === "aegis" ? 10 : 8), fighter === "aegis" ? -18 : -15, fighter === "aegis" ? 20 : 16, fighter === "aegis" ? 36 : 30, 8);
    context.fill();
    context.stroke();
    context.fillStyle = fighter === "volt" ? "#b9a2ff" : "#91a89b";
    context.beginPath();
    context.ellipse(x, 0, fighter === "aegis" ? 4 : 3.2, fighter === "volt" ? 8 : 6, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#26302a";
  }

  const bikePaint = context.createLinearGradient(0, -16, 0, 16);
  bikePaint.addColorStop(0, palette.helmet);
  bikePaint.addColorStop(.25, palette.color);
  bikePaint.addColorStop(1, fighter === "blaze" ? "#a94335" : fighter === "volt" ? "#4839a9" : "#207966");
  context.fillStyle = bikePaint;
  context.strokeStyle = "#fff0bd";
  context.lineWidth = 2.5;
  context.beginPath();
  if (fighter === "volt") {
    context.moveTo(-29, -5);
    context.lineTo(-8, -11);
    context.lineTo(7, -7);
    context.lineTo(25, -3);
    context.lineTo(18, 4);
    context.lineTo(4, 7);
    context.lineTo(-9, 12);
    context.lineTo(-19, 5);
    context.closePath();
  } else if (fighter === "aegis") {
    context.moveTo(-22, -15);
    context.lineTo(9, -15);
    context.lineTo(27, -8);
    context.lineTo(29, 0);
    context.lineTo(19, 10);
    context.lineTo(-2, 15);
    context.lineTo(-22, 10);
    context.lineTo(-29, 0);
    context.closePath();
  } else {
    context.moveTo(-22, -9);
    context.quadraticCurveTo(-8, -17, 4, -10);
    context.lineTo(22, -7);
    context.quadraticCurveTo(29, 0, 20, 7);
    context.lineTo(1, 11);
    context.quadraticCurveTo(-11, 16, -23, 8);
    context.quadraticCurveTo(-29, 0, -22, -9);
    context.closePath();
  }
  context.fill();
  context.stroke();

  if (fighter === "volt") {
    context.fillStyle = "#fff6d5";
    context.beginPath();
    context.moveTo(-3, -9);
    context.lineTo(5, -2);
    context.lineTo(0, 1);
    context.lineTo(8, 8);
    context.lineTo(-6, 3);
    context.lineTo(-1, 0);
    context.closePath();
    context.fill();
    context.strokeStyle = "rgba(224,213,255,.9)";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(25, 0, 13, -1.2, 1.2);
    context.stroke();
  } else if (fighter === "aegis") {
    context.fillStyle = "#d5fff2";
    context.beginPath();
    context.moveTo(6, -8);
    context.lineTo(15, -5);
    context.lineTo(14, 4);
    context.lineTo(6, 9);
    context.lineTo(-2, 4);
    context.lineTo(-3, -5);
    context.closePath();
    context.fill();
    context.strokeStyle = "#23836f";
    context.lineWidth = 1.5;
    context.stroke();
  } else {
    context.fillStyle = "#663c36";
    context.beginPath();
    context.roundRect(-12, -6, 21, 12, 6);
    context.fill();
    context.fillStyle = "#ffcc66";
    context.beginPath();
    context.moveTo(-23, -8);
    context.lineTo(-33, -14);
    context.lineTo(-27, -3);
    context.lineTo(-36, 1);
    context.lineTo(-22, 5);
    context.closePath();
    context.fill();
  }

  context.fillStyle = fighter === "aegis" ? "#d4fff0" : "#fff6cb";
  context.beginPath();
  context.ellipse(fighter === "blaze" ? 24 : 27, 0, 5, fighter === "aegis" ? 8 : 5, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#ff5357";
  context.fillRect(-29, -3, 4, 6);

  context.fillStyle = palette.color;
  context.strokeStyle = "#f5e9c3";
  context.lineWidth = 2.5;
  context.beginPath();
  if (fighter === "aegis") context.roundRect(-14, -14, 26, 28, 10);
  else context.ellipse(-3, 0, fighter === "volt" ? 10 : 13, fighter === "volt" ? 10 : 13, 0, 0, Math.PI * 2);
  context.fill();
  context.stroke();

  context.fillStyle = palette.helmet;
  context.beginPath();
  if (fighter === "volt") {
    context.moveTo(-1, -17);
    context.lineTo(8, -12);
    context.lineTo(9, -2);
    context.lineTo(1, 4);
    context.lineTo(-8, -2);
    context.lineTo(-7, -12);
    context.closePath();
  } else {
    context.arc(1, -6, fighter === "aegis" ? 12 : 10.5, 0, Math.PI * 2);
  }
  context.fill();
  context.strokeStyle = "#6b503d";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(4, -7);
  context.lineTo(10, -5);
  context.stroke();
  context.fillStyle = "#fff";
  context.beginPath();
  context.arc(8, -9, 2.4, 0, Math.PI * 2);
  context.fill();
  if (fighter === "blaze") {
    context.fillStyle = "#ff7445";
    context.beginPath();
    context.moveTo(-5, -15);
    context.lineTo(-13, -27);
    context.lineTo(-10, -14);
    context.lineTo(-15, -19);
    context.lineTo(-12, -8);
    context.closePath();
    context.fill();
  } else if (fighter === "volt") {
    context.strokeStyle = "#f3eaff";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(-7, -14);
    context.lineTo(-17, -23);
    context.lineTo(-9, -21);
    context.stroke();
  } else {
    context.fillStyle = "#e3fff4";
    context.beginPath();
    context.moveTo(12, -8);
    context.lineTo(18, -13);
    context.lineTo(24, -8);
    context.lineTo(18, -3);
    context.closePath();
    context.fill();
  }

  if (player.attackUntil > now || player.attacking) {
    context.strokeStyle = "#fff7bb";
    context.lineWidth = 5;
    context.beginPath();
    context.arc(24, 0, 23, -1.05, 1.05);
    context.stroke();
    context.fillStyle = "#fff5ab";
    context.beginPath();
    context.arc(43, -1, 5, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  if (player.shieldHits > 0 && player.shieldUntil > now) {
    context.strokeStyle = "rgba(176,243,255,.92)";
    context.lineWidth = 4;
    context.fillStyle = "rgba(130,223,255,.12)";
    context.beginPath();
    context.moveTo(player.x, player.y - 44);
    context.lineTo(player.x + 43, player.y - 24);
    context.lineTo(player.x + 36, player.y + 26);
    context.lineTo(player.x, player.y + 46);
    context.lineTo(player.x - 36, player.y + 26);
    context.lineTo(player.x - 43, player.y - 24);
    context.closePath();
    context.fill();
    context.stroke();
    context.fillStyle = "#edffff";
    context.font = "bold 15px Arial, sans-serif";
    context.textAlign = "center";
    context.fillText("✦", player.x, player.y - 42);
  }

  context.font = "bold 12px Arial, sans-serif";
  const nameWidth = Math.max(55, context.measureText(player.name).width + 20);
  context.fillStyle = "rgba(34,48,35,.88)";
  context.beginPath();
  context.roundRect(player.x - nameWidth / 2, player.y - 58, nameWidth, 24, 10);
  context.fill();
  context.strokeStyle = palette.helmet;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = "#fff9e8";
  context.textAlign = "center";
  context.fillText(player.name.slice(0, 14), player.x, player.y - 42);
  if (player.dashUntil > now) {
    context.strokeStyle = "rgba(255,247,153,.78)";
    context.lineWidth = 7;
    context.beginPath();
    context.moveTo(player.x - player.dashX * 52, player.y - player.dashY * 52);
    context.lineTo(player.x - player.dashX * 82, player.y - player.dashY * 82);
    context.stroke();
  }
}

function drawPickup(pickup, now) {
  const theme = PICKUPS[pickup.type];
  const bob = Math.sin(now / 160 + pickup.x) * 4;
  const y = pickup.y + bob;
  context.save();
  context.translate(pickup.x, y);
  context.fillStyle = "rgba(24,36,25,.35)";
  context.beginPath();
  context.ellipse(2, 20, 23, 9, 0, 0, Math.PI * 2);
  context.fill();
  const orb = context.createRadialGradient(-6, -8, 2, 0, 0, 24);
  orb.addColorStop(0, "#fff9da");
  orb.addColorStop(.2, theme.color);
  orb.addColorStop(1, "#283a35");
  context.fillStyle = orb;
  context.strokeStyle = "#fff2c0";
  context.lineWidth = 3;
  context.beginPath();
  context.arc(0, 0, 20 + Math.sin(now / 120) * 1.5, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = "#fffdf1";
  if (pickup.type === "health") {
    context.fillRect(-3, -10, 6, 20);
    context.fillRect(-10, -3, 20, 6);
  } else if (pickup.type === "speed") {
    context.beginPath();
    context.moveTo(3, -12);
    context.lineTo(-8, 2);
    context.lineTo(-1, 2);
    context.lineTo(-4, 12);
    context.lineTo(8, -3);
    context.lineTo(1, -3);
    context.closePath();
    context.fill();
  } else {
    context.beginPath();
    context.arc(0, 0, 7, 0, Math.PI * 2);
    context.fill();
    context.fillRect(1, -12, 4, 5);
  }
  context.restore();
  context.fillStyle = "#fffbe9";
  context.font = "bold 9px Consolas, monospace";
  context.textAlign = "center";
  context.fillText(theme.label, pickup.x, y + 34);
}

function drawBombs(now) {
  for (const bomb of state.bombs) {
    const flash = Math.sin(now / 55) > 0;
    context.fillStyle = "rgba(34,40,30,.4)";
    context.beginPath();
    context.ellipse(bomb.x + 3, bomb.y + 8, 16, 9, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#30353b";
    context.strokeStyle = "#fff0ba";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(bomb.x, bomb.y, 12, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = flash ? "#ff6d42" : "#ffd15c";
    context.beginPath();
    context.arc(bomb.x + 4, bomb.y - 11, 4, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "#ffe4a8";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(bomb.x + 1, bomb.y - 10);
    context.lineTo(bomb.x + 4, bomb.y - 16);
    context.stroke();
  }

  for (const explosion of state.explosions) {
    const progress = Math.max(0, Math.min(1, (now - explosion.startedAt) / (explosion.endsAt - explosion.startedAt)));
    const radius = 16 + progress * 84;
    context.save();
    context.globalAlpha = 1 - progress;
    context.fillStyle = "#ff9d3e";
    context.beginPath();
    for (let i = 0; i < 20; i += 1) {
      const angle = (Math.PI * 2 * i) / 20;
      const pointRadius = i % 2 === 0 ? radius : radius * .62;
      const x = explosion.x + Math.cos(angle) * pointRadius;
      const y = explosion.y + Math.sin(angle) * pointRadius;
      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
    context.fill();
    context.fillStyle = "#fff1a8";
    context.beginPath();
    context.arc(explosion.x, explosion.y, radius * .43, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }
}

function drawEffects(now) {
  for (const effect of state.effects) {
    const progress = Math.max(0, Math.min(1, (now - effect.startedAt) / (effect.endsAt - effect.startedAt)));
    context.save();
    context.globalAlpha = 1 - progress;
    if (effect.kind === "shockwave") {
      context.strokeStyle = "#dbcbff";
      context.lineWidth = 9 - progress * 6;
      context.beginPath();
      context.ellipse(effect.x, effect.y, 24 + progress * 160, 20 + progress * 104, 0, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = "#a9f5ff";
      context.lineWidth = 3;
      for (let bolt = 0; bolt < 8; bolt += 1) {
        const angle = bolt * Math.PI / 4;
        const radius = 30 + progress * 130;
        context.beginPath();
        context.moveTo(effect.x + Math.cos(angle) * radius, effect.y + Math.sin(angle) * radius);
        context.lineTo(effect.x + Math.cos(angle) * (radius + 10) + Math.cos(angle + Math.PI / 2) * 7, effect.y + Math.sin(angle) * (radius + 10) + Math.sin(angle + Math.PI / 2) * 7);
        context.lineTo(effect.x + Math.cos(angle) * (radius + 21), effect.y + Math.sin(angle) * (radius + 21));
        context.stroke();
      }
    } else if (effect.kind === "shield" || effect.kind === "block") {
      context.strokeStyle = "#d5ffff";
      context.fillStyle = "rgba(144,246,255,.2)";
      context.lineWidth = 7 - progress * 4;
      context.beginPath();
      context.moveTo(effect.x, effect.y - 20 - progress * 35);
      context.lineTo(effect.x + 25 + progress * 45, effect.y - 8);
      context.lineTo(effect.x + 18 + progress * 30, effect.y + 24 + progress * 18);
      context.lineTo(effect.x, effect.y + 38 + progress * 35);
      context.lineTo(effect.x - 18 - progress * 30, effect.y + 24 + progress * 18);
      context.lineTo(effect.x - 25 - progress * 45, effect.y - 8);
      context.closePath();
      context.fill();
      context.stroke();
      context.fillStyle = "#fff";
      context.font = "bold 21px Arial, sans-serif";
      context.textAlign = "center";
      context.fillText(effect.kind === "block" ? "BLOCK!" : "SHIELD!", effect.x, effect.y - 45 - progress * 14);
    } else if (effect.kind === "pickup") {
      context.fillStyle = effect.color || "#fff";
      context.font = "bold 18px Arial, sans-serif";
      context.textAlign = "center";
      context.fillText("+ POWER!", effect.x, effect.y - 35 - progress * 24);
    } else {
      context.strokeStyle = "#ffe982";
      context.lineWidth = 8 - progress * 5;
      for (let trail = 0; trail < 3; trail += 1) {
        context.beginPath();
        context.moveTo(effect.x - 8, effect.y + (trail - 1) * 10);
        context.quadraticCurveTo(effect.x - 27, effect.y + (trail - 1) * 13, effect.x - 48 - progress * 20, effect.y + (trail - 1) * 17);
        context.stroke();
      }
    }
    context.restore();
  }
}

function render() {
  const now = Date.now();
  drawArena();
  for (const pickup of state.pickups) drawPickup(pickup, now);
  for (let id = 0; id < 2; id += 1) {
    const player = state.players[id];
    if (player) drawFighter(player, now);
  }
  drawBombs(now);
  drawEffects(now);
  updatePowerStatus();
}

function frame(timestamp) {
  const deltaSeconds = state.lastFrame ? Math.min((timestamp - state.lastFrame) / 1000, .05) : 0;
  state.lastFrame = timestamp;
  const now = Date.now();

  if (state.mode === "solo") updateSolo(deltaSeconds, now);
  if (state.mode === "lan" && state.status === "fighting" && now - state.lastInputSentAt > 70) {
    sendMove();
    state.lastInputSentAt = now;
  }
  render();
  requestAnimationFrame(frame);
}

function setKey(event, pressed) {
  const key = event.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
  if (pressed && !state.keys.has(key)) {
    if (key === "j" || key === "enter") sendAction("punch");
    if (key === "k" || key === " ") sendAction("secondary");
    if (key === "q") sendAction("dash");
    if (key === "e") sendAction("shockwave");
    if (key === "r") sendAction("shield");
  }
  if (pressed) state.keys.add(key);
  else state.keys.delete(key);
}

document.querySelectorAll(".game-mode-option").forEach((button) => {
  button.addEventListener("click", () => setGameType(button.dataset.gameMode));
});
setGameType(state.gameType);

$("#solo-button").addEventListener("click", startSolo);
$("#host-button").addEventListener("click", () => sendRoomAction("create"));
$("#join-button").addEventListener("click", () => {
  const code = $("#room-code-input").value.trim().toUpperCase();
  if (code.length !== 4) {
    setMessage("Enter the 4-character room code first.");
    return;
  }
  sendRoomAction("join", code);
});
$("#room-code-input").addEventListener("input", (event) => {
  event.target.value = event.target.value.replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase();
});
$("#cancel-room-button").addEventListener("click", () => {
  state.status = "left";
  closeSocket();
  state.mode = null;
  $("#connection-label").textContent = "READY TO FIGHT";
  showScreen("lobby");
});
$("#exit-button").addEventListener("click", () => {
  state.status = "left";
  closeSocket();
  state.mode = null;
  $("#connection-label").textContent = "READY TO FIGHT";
  showScreen("lobby");
});
$("#replay-button").addEventListener("click", () => {
  if (state.mode === "solo") startSolo();
  else {
    state.status = "left";
    closeSocket();
    state.mode = null;
    $("#connection-label").textContent = "READY TO FIGHT";
    showScreen("lobby");
  }
});
document.querySelectorAll(".move-pad [data-dir]").forEach((button) => {
  const direction = button.dataset.dir;
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    state.touchKeys.add(direction);
  });
  const release = () => state.touchKeys.delete(direction);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
});
$("#punch-control").addEventListener("click", () => sendAction("punch"));
$("#secondary-control").addEventListener("click", () => sendAction("secondary"));
document.querySelectorAll(".power-button").forEach((button) => {
  button.addEventListener("click", () => sendAction(button.dataset.power));
});
window.addEventListener("keydown", (event) => setKey(event, true));
window.addEventListener("keyup", (event) => setKey(event, false));
window.addEventListener("blur", () => {
  state.keys.clear();
  state.touchKeys.clear();
});
requestAnimationFrame(frame);
