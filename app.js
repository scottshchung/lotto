"use strict";

const LOTTO = Object.freeze({
  maxNumber: 45,
  pickCount: 6,
  combinations: 8_145_060,
  gamesPerWeek: 100,
  costPerGame: 1_000,
  weeksPerYear: 52,
});

const numberFormatter = new Intl.NumberFormat("ko-KR");
const state = {
  status: "idle",
  selected: new Set(),
  currentWeek: 0,
  winningWeek: 0,
  winningDraw: [],
  winningBonus: 0,
  winningTicketIndex: 0,
  speed: 10_000,
  frameId: null,
  lastFrameTime: 0,
  fractionalWeeks: 0,
  lastDrawTime: 0,
};

const elements = {
  selectionPanel: document.querySelector(".selection-panel"),
  numberGrid: document.getElementById("numberGrid"),
  selectedCount: document.getElementById("selectedCount"),
  selectedBalls: document.getElementById("selectedBalls"),
  selectionMessage: document.getElementById("selectionMessage"),
  clearButton: document.getElementById("clearButton"),
  startButton: document.getElementById("startButton"),
  idleView: document.getElementById("idleView"),
  liveView: document.getElementById("liveView"),
  resultView: document.getElementById("resultView"),
  statusBadge: document.getElementById("statusBadge"),
  statusText: document.getElementById("statusText"),
  currentWeek: document.getElementById("currentWeek"),
  elapsedTime: document.getElementById("elapsedTime"),
  totalGames: document.getElementById("totalGames"),
  totalCost: document.getElementById("totalCost"),
  drawWeekLabel: document.getElementById("drawWeekLabel"),
  matchCount: document.getElementById("matchCount"),
  currentDraw: document.getElementById("currentDraw"),
  speedRange: document.getElementById("speedRange"),
  speedOutput: document.getElementById("speedOutput"),
  pauseButton: document.getElementById("pauseButton"),
  restartButton: document.getElementById("restartButton"),
  resultWeek: document.getElementById("resultWeek"),
  winningTicketIndex: document.getElementById("winningTicketIndex"),
  winningDraw: document.getElementById("winningDraw"),
  resultDuration: document.getElementById("resultDuration"),
  resultGames: document.getElementById("resultGames"),
  resultCost: document.getElementById("resultCost"),
  resultMatches: document.getElementById("resultMatches"),
  againButton: document.getElementById("againButton"),
  editButton: document.getElementById("editButton"),
  announcer: document.getElementById("announcer"),
};

function randomUnit() {
  const values = new Uint32Array(2);
  crypto.getRandomValues(values);
  const high21Bits = values[0] & 0x1fffff;
  const integer53 = high21Bits * 0x100000000 + values[1];
  return integer53 / 0x20000000000000;
}

function randomInteger(maxExclusive) {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError("maxExclusive must be a positive safe integer");
  }

  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const value = new Uint32Array(1);

  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);

  return value[0] % maxExclusive;
}

function sampleGeometric(probability) {
  if (!(probability > 0 && probability <= 1)) {
    throw new RangeError("probability must be greater than 0 and at most 1");
  }

  return Math.floor(Math.log1p(-randomUnit()) / Math.log1p(-probability)) + 1;
}

function generateDraw() {
  const pool = Array.from({ length: LOTTO.maxNumber }, (_, index) => index + 1);

  for (let index = 0; index < LOTTO.pickCount + 1; index += 1) {
    const swapIndex = index + randomInteger(pool.length - index);
    [pool[index], pool[swapIndex]] = [pool[swapIndex], pool[index]];
  }

  return {
    numbers: pool.slice(0, LOTTO.pickCount).sort((a, b) => a - b),
    bonus: pool[LOTTO.pickCount],
  };
}

function getBallClass(number) {
  if (number <= 10) return "ball--yellow";
  if (number <= 20) return "ball--blue";
  if (number <= 30) return "ball--red";
  if (number <= 40) return "ball--gray";
  return "ball--green";
}

function createBall(number, { bonus = false } = {}) {
  const ball = document.createElement("span");
  ball.className = `ball ${getBallClass(number)}${bonus ? " ball--bonus" : ""}`;
  ball.textContent = number;
  ball.setAttribute("aria-label", bonus ? `보너스 번호 ${number}` : `${number}번`);
  return ball;
}

function renderBalls(container, numbers, bonus) {
  container.replaceChildren();
  numbers.forEach((number) => container.append(createBall(number)));
  if (bonus !== undefined && bonus !== null) {
    container.append(createBall(bonus, { bonus: true }));
  }
}

function formatInteger(value) {
  return numberFormatter.format(value);
}

function formatDuration(weeks) {
  if (weeks < LOTTO.weeksPerYear) {
    return `${formatInteger(weeks)}주`;
  }

  const years = weeks / LOTTO.weeksPerYear;
  if (years < 100) {
    return `약 ${years.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}년`;
  }

  return `약 ${formatInteger(Math.round(years))}년`;
}

