const populationInput = document.getElementById("population");
const spreadInput = document.getElementById("spread");
const blocksInput = document.getElementById("blocks");
const panicInput = document.getElementById("panic");
const pauseBtn = document.getElementById("pause");
const reseedBtn = document.getElementById("reseed");
const addHazardBtn = document.getElementById("addHazard");
const statsEl = document.getElementById("stats");

const canvas = document.getElementById("sim");
const ctx = canvas.getContext("2d");

const cols = 64;
const rows = 42;
let grid = [];
let distField = [];
let people = [];
let exits = [];
let running = true;
let time = 0;
let evacuated = 0;
let casualties = 0;

function updateLabels() {
  document.getElementById("populationValue").textContent = populationInput.value;
  document.getElementById("spreadValue").textContent = Number(spreadInput.value).toFixed(3);
  document.getElementById("blocksValue").textContent = Number(blocksInput.value).toFixed(2);
  document.getElementById("panicValue").textContent = Number(panicInput.value).toFixed(2);
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function inBounds(r, c) {
  return r >= 0 && c >= 0 && r < rows && c < cols;
}

function neighbors(r, c) {
  return [
    [r - 1, c],
    [r + 1, c],
    [r, c - 1],
    [r, c + 1]
  ].filter(([nr, nc]) => inBounds(nr, nc));
}

function randomCell() {
  return { r: Math.floor(Math.random() * rows), c: Math.floor(Math.random() * cols) };
}

function createScenario() {
  grid = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ block: false, hazard: 0 }))
  );

  exits = [
    { r: 0, c: Math.floor(cols * 0.2) },
    { r: 0, c: Math.floor(cols * 0.8) },
    { r: rows - 1, c: Math.floor(cols * 0.5) },
    { r: Math.floor(rows * 0.5), c: 0 },
    { r: Math.floor(rows * 0.5), c: cols - 1 }
  ];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (exits.some((e) => e.r === r && e.c === c)) continue;
      if (Math.random() < Number(blocksInput.value)) grid[r][c].block = true;
    }
  }

  for (let i = 0; i < 3; i += 1) {
    const cell = randomCell();
    grid[cell.r][cell.c].hazard = 1;
  }

  people = [];
  evacuated = 0;
  casualties = 0;
  time = 0;

  const pop = Number(populationInput.value);
  let placed = 0;
  while (placed < pop) {
    const cell = randomCell();
    const g = grid[cell.r][cell.c];
    if (g.block || g.hazard > 0.2 || exits.some((e) => e.r === cell.r && e.c === cell.c)) continue;
    people.push({ r: cell.r, c: cell.c, alive: true, panic: Math.random() * Number(panicInput.value) });
    placed += 1;
  }

  computeDistanceField();
}

function computeDistanceField() {
  distField = Array.from({ length: rows }, () => Array.from({ length: cols }, () => Infinity));
  const queue = [];

  exits.forEach((e) => {
    distField[e.r][e.c] = 0;
    queue.push(e);
  });

  while (queue.length) {
    const cur = queue.shift();
    const currentDist = distField[cur.r][cur.c];

    neighbors(cur.r, cur.c).forEach(([nr, nc]) => {
      if (grid[nr][nc].block) return;
      const cost = 1 + grid[nr][nc].hazard * 6;
      const next = currentDist + cost;
      if (next < distField[nr][nc]) {
        distField[nr][nc] = next;
        queue.push({ r: nr, c: nc });
      }
    });
  }
}

function spreadHazard(dt) {
  const next = grid.map((row) => row.map((c) => ({ ...c })));

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const cell = grid[r][c];
      if (cell.block) continue;

      let influence = 0;
      neighbors(r, c).forEach(([nr, nc]) => {
        influence += grid[nr][nc].hazard;
      });

      const spread = Number(spreadInput.value);
      const growth = influence * spread * dt * 0.8;
      const decay = cell.hazard * dt * 0.03;
      next[r][c].hazard = Math.max(0, Math.min(1, cell.hazard + growth - decay));
    }
  }

  grid = next;
}

