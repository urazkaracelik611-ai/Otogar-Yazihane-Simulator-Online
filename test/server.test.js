const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { after, before, test } = require("node:test");

let server;
let origin;

before(async () => {
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore"
  });

  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${origin}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("Test server did not start.");
});

after(() => {
  server?.kill();
});

async function post(url, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${origin}${url}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  return { response, body: await response.json() };
}

test("room codes share live ticket sales and enforce player and seat rules", async () => {
  const created = await post("/api/rooms", { name: "Deniz" });
  assert.equal(created.response.status, 201);
  const { code, token, state } = created.body;
  assert.equal(state.players.length, 1);

  const unauthorized = await fetch(`${origin}/api/rooms/${code}`);
  assert.equal(unauthorized.status, 403);

  const joined = await post(`/api/rooms/${code}/join`, { name: "Ece" });
  assert.equal(joined.response.status, 200);
  assert.equal(joined.body.state.players.length, 2);

  const full = await post(`/api/rooms/${code}/join`, { name: "Ali" });
  assert.equal(full.response.status, 409);

  const stream = await fetch(`${origin}/api/rooms/${code}/events?token=${token}`);
  assert.equal(stream.status, 200);
  const reader = stream.body.getReader();
  const firstEvent = new TextDecoder().decode((await reader.read()).value);
  assert.match(firstEvent, /event: state/);

  const nextPassenger = await post(`/api/rooms/${code}/action`, { action: "new-passenger" }, token);
  assert.equal(nextPassenger.response.status, 200);
  const passenger = nextPassenger.body.state.passenger;
  assert.ok(passenger);
  const seats = Array.from({ length: passenger.count }, (_, index) => index + 1);
  if (passenger.count === 1 && passenger.preference === "koridor") seats[0] = 2;
  if (passenger.count > 1) {
    const invalid = await post(`/api/rooms/${code}/action`, {
      action: "sell",
      city: passenger.city,
      seats: [seats[0]]
    }, token);
    assert.equal(invalid.response.status, 400);
    assert.match(invalid.body.error, /koltuk seç/);
  }
  const sold = await post(`/api/rooms/${code}/action`, {
    action: "sell",
    city: passenger.city,
    seats
  }, joined.body.token);
  assert.equal(sold.response.status, 200);
  assert.equal(sold.body.state.ticketCount, passenger.count);
  assert.equal(sold.body.state.money, pricesFor(passenger.city) * passenger.count);
  let updates = "";
  while (!updates.includes(`"ticketCount":${passenger.count}`)) {
    const next = await reader.read();
    assert.equal(next.done, false);
    updates += new TextDecoder().decode(next.value);
  }
  assert.match(updates, /event: state/);
  await reader.cancel();
});

function pricesFor(city) {
  return { Ankara: 550, İzmir: 950, Muğla: 1400, Antalya: 1200, Bursa: 400 }[city];
}