function totalGamesFor(weeks) {
  return BigInt(weeks) * BigInt(LOTTO.gamesPerWeek);
}

function totalCostFor(weeks) {
  return totalGamesFor(weeks) * BigInt(LOTTO.costPerGame);
}

function countMatches(numbers) {
  return numbers.reduce((count, number) => count + Number(state.selected.has(number)), 0);
}

function updateStatus(status, announcement = "") {
  const labels = {
    idle: "준비 전",
    running: "진행 중",
    paused: "일시정지",
    won: "1등 당첨",
  };

  state.status = status;
  document.documentElement.dataset.state = status;
  elements.statusBadge.className = `status-badge status-badge--${status}`;
  elements.statusText.textContent = labels[status];

  if (announcement) {
    elements.announcer.textContent = "";
    requestAnimationFrame(() => {
      elements.announcer.textContent = announcement;
    });
  }
}

function buildNumberGrid() {
  const fragment = document.createDocumentFragment();

  for (let number = 1; number <= LOTTO.maxNumber; number += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "number-button";
    button.textContent = number;
    button.dataset.number = number;
    button.setAttribute("aria-label", `${number}번 선택`);
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => toggleNumber(number, button));
    fragment.append(button);
  }

  elements.numberGrid.append(fragment);
}

function toggleNumber(number, button) {
  if (state.status !== "idle") return;

  if (state.selected.has(number)) {
    state.selected.delete(number);
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", `${number}번 선택`);
    elements.selectionMessage.textContent = "";
  } else if (state.selected.size < LOTTO.pickCount) {
    state.selected.add(number);
    button.setAttribute("aria-pressed", "true");
    button.setAttribute("aria-label", `${number}번 선택 해제`);
    elements.selectionMessage.textContent = "";
  } else {
    elements.selectionMessage.textContent = "번호는 6개까지만 선택할 수 있어요.";
  }

  updateSelectionUI();
}

function updateSelectionUI() {
  const numbers = [...state.selected].sort((a, b) => a - b);
  elements.selectedCount.textContent = numbers.length;
  elements.clearButton.disabled = numbers.length === 0 || state.status !== "idle";
  elements.startButton.disabled = numbers.length !== LOTTO.pickCount || state.status !== "idle";
  elements.selectedBalls.replaceChildren();

  if (numbers.length === 0) {
    const empty = document.createElement("span");
    empty.className = "empty-selection";
    empty.textContent = "아래에서 번호를 선택해 주세요";
    elements.selectedBalls.append(empty);
  } else {
    numbers.forEach((number) => elements.selectedBalls.append(createBall(number)));
  }
}

function setSelectionLocked(locked) {
  elements.selectionPanel.classList.toggle("is-locked", locked);
  elements.numberGrid.querySelectorAll("button").forEach((button) => {
    button.disabled = locked;
  });
  elements.clearButton.disabled = locked || state.selected.size === 0;
  elements.startButton.disabled = locked || state.selected.size !== LOTTO.pickCount;
}

function showView(view) {
  elements.idleView.hidden = view !== "idle";
  elements.liveView.hidden = view !== "live";
  elements.resultView.hidden = view !== "result";
}

function updateLiveMetrics() {
  const weeks = state.currentWeek;
  elements.currentWeek.textContent = formatInteger(weeks);
  elements.elapsedTime.textContent = `${formatDuration(weeks)} 경과`;
  elements.totalGames.textContent = `${formatInteger(totalGamesFor(weeks))}게임`;
  elements.totalCost.textContent = `${formatInteger(totalCostFor(weeks))}원`;
}

function updateVisibleDraw({ winning = false } = {}) {
  const draw = winning
    ? { numbers: state.winningDraw, bonus: state.winningBonus }
    : generateDraw();
  const matches = countMatches(draw.numbers);

  renderBalls(elements.currentDraw, draw.numbers, draw.bonus);
  elements.drawWeekLabel.textContent = `${formatInteger(state.currentWeek)}주차`;
  elements.matchCount.textContent = `내 번호 ${matches}개 일치`;
}

function startSimulation() {
  if (state.selected.size !== LOTTO.pickCount) {
    elements.selectionMessage.textContent = "시작하려면 번호 6개를 모두 선택해 주세요.";
    return;
  }

  cancelAnimationFrame(state.frameId);
  const probabilityPerWeek = LOTTO.gamesPerWeek / LOTTO.combinations;
  const finalDraw = generateDraw();

  state.currentWeek = 0;
  state.winningWeek = sampleGeometric(probabilityPerWeek);
  state.winningDraw = finalDraw.numbers;
  state.winningBonus = finalDraw.bonus;
  state.winningTicketIndex = randomInteger(LOTTO.gamesPerWeek) + 1;
  state.frameId = null;
  state.lastFrameTime = 0;
  state.fractionalWeeks = 0;
  state.lastDrawTime = 0;

  setSelectionLocked(true);
  showView("live");
  updateStatus("running", "시뮬레이션을 시작합니다.");
  updateLiveMetrics();
  updateVisibleDraw();
  elements.pauseButton.textContent = "일시정지";
  state.frameId = requestAnimationFrame(runFrame);
}