function stepPeople() {
  const occupied = new Set(people.filter((p) => p.alive).map((p) => `${p.r},${p.c}`));

  people.forEach((person) => {
    if (!person.alive) return;

    if (exits.some((e) => e.r === person.r && e.c === person.c)) {
      person.alive = false;
      evacuated += 1;
      occupied.delete(`${person.r},${person.c}`);
      return;
    }

    if (grid[person.r][person.c].hazard > 0.85) {
      person.alive = false;
      casualties += 1;
      occupied.delete(`${person.r},${person.c}`);
      return;
    }

    const options = neighbors(person.r, person.c)
      .map(([nr, nc]) => ({
        r: nr,
        c: nc,
        block: grid[nr][nc].block,
        hazard: grid[nr][nc].hazard,
        dist: distField[nr][nc]
      }))
      .filter((o) => !o.block);

    options.push({ r: person.r, c: person.c, block: false, hazard: grid[person.r][person.c].hazard, dist: distField[person.r][person.c] + 0.8 });

    options.sort((a, b) => {
      const aScore = a.dist + a.hazard * (6 + person.panic * 10) + (Math.random() * person.panic * 3);
      const bScore = b.dist + b.hazard * (6 + person.panic * 10) + (Math.random() * person.panic * 3);
      return aScore - bScore;
    });

    for (const option of options) {
      const key = `${option.r},${option.c}`;
      if (!occupied.has(key) || (option.r === person.r && option.c === person.c)) {
        occupied.delete(`${person.r},${person.c}`);
        person.r = option.r;
        person.c = option.c;
        occupied.add(key);
        break;
      }
    }
  });
}

function simulate(dt) {
  time += dt;
  spreadHazard(dt);
  computeDistanceField();
  stepPeople();
}

function draw() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const cw = w / cols;
  const ch = h / rows;

  ctx.fillStyle = "#08121d";
  ctx.fillRect(0, 0, w, h);

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const cell = grid[r][c];
      let color = "#122235";
      if (cell.block) color = "#303846";
      else if (cell.hazard > 0.02) {
        const k = cell.hazard;
        const red = Math.floor(85 + 170 * k);
        const green = Math.floor(120 - 90 * k);
        const blue = Math.floor(110 - 90 * k);
        color = `rgb(${red},${green},${blue})`;
      }

      ctx.fillStyle = color;
      ctx.fillRect(c * cw, r * ch, cw + 1, ch + 1);
    }
  }

  exits.forEach((e) => {
    ctx.fillStyle = "#7dd3ff";
    ctx.fillRect(e.c * cw, e.r * ch, cw + 1, ch + 1);
  });

  people.forEach((p) => {
    if (!p.alive) return;
    ctx.fillStyle = "#79f0c7";
    ctx.fillRect(p.c * cw + cw * 0.22, p.r * ch + ch * 0.22, cw * 0.56, ch * 0.56);
  });
}

function updateStats() {
  const alive = people.filter((p) => p.alive).length;
  const total = Number(populationInput.value);
  const evacRate = (evacuated / Math.max(1, total)) * 100;
  const casualtyRate = (casualties / Math.max(1, total)) * 100;

  const congestionGrid = new Map();
  people.forEach((p) => {
    if (!p.alive) return;
    const key = `${p.r},${p.c}`;
    congestionGrid.set(key, (congestionGrid.get(key) || 0) + 1);
  });
  const maxCongestion = Math.max(0, ...congestionGrid.values());

  statsEl.innerHTML = [
    `<strong>Time:</strong> ${time.toFixed(1)}s`,
    `<strong>Alive:</strong> ${alive} | <strong>Evacuated:</strong> ${evacuated} | <strong>Casualties:</strong> ${casualties}`,
    `<strong>Evacuation Rate:</strong> ${evacRate.toFixed(1)}%`,
    `<strong>Casualty Rate:</strong> ${casualtyRate.toFixed(1)}%`,
    `<strong>Max Congestion Cell:</strong> ${maxCongestion}`
  ].join("<br>");
}

function addHazard() {
  const cell = randomCell();
  if (!grid[cell.r][cell.c].block) {
    grid[cell.r][cell.c].hazard = 1;
  }
}

let last = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000);
  last = ts;

  if (running) simulate(dt);

  draw();
  updateStats();
  requestAnimationFrame(frame);
}

[populationInput, spreadInput, blocksInput, panicInput].forEach((el) => {
  el.addEventListener("input", updateLabels);
});
populationInput.addEventListener("change", createScenario);
blocksInput.addEventListener("change", createScenario);
reseedBtn.addEventListener("click", createScenario);
addHazardBtn.addEventListener("click", addHazard);
pauseBtn.addEventListener("click", () => {
  running = !running;
  pauseBtn.textContent = running ? "Pause" : "Resume";
});

window.addEventListener("resize", () => {
  resize();
  draw();
});

updateLabels();
resize();
createScenario();
requestAnimationFrame((ts) => {
  last = ts;
  requestAnimationFrame(frame);
});
