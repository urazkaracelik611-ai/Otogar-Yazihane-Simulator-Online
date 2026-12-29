const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, "public");
const rooms = new Map();
const destinations = {
  Ankara: 550,
  İzmir: 950,
  Muğla: 1400,
  Antalya: 1200,
  Bursa: 400
};
const passengerNames = [
  "Elif Yılmaz", "Emre Kaya", "Zeynep Demir", "Mert Şahin",
  "Ayşe Çelik", "Deniz Aydın", "Can Öztürk", "Ece Arslan",
  "Selin Doğan", "Ali Koç", "Merve Yılmaz", "Burak Demir"
];
const preferences = ["pencere", "koridor", "fark etmez"];

function cleanName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 24);
}

function makePassenger(room) {
  const openCities = Object.keys(destinations).filter(city => (room.soldSeats[city] || []).length < 30);
  if (!openCities.length) return null;
  const city = openCities[crypto.randomInt(openCities.length)];
  const remaining = 30 - (room.soldSeats[city] || []).length;
  const counts = [1, 1, 1, 2, 2, 3, 4].filter(count => count <= remaining);
  const count = counts[crypto.randomInt(counts.length)];
  const name = passengerNames[crypto.randomInt(passengerNames.length)];
  const preference = count === 1 ? preferences[crypto.randomInt(3)] : "fark etmez";
  return {
    name,
    count,
    preference,
    city
  };
}

function publicState(room) {
  return {
    code: room.code,
    players: room.players.map(({ name }) => name),
    money: room.money,
    ticketCount: room.ticketCount,
    passenger: room.passenger,
    soldSeats: room.soldSeats[room.passenger?.city] || [],
    sales: room.sales.slice(0, 8)
  };
}

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(data));
}

function broadcast(room) {
  const data = `event: state\ndata: ${JSON.stringify(publicState(room))}\n\n`;
  for (const response of room.streams) response.write(data);
}

function findPlayer(room, token) {
  return room.players.find(player => player.token === token);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 10_000) {
        reject(new Error("İstek çok büyük."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Geçersiz JSON."));
      }
    });
    req.on("error", reject);
  });
}