function runFrame(timestamp) {
  if (state.status !== "running") return;

  if (state.lastFrameTime === 0) {
    state.lastFrameTime = timestamp;
  }

  const elapsedSeconds = Math.min((timestamp - state.lastFrameTime) / 1000, 0.25);
  state.lastFrameTime = timestamp;
  const preciseAdvance = elapsedSeconds * state.speed + state.fractionalWeeks;
  const wholeWeeks = Math.floor(preciseAdvance);
  state.fractionalWeeks = preciseAdvance - wholeWeeks;

  if (wholeWeeks > 0) {
    state.currentWeek = Math.min(state.currentWeek + wholeWeeks, state.winningWeek);
    updateLiveMetrics();
  }

  if (timestamp - state.lastDrawTime >= 180 || state.currentWeek === state.winningWeek) {
    state.lastDrawTime = timestamp;
    updateVisibleDraw({ winning: state.currentWeek === state.winningWeek });
  }

  if (state.currentWeek >= state.winningWeek) {
    finishSimulation();
    return;
  }

  state.frameId = requestAnimationFrame(runFrame);
}

function finishSimulation() {
  state.currentWeek = state.winningWeek;
  state.frameId = null;
  updateLiveMetrics();
  updateStatus("won", `${formatInteger(state.winningWeek)}주 만에 1등에 당첨되었습니다.`);
  renderResult();
  showView("result");
}

function renderResult() {
  const matches = countMatches(state.winningDraw);
  elements.resultWeek.textContent = formatInteger(state.winningWeek);
  elements.winningTicketIndex.textContent = `#${String(state.winningTicketIndex).padStart(2, "0")}`;
  renderBalls(elements.winningDraw, state.winningDraw);
  elements.resultDuration.textContent = formatDuration(state.winningWeek);
  elements.resultGames.textContent = `${formatInteger(totalGamesFor(state.winningWeek))}게임`;
  elements.resultCost.textContent = `${formatInteger(totalCostFor(state.winningWeek))}원`;
  elements.resultMatches.textContent = `${matches}개`;
}

function togglePause() {
  if (state.status === "running") {
    cancelAnimationFrame(state.frameId);
    state.frameId = null;
    elements.pauseButton.textContent = "계속 진행";
    updateStatus("paused", `${formatInteger(state.currentWeek)}주차에서 일시정지했습니다.`);
    return;
  }

  if (state.status === "paused") {
    state.lastFrameTime = 0;
    elements.pauseButton.textContent = "일시정지";
    updateStatus("running", "시뮬레이션을 계속 진행합니다.");
    state.frameId = requestAnimationFrame(runFrame);
  }
}

function resetToSelection({ clearNumbers = false } = {}) {
  cancelAnimationFrame(state.frameId);
  state.frameId = null;
  state.currentWeek = 0;
  state.winningWeek = 0;
  state.lastFrameTime = 0;
  state.fractionalWeeks = 0;
  state.lastDrawTime = 0;

  if (clearNumbers) {
    state.selected.clear();
    elements.numberGrid.querySelectorAll("button").forEach((button) => {
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `${button.dataset.number}번 선택`);
    });
  }

  setSelectionLocked(false);
  updateStatus("idle", "번호를 다시 선택할 수 있습니다.");
  showView("idle");
  elements.selectionMessage.textContent = "";
  updateSelectionUI();
}

function clearSelection() {
  if (state.status !== "idle") return;
  state.selected.clear();
  elements.numberGrid.querySelectorAll("button").forEach((button) => {
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", `${button.dataset.number}번 선택`);
  });
  elements.selectionMessage.textContent = "";
  updateSelectionUI();
}

function updateSpeed() {
  const exponent = Number(elements.speedRange.value);
  state.speed = Math.round(10 ** exponent);
  elements.speedOutput.value = `${formatInteger(state.speed)}주 / 초`;
  elements.speedOutput.textContent = elements.speedOutput.value;
  const progress = ((exponent - Number(elements.speedRange.min)) /
    (Number(elements.speedRange.max) - Number(elements.speedRange.min))) * 100;
  elements.speedRange.style.setProperty("--range-progress", `${progress}%`);
}

elements.clearButton.addEventListener("click", clearSelection);
elements.startButton.addEventListener("click", startSimulation);
elements.pauseButton.addEventListener("click", togglePause);
elements.restartButton.addEventListener("click", startSimulation);
elements.againButton.addEventListener("click", startSimulation);
elements.editButton.addEventListener("click", () => resetToSelection());
elements.speedRange.addEventListener("input", updateSpeed);

buildNumberGrid();
updateSelectionUI();
updateSpeed();
updateStatus("idle");
