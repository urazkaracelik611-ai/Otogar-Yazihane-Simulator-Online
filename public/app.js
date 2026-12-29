const $ = selector => document.querySelector(selector);
const moneyFormat = new Intl.NumberFormat("tr-TR");
const prices = { Ankara: 550, İzmir: 950, Muğla: 1400, Antalya: 1200, Bursa: 400 };
const seatButtons = new Map();
let session = null;
let state = null;
let events = null;
let selectedSeats = [];
let installPrompt = null;

function setMessage(element, text = "") {
  element.textContent = text;
}

function updateConnection(status, text) {
  const indicator = $("#connection");
  indicator.className = `connection ${status}`;
  indicator.lastChild.textContent = ` ${text}`;
}

function saveSession() {
  if (session) localStorage.setItem("otogar-session", JSON.stringify(session));
  else localStorage.removeItem("otogar-session");
}

async function request(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  const response = await fetch(url, { ...options, headers });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "İstek tamamlanamadı.");
  return result;
}

function showGame(nextSession, initialState) {
  session = nextSession;
  state = initialState;
  saveSession();
  $("#lobby").hidden = true;
  $("#game").hidden = false;
  $("#room-display").textContent = session.code;
  selectedSeats = [];
  drawSeats();
  drawState();
  openEvents();
}

function openEvents() {
  events?.close();
  events = new EventSource(`/api/rooms/${session.code}/events?token=${encodeURIComponent(session.token)}`);
  events.addEventListener("state", event => {
    state = JSON.parse(event.data);
    selectedSeats = selectedSeats.filter(number => !state.soldSeats.includes(number));
    drawState();
    updateConnection("online", "Çevrimiçi");
  });
  events.onopen = () => updateConnection("online", "Çevrimiçi");
  events.onerror = () => updateConnection("offline", "Yeniden bağlanıyor");
}

function drawSeats() {
  const map = $("#seat-map");
  map.replaceChildren();
  seatButtons.clear();
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 4 && row * 4 + col < 30; col += 1) {
      if (col === 2) {
        const gap = document.createElement("span");
        gap.className = "aisle";
        map.append(gap);
      }
      const number = row * 4 + col + 1;
      const seat = document.createElement("button");
      seat.type = "button";
      seat.className = "seat";
      seat.textContent = number;
      seat.setAttribute("aria-label", `${number} numaralı koltuk`);
      seat.addEventListener("click", () => toggleSeat(number));
      seatButtons.set(number, seat);
      map.append(seat);
    }
  }
}

function drawState() {
  if (!state) return;
  $("#room-display").textContent = state.code;
  $("#money").innerHTML = `${moneyFormat.format(state.money)} <small>TL</small>`;
  $("#tickets").textContent = state.ticketCount;
  $("#players").textContent = state.players.join(" · ");

  const passenger = state.passenger;
  const card = $("#passenger-card");
  card.replaceChildren();
  card.classList.toggle("empty", !passenger);
  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.textContent = passenger ? "☺" : "…";
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = passenger?.name || "Yolcu bekleniyor";
  const request = document.createElement("p");
  request.textContent = passenger
    ? `${passenger.city} · ${passenger.count} kişi · ${passenger.preference === "fark etmez" ? "koltuk tercihi yok" : `${passenger.preference} koltuk`}`
    : "Yeni yolcu çağırarak oyuna başla.";
  details.append(name, request);
  card.append(avatar, details);

  $("#new-passenger").disabled = Boolean(passenger);
  $("#dismiss").disabled = !passenger;
  $("#city").disabled = !passenger;
  $("#city").value = passenger?.city || "";
  const count = passenger?.count || 0;
  $("#seat-count").textContent = `${selectedSeats.length} / ${count}`;
  for (const [number, button] of seatButtons) {
    const occupied = state.soldSeats.includes(number);
    button.classList.toggle("sold", occupied);
    button.classList.toggle("selected", selectedSeats.includes(number));
    button.disabled = !passenger || occupied || (!selectedSeats.includes(number) && selectedSeats.length >= count);
  }
  const total = (prices[$("#city").value] || 0) * count;
  $("#total").textContent = passenger && total ? `· ${moneyFormat.format(total)} TL` : "";
  $("#sell").disabled = !passenger || selectedSeats.length !== count;

  const sales = $("#sales");
  sales.replaceChildren();
  if (!state.sales.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Henüz bilet kesilmedi.";
    sales.append(empty);
  } else {
    for (const sale of state.sales) {
      const item = document.createElement("div");
      item.className = "sale-item";
      const info = document.createElement("div");
      const buyer = document.createElement("strong");
      buyer.textContent = sale.passenger;
      const description = document.createElement("small");
      description.textContent = `${sale.city} · koltuk ${sale.seats.join(", ")} · ${sale.player}`;
      const totalText = document.createElement("span");
      totalText.className = "sale-total";
      totalText.textContent = `${moneyFormat.format(sale.total)} TL`;
      info.append(buyer, description);
      item.append(info, totalText);
      sales.append(item);
    }
  }
}