function makeCode() {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code;
  do {
    code = Array.from({ length: 6 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
  } while (rooms.has(code));
  return code;
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/health") {
    return send(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/api/rooms") {
    let body;
    try {
      body = await parseBody(req);
    } catch (error) {
      return send(res, 400, { error: error.message });
    }

    const name = cleanName(body.name);
    if (!name) return send(res, 400, { error: "Oyuncu adını yaz." });
    const code = makeCode();
    const player = { name, token: crypto.randomBytes(24).toString("hex") };
    const room = {
      code,
      players: [player],
      streams: new Set(),
      money: 0,
      ticketCount: 0,
      passenger: null,
      soldSeats: {},
      sales: []
    };
    rooms.set(code, room);
    return send(res, 201, { code, token: player.token, state: publicState(room) });
  }

  const roomPath = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]+)(?:\/(join|action|events))?$/);
  if (!roomPath) return send(res, 404, { error: "Adres bulunamadı." });
  const [, code, operation] = roomPath;
  const room = rooms.get(code);
  if (!room) return send(res, 404, { error: "Bu oda bulunamadı." });

  if (req.method === "POST" && operation === "join") {
    let body;
    try {
      body = await parseBody(req);
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
    const name = cleanName(body.name);
    if (!name) return send(res, 400, { error: "Oyuncu adını yaz." });
    if (room.players.length >= 2) return send(res, 409, { error: "Oda dolu (en fazla 2 oyuncu)." });
    const player = { name, token: crypto.randomBytes(24).toString("hex") };
    room.players.push(player);
    broadcast(room);
    return send(res, 200, { code, token: player.token, state: publicState(room) });
  }

  const token = operation === "events"
    ? url.searchParams.get("token")
    : req.headers.authorization?.replace(/^Bearer\s+/i, "");
  const player = findPlayer(room, token);
  if (!player) return send(res, 403, { error: "Bu odaya erişim iznin yok." });

  if (req.method === "GET" && operation === "events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    });
    res.write(`event: state\ndata: ${JSON.stringify(publicState(room))}\n\n`);
    room.streams.add(res);
    const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 20_000);
    res.on("close", () => {
      clearInterval(heartbeat);
      room.streams.delete(res);
    });
    return;
  }

  if (req.method === "GET" && !operation) {
    return send(res, 200, { state: publicState(room) });
  }

  if (req.method !== "POST" || operation !== "action") {
    return send(res, 404, { error: "İşlem bulunamadı." });
  }

  let body;
  try {
    body = await parseBody(req);
  } catch (error) {
    return send(res, 400, { error: error.message });
  }

  if (body.action === "new-passenger") {
    if (room.passenger) return send(res, 409, { error: "Önce bekleyen yolcuyla ilgilen." });
    room.passenger = makePassenger(room);
    if (!room.passenger) return send(res, 409, { error: "Tüm seferlerin koltukları dolu." });
  } else if (body.action === "dismiss") {
    if (!room.passenger) return send(res, 409, { error: "Bekleyen yolcu yok." });
    room.passenger = null;
  } else if (body.action === "sell") {
    const passenger = room.passenger;
    const city = String(body.city || "");
    const seats = body.seats;
    if (!passenger) return send(res, 409, { error: "Bekleyen yolcu yok." });
    if (!Object.hasOwn(destinations, city)) return send(res, 400, { error: "Geçersiz varış şehri." });
    if (city !== passenger.city) return send(res, 400, { error: `Yolcu ${passenger.city} şehrine gitmek istiyor.` });
    if (!Array.isArray(seats) || seats.length !== passenger.count ||
        seats.some(seat => !Number.isInteger(seat) || seat < 1 || seat > 30) ||
        new Set(seats).size !== seats.length) {
      return send(res, 400, { error: `Bu yolcu için ${passenger.count} koltuk seç.` });
    }
    if (passenger.preference === "pencere" && !seats.some(seat => seat % 4 === 1 || seat % 4 === 0)) {
      return send(res, 400, { error: "Yolcu cam kenarı koltuk istiyor." });
    }
    if (passenger.preference === "koridor" && !seats.some(seat => seat % 4 === 2 || seat % 4 === 3)) {
      return send(res, 400, { error: "Yolcu koridor koltuğu istiyor." });
    }
    const citySeats = room.soldSeats[city] || [];
    if (seats.some(seat => citySeats.includes(seat))) {
      return send(res, 409, { error: "Seçilen koltuk az önce satıldı." });
    }

    const total = destinations[city] * seats.length;
    room.soldSeats[city] = [...citySeats, ...seats];
    room.money += total;
    room.ticketCount += seats.length;
    room.sales.unshift({
      passenger: passenger.name,
      player: player.name,
      city,
      seats: [...seats],
      total
    });
    room.passenger = null;
  } else {
    return send(res, 400, { error: "Bilinmeyen işlem." });
  }

  broadcast(room);
  return send(res, 200, { state: publicState(room) });
}

function serveStatic(req, res, pathname) {
  const routes = {
    "/": ["index.html", "text/html; charset=utf-8"],
    "/app.js": ["app.js", "text/javascript; charset=utf-8"],
    "/style.css": ["style.css", "text/css; charset=utf-8"],
    "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
    "/sw.js": ["sw.js", "text/javascript; charset=utf-8"],
    "/icon.svg": ["icon.svg", "image/svg+xml"]
  };
  const route = routes[pathname];
  if (req.method !== "GET" || !route) return send(res, 404, { error: "Sayfa bulunamadı." });
  const [file, type] = route;
  res.writeHead(200, { "Content-Type": type, "Cache-Control": file === "sw.js" ? "no-cache" : "public, max-age=3600" });
  fs.createReadStream(path.join(PUBLIC, file)).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") {
    handleApi(req, res, url).catch(error => {
      if (!res.headersSent) send(res, 500, { error: "Sunucu hatası." });
      else res.end();
      console.error(error);
    });
    return;
  }
  serveStatic(req, res, url.pathname);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Otogar Yazıhane Simülatörü çalışıyor: http://localhost:${PORT}`);
});