function toggleSeat(number) {
  const passenger = state?.passenger;
  if (!passenger || state.soldSeats.includes(number)) return;
  if (selectedSeats.includes(number)) {
    selectedSeats = selectedSeats.filter(seat => seat !== number);
  } else if (selectedSeats.length < passenger.count) {
    selectedSeats.push(number);
  }
  setMessage($("#game-message"));
  drawState();
}

async function perform(action, extra = {}) {
  try {
    const result = await request(`/api/rooms/${session.code}/action`, {
      method: "POST",
      body: JSON.stringify({ action, ...extra })
    });
    state = result.state;
    selectedSeats = [];
    setMessage($("#game-message"));
    drawState();
  } catch (error) {
    setMessage($("#game-message"), error.message);
  }
}

$("#room-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("#player-name").value.trim();
  if (!name) return;
  try {
    const result = await request("/api/rooms", { method: "POST", body: JSON.stringify({ name }) });
    showGame({ code: result.code, token: result.token }, result.state);
  } catch (error) {
    setMessage($("#lobby-message"), error.message);
  }
});

$("#join").addEventListener("click", async () => {
  const name = $("#player-name").value.trim();
  const code = $("#room-code").value.trim().toUpperCase();
  if (!name || !code) return setMessage($("#lobby-message"), "Adını ve oda kodunu yaz.");
  try {
    const result = await request(`/api/rooms/${encodeURIComponent(code)}/join`, {
      method: "POST",
      body: JSON.stringify({ name })
    });
    showGame({ code: result.code, token: result.token }, result.state);
  } catch (error) {
    setMessage($("#lobby-message"), error.message);
  }
});

$("#room-code").addEventListener("input", event => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
});
$("#new-passenger").addEventListener("click", () => perform("new-passenger"));
$("#dismiss").addEventListener("click", () => perform("dismiss"));
$("#city").addEventListener("change", () => {
  selectedSeats = [];
  drawState();
});
$("#sell").addEventListener("click", () => perform("sell", {
  city: $("#city").value,
  seats: [...selectedSeats]
}));
$("#copy-code").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(state.code);
    $("#copy-code").textContent = "✓";
    window.setTimeout(() => { $("#copy-code").textContent = "▣"; }, 1200);
  } catch {
    setMessage($("#game-message"), `Oda kodun: ${state.code}`);
  }
});
$("#leave").addEventListener("click", () => {
  events?.close();
  session = null;
  state = null;
  saveSession();
  $("#game").hidden = true;
  $("#lobby").hidden = false;
  $("#room-code").value = "";
  setMessage($("#lobby-message"), "Odadan ayrıldın.");
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("#install").hidden = false;
});
$("#install").addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  installPrompt = null;
  $("#install").hidden = true;
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(error => console.error("Service worker kaydedilemedi:", error));

try {
  const previous = JSON.parse(localStorage.getItem("otogar-session") || "null");
  if (previous?.code && previous?.token) {
    request(`/api/rooms/${previous.code}`).then(result => showGame(previous, result.state)).catch(() => {
      localStorage.removeItem("otogar-session");
      updateConnection("offline", "Çevrimdışı");
    });
  } else {
    updateConnection("online", "Hazır");
  }
} catch (error) {
  console.error("Kayıtlı oyun açılamadı:", error);
  updateConnection("offline", "Çevrimdışı");
}
