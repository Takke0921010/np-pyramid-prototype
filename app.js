"use strict";

const STAGES = 8;
const DEG_START = 2;
const PLAYERS = 4;
const HAND_SIZE = 10;
const HUMAN_PLAYER_ID = 0;
const DEFAULT_HOLD_PENALTY = 3;
const ROT_SHARED_PENALTY = 1;
const ROT_SELF_PENALTY = 2;

const COLORS = [
  {
    id: "green",
    label: "森",
    species: "スギ",
    glyph: "森",
    description: "ねっこで土をしっかりつかんで、土砂崩れをふせぐよ！",
  },
  {
    id: "blue",
    label: "川",
    species: "アユ",
    glyph: "川",
    description: "きれいな川にしか住めないよ。川の水のよさのものさし！",
  },
  {
    id: "yellow",
    label: "土壌",
    species: "ミミズ",
    glyph: "土",
    description: "土をふかふかにして、野菜が育つ土台をつくるよ！",
  },
  {
    id: "red",
    label: "食べ物",
    species: "イネ",
    glyph: "食",
    description: "日本人の主食！田んぼは生き物たちの住まいにもなるよ。",
  },
  {
    id: "purple",
    label: "エネルギー",
    species: "タンポポ",
    glyph: "光",
    description: "太陽の光でぐんぐん育って、虫に花粉を運んでもらうよ！",
  },
];

const ADJACENT = {
  green: ["blue", "yellow"],
  blue: ["green", "purple"],
  yellow: ["green", "red"],
  red: ["yellow", "purple"],
  purple: ["blue", "red"],
};

const NATURE_COUNTS = {
  green: 8,
  blue: 7,
  yellow: 7,
  red: 7,
  purple: 7,
};

const NP_TYPES = {
  planting: {
    label: "植林",
    short: "植林",
    color: "green",
    target: "green",
    glyph: "NP",
    effect: "森カードの腐敗を直すよ！",
    placement: "緑カードとしても置けるよ。",
  },
  water: {
    label: "水質改善",
    short: "水質",
    color: "blue",
    target: "blue",
    glyph: "NP",
    effect: "川カードの腐敗を直すよ！",
    placement: "青カードとしても置けるよ。",
  },
  soil: {
    label: "土壌再生",
    short: "土壌",
    color: "yellow",
    target: "yellow",
    glyph: "NP",
    effect: "土壌カードの腐敗を直すよ！",
    placement: "黄カードとしても置けるよ。",
  },
  food: {
    label: "食料支援",
    short: "食料",
    color: "red",
    target: "red",
    glyph: "NP",
    effect: "食べ物カードの腐敗を直すよ！",
    placement: "赤カードとしても置けるよ。",
  },
  energy: {
    label: "エネルギー転換",
    short: "転換",
    color: "purple",
    target: "purple",
    glyph: "NP",
    effect: "エネルギーカードの腐敗を直すよ！",
    placement: "紫カードとしても置けるよ。",
  },
};

const NP_COUNTS = {
  planting: 4,
  water: 4,
  soil: 4,
  food: 4,
  energy: 4,
};

const COLOR_MAP = Object.fromEntries(COLORS.map((color) => [color.id, color]));
const app = document.querySelector("#app");
const CPU_THINK_MS = 3000;

let state = null;
let ui = defaultUi();
let cpuTurnTimerId = null;

function defaultUi() {
  return {
    selectedCardId: null,
    mode: "select",
    pendingNpId: null,
    pendingColor: null,
    resultOpen: false,
    welcomeOpen: true,
    cpuThinkingPlayerId: null,
  };
}

function hashSeed(seed) {
  let h = 2166136261;
  const input = String(seed || "nature-positive");
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  function rng() {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  rng.getState = () => a;
  rng.setState = (s) => { a = s >>> 0; };
  return rng;
}

function shuffle(items, rng) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function randomSeedToken() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let token = "";
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(8);
    globalThis.crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      token += chars[byte % chars.length];
    }
    return token;
  }
  for (let i = 0; i < 8; i += 1) {
    token += chars[Math.floor(Math.random() * chars.length)];
  }
  return token;
}

function makeRandomSeed(prefix = "np") {
  return `${prefix}-${Date.now()}-${randomSeedToken()}`;
}

function newId(prefix, index) {
  return `${prefix}-${String(index).padStart(2, "0")}`;
}

function createPyramid(bottom) {
  const rows = [bottom];
  for (let size = STAGES - 1; size >= 1; size -= 1) {
    rows.push(Array.from({ length: size }, () => null));
  }
  return rows;
}

function createDeck() {
  const cards = {};
  const natureDeck = [];
  let idCount = 1;

  for (const color of COLORS) {
    for (let i = 0; i < NATURE_COUNTS[color.id]; i += 1) {
      const id = newId("nature", idCount);
      cards[id] = {
        id,
        kind: "nature",
        color: color.id,
        state: "normal",
        initialCorruption: false,
        owner: null,
        dumpedBy: null,
        cleanedBy: null,
        canceledBy: null,
      };
      natureDeck.push(id);
      idCount += 1;
    }
  }

  const npDeck = [];
  let npCount = 1;
  for (const [type, count] of Object.entries(NP_COUNTS)) {
    for (let i = 0; i < count; i += 1) {
      const id = newId("np", npCount);
      cards[id] = {
        id,
        kind: "np",
        npType: type,
        color: NP_TYPES[type].color,
        state: "normal",
        initialCorruption: false,
        owner: null,
        dumpedBy: null,
        cleanedBy: null,
        canceledBy: null,
      };
      npDeck.push(id);
      npCount += 1;
    }
  }

  const rotDeck = [];
  for (let i = 1; i <= 3; i += 1) {
    const id = newId("rot", i);
      cards[id] = {
        id,
        kind: "rot",
        color: null,
        state: "normal",
        initialCorruption: false,
        owner: null,
        dumpedBy: null,
        cleanedBy: null,
        canceledBy: null,
      };
    rotDeck.push(id);
  }

  return { cards, natureDeck, npDeck, rotDeck };
}

function buildBottomRow(natureDeck, cards, rng) {
  const byColor = new Map(COLORS.map((color) => [color.id, []]));
  for (const id of natureDeck) {
    byColor.get(cards[id].color).push(id);
  }

  // 各色からランダムに1枚ずつ選び「腐敗禁止枠」とする
  const required = [];
  const remaining = [];
  for (const color of COLORS) {
    const pool = shuffle(byColor.get(color.id), rng);
    if (!pool.length) continue;
    required.push(pool[0]);
    remaining.push(...pool.slice(1));
  }

  if (required.length < COLORS.length) {
    throw new Error("Bottom row must contain at least one card of every color.");
  }

  // 残りからランダムに (STAGES - COLORS.length) 枚を追加枠として選ぶ
  const shuffledRemaining = shuffle(remaining, rng);
  const extras = shuffledRemaining.slice(0, STAGES - COLORS.length);

  // 全8枚をランダムに並べ、どれが「腐敗禁止枠」かを返す
  const allCards = shuffle([...required, ...extras], rng);
  const requiredIds = new Set(required);
  return { ids: allCards, requiredIds };
}

function startGame(options = {}) {
  const seedInput = document.querySelector("#seed-input");
  const holdInput = document.querySelector("#hold-input");
  const seed =
    options.seed ||
    seedInput?.value.trim() ||
    makeRandomSeed("np");
  const holdPenalty = Number(options.holdPenalty ?? holdInput?.value ?? DEFAULT_HOLD_PENALTY);
  const rng = mulberry32(hashSeed(seed));
  const { cards, natureDeck, npDeck, rotDeck } = createDeck();

  const { ids: bottomIds, requiredIds } = buildBottomRow(natureDeck, cards, rng);
  const remainingNature = natureDeck.filter((id) => !bottomIds.includes(id));
  // 腐敗候補は「各色1枚の必須枠」以外のスロットのみ
  const corruptionCandidates = bottomIds
    .map((id, index) => (requiredIds.has(id) ? null : index))
    .filter((v) => v !== null);
  const corruptedPositions = new Set(shuffle(corruptionCandidates, rng).slice(0, 2));

  const bottom = bottomIds.map((id, index) => {
    cards[id].state = corruptedPositions.has(index) ? "corrupted" : "normal";
    cards[id].initialCorruption = corruptedPositions.has(index);
    cards[id].owner = null;
    return id;
  });

  const restDeck = shuffle([...remainingNature, ...npDeck, ...rotDeck], rng);
  const handSize = HAND_SIZE;
  const players = Array.from({ length: PLAYERS }, (_, index) => {
    const hand = restDeck.slice(index * handSize, (index + 1) * handSize);
    hand.forEach((id) => {
      cards[id].owner = index;
    });
    return {
      id: index,
      name: `P${index + 1}`,
      hand,
      eliminated: false,
      eliminatedAtTurn: null,
      npStats: { recover: 0 },
      rotStats: { dump: 0, hold: 0 },
    };
  });
  const startingPlayerId = Math.floor(rng() * PLAYERS);

  state = {
    config: {
      seed,
      holdPenalty,
      rotSharedPenalty: ROT_SHARED_PENALTY,
      rotSelfPenalty: ROT_SELF_PENALTY,
    },
    cpuRng: mulberry32(hashSeed(`${seed}-cpu`)),
    cards,
    players,
    pyramid: createPyramid(bottom),
    unusedCardIds: restDeck.slice(handSize * PLAYERS),
    activePlayerId: startingPlayerId,
    turn: 1,
    noProgressTurns: 0,
    log: [
      {
        text: "ゲーム開始。下段8枚のうち2枚が腐敗しています。",
        turn: 0,
      },
    ],
    history: [],
    bonusPlacementOnly: false,
    gameOver: false,
    endReason: null,
  };

  ensureBuildRow();
  ui = defaultUi();
  clearCpuTurnTimer();
  ui.welcomeOpen = false;
  checkBoardGameOver();
  resolveTurnStart();
  render();
}

function snapshot() {
  return JSON.stringify({
    config: state.config,
    cards: state.cards,
    players: state.players,
    pyramid: state.pyramid,
    unusedCardIds: state.unusedCardIds,
    activePlayerId: state.activePlayerId,
    turn: state.turn,
    noProgressTurns: state.noProgressTurns,
    log: state.log,
    bonusPlacementOnly: state.bonusPlacementOnly,
    gameOver: state.gameOver,
    endReason: state.endReason,
    cpuRngState: state.cpuRng.getState(),
  });
}

function restoreSnapshot(raw) {
  const restored = JSON.parse(raw);
  state = { ...restored, history: state.history.slice(0, -1) };
  state.cpuRng = mulberry32(hashSeed(`${state.config.seed}-cpu`));
  if (typeof restored.cpuRngState === "number") {
    state.cpuRng.setState(restored.cpuRngState);
  }
  ui.selectedCardId = null;
  ui.mode = "select";
  ui.pendingNpId = null;
  ui.pendingColor = null;
  ui.resultOpen = state.gameOver;
  clearCpuTurnTimer();
  render();
  resolveTurnStart();
}

function pushHistory() {
  state.history.push(snapshot());
  if (state.history.length > 80) {
    state.history.shift();
  }
}

function undo() {
  if (!state || state.history.length === 0) return;
  restoreSnapshot(state.history[state.history.length - 1]);
}

function ensureBuildRow() {
  return;
}

function trimEmptyTopRows() {
  return;
}

function activePlayer() {
  return state.players[state.activePlayerId];
}

function isCpuPlayer(playerId) {
  return playerId !== HUMAN_PLAYER_ID;
}

function clearCpuTurnTimer() {
  if (cpuTurnTimerId !== null) {
    clearTimeout(cpuTurnTimerId);
    cpuTurnTimerId = null;
  }
  ui.cpuThinkingPlayerId = null;
}

function scheduleCpuTurn() {
  clearCpuTurnTimer();
  if (!state || state.gameOver) return;
  const player = activePlayer();
  if (!player || !isCpuPlayer(player.id)) return;
  ui.cpuThinkingPlayerId = player.id;
  render();
  cpuTurnTimerId = setTimeout(() => {
    cpuTurnTimerId = null;
    if (!state || state.gameOver) {
      ui.cpuThinkingPlayerId = null;
      render();
      return;
    }
    const active = activePlayer();
    if (!active || !isCpuPlayer(active.id) || active.id !== player.id || state.bonusPlacementOnly) {
      ui.cpuThinkingPlayerId = null;
      render();
      return;
    }
    ui.cpuThinkingPlayerId = null;
    runCpuTurn();
  }, CPU_THINK_MS);
}

function livingPlayers() {
  return state.players.filter((player) => !player.eliminated);
}

function nextLivingPlayerIndex(fromIndex) {
  for (let offset = 1; offset <= PLAYERS; offset += 1) {
    const index = (fromIndex + offset) % PLAYERS;
    if (!state.players[index].eliminated) return index;
  }
  return fromIndex;
}

function currentRowIndex() {
  for (let row = state.pyramid.length - 1; row >= 1; row -= 1) {
    if (state.pyramid[row].some(Boolean)) return row;
    if (availableSlots().some((slot) => slot.row === row)) return row;
  }
  return 0;
}

function currentSupportRowIndex() {
  return Math.max(0, currentRowIndex() - 1);
}

function allBoardCardIds() {
  return state.pyramid.flat().filter(Boolean);
}

function cardAllowedColors(card) {
  if (!card || card.state === "corrupted") return new Set();
  if (!card.color) return new Set();
  return new Set([card.color]);
}

function slotAllowedColors(row, col) {
  if (row === 0) return new Set();
  const support = state.pyramid[row - 1];
  const left = state.cards[support[col]];
  const right = state.cards[support[col + 1]];
  return new Set([...cardAllowedColors(left), ...cardAllowedColors(right)]);
}

function availableSlots() {
  const slots = [];
  for (let row = 1; row < state.pyramid.length; row += 1) {
    for (let col = 0; col < state.pyramid[row].length; col += 1) {
      if (state.pyramid[row][col]) continue;
      if (!state.pyramid[row - 1][col] || !state.pyramid[row - 1][col + 1]) continue;
      slots.push({ row, col, cardId: null });
    }
  }
  return slots;
}

function legalSlotsForColor(color) {
  return availableSlots().filter((slot) => slotAllowedColors(slot.row, slot.col).has(color));
}

function singleLegalSlotForColor(color) {
  const slots = legalSlotsForColor(color);
  return slots.length === 1 ? slots[0] : null;
}

function physicalSlots() {
  return availableSlots();
}

function currentSupportCardIds() {
  const supportIndex = currentSupportRowIndex();
  return state.pyramid[supportIndex].filter(Boolean);
}

function recoverableTargetsForNp(npCard) {
  if (!npCard || npCard.kind !== "np") return [];
  return allBoardCardIds().filter((cardId) => state.cards[cardId].state === "corrupted");
}

function boardPosition(cardId) {
  for (let row = 0; row < state.pyramid.length; row += 1) {
    const col = state.pyramid[row].indexOf(cardId);
    if (col >= 0) return { row, col };
  }
  return null;
}

function canPlaceCard(card) {
  if (!card || card.kind === "rot") return false;
  return legalSlotsForColor(card.color).length > 0;
}

function canAnyAction(playerId = state.activePlayerId, placementOnly = false) {
  const player = state.players[playerId];
  for (const cardId of player.hand) {
    const card = state.cards[cardId];
    if (card.kind !== "rot" && canPlaceCard(card)) return true;
    if (!placementOnly && card.kind === "np" && recoverableTargetsForNp(card).length > 0) return true;
    if (!placementOnly && card.kind === "rot" && physicalSlots().length > 0) return true;
  }
  return false;
}

function canAnyTurnAction(playerId = state.activePlayerId) {
  const player = state.players[playerId];
  if (canAnyAction(playerId)) return true;
  return player.hand.some((cardId) => state.cards[cardId].kind === "rot");
}

function canAnyBoardAction(playerId = state.activePlayerId, placementOnly = false) {
  const player = state.players[playerId];
  for (const cardId of player.hand) {
    const card = state.cards[cardId];
    if (card.kind !== "rot" && canPlaceCard(card)) return true;
    if (!placementOnly && card.kind === "np" && recoverableTargetsForNp(card).length > 0) return true;
    if (!placementOnly && card.kind === "rot" && physicalSlots().length > 0) return true;
  }
  return false;
}

function selectCard(cardId) {
  if (state.gameOver) return;
  const card = state.cards[cardId];
  if (!activePlayer().hand.includes(cardId)) return;
  ui.selectedCardId = cardId;
  ui.pendingNpId = null;
  ui.pendingColor = null;
  if (card.kind === "rot") {
    ui.mode = state.bonusPlacementOnly ? "rotBlockedAfterBonus" : "rotChoice";
  } else if (card.kind === "np") {
    const canPlace = legalSlotsForColor(card.color).length > 0;
    const canRecover = recoverableTargetsForNp(card).length > 0;
    if (!canPlace && canRecover) {
      ui.mode = "cleanCorruption";
    } else {
      ui.mode = "place";
    }
  } else {
    ui.mode = "place";
  }
  render();
}

function setMode(mode) {
  ui.mode = mode;
  ui.pendingNpId = null;
  ui.pendingColor = null;
  render();
}

function removeFromHand(player, cardId) {
  const index = player.hand.indexOf(cardId);
  if (index >= 0) player.hand.splice(index, 1);
}

function addLog(text) {
  state.log.unshift({ turn: state.turn, text });
}

function placeSelectedCard(row, col) {
  const cardId = ui.selectedCardId;
  const card = state.cards[cardId];
  if (!card || card.kind === "rot") return;
  if (!legalSlotsForColor(card.color).some((slot) => slot.row === row && slot.col === col)) return;
  pushHistory();
  const player = activePlayer();
  removeFromHand(player, cardId);
  card.owner = player.id;
  state.pyramid[row][col] = cardId;
  addLog(`${player.name}：${cardTitle(card)}を置きました。`);
  clearSelection();
  finishProgressAction();
}

function cleanCorruptionCard(targetId) {
  const npId = ui.selectedCardId;
  const npCard = state.cards[npId];
  const target = state.cards[targetId];
  if (!recoverableTargetsForNp(npCard).includes(targetId)) return;
  pushHistory();
  const player = activePlayer();
  removeFromHand(player, npId);
  const pos = boardPosition(targetId);
  if (!pos) return;
  state.pyramid[pos.row][pos.col] = npId;
  npCard.owner = player.id;
  npCard.cleanedBy = player.id;
  npCard.canceledBy = player.id;
  npCard.state = "normal";
  target.state = "removed";
  player.npStats.recover += 1;
  addLog(`${player.name}：腐敗カードを${NP_TYPES[npCard.npType].label}で解除しました。NPカードはその場に残ります。続けて1枚置けます。`);
  if (checkHandCompletion()) {
    clearSelection();
    render();
    return;
  }
  state.bonusPlacementOnly = true;
  clearSelection();
  state.noProgressTurns = 0;
  if (isCpuPlayer(player.id)) {
    runCpuBonusTurn();
    return;
  }
  render();
}

function dumpSelectedRot(row, col, skipConfirm = false) {
  const rotId = ui.selectedCardId;
  if (!physicalSlots().some((slot) => slot.row === row && slot.col === col)) return;
  const player = activePlayer();
  if (!skipConfirm) {
    const ok = window.confirm(
      `${player.name}が腐敗を捨てます。\n今は失点しませんが、盤面に残ると終了時に全員が${state.config.rotSharedPenalty}点の負担を受けます。`
    );
    if (!ok) return;
  }
  pushHistory();
  const rotCard = state.cards[rotId];
  removeFromHand(player, rotId);
  rotCard.state = "corrupted";
  rotCard.color = null;
  rotCard.owner = player.id;
  rotCard.dumpedBy = player.id;
  state.pyramid[row][col] = rotId;
  player.rotStats.dump += 1;
  addLog(`${player.name}：腐敗カードを捨てました。みんなに負担が広がります。`);
  clearSelection();
  finishProgressAction();
}

function holdSelectedRot() {
  const rotId = ui.selectedCardId;
  if (!rotId) return;
  pushHistory();
  const player = activePlayer();
  player.rotStats.hold += 1;
  addLog(`${player.name}：腐敗カードを持ち越しました。終了時に重い失点になります。`);
  clearSelection();
  checkBoardGameOver();
  if (!canAnyBoardAction(player.id)) {
    eliminateActivePlayer("持ち越したあとに置けるカードがなく、脱落しました。");
    resolveTurnStart();
  } else {
    endTurn(false);
  }
}

function finishProgressAction() {
  if (checkHandCompletion()) {
    render();
    return;
  }
  state.bonusPlacementOnly = false;
  state.noProgressTurns = 0;
  ensureBuildRow();
  checkBoardGameOver();
  checkGameOver();
  if (!state.gameOver) {
    nextTurn();
    resolveTurnStart();
  } else {
    ui.resultOpen = true;
  }
  render();
}

function endTurn(progress) {
  clearSelection();
  if (progress) {
    state.noProgressTurns = 0;
  } else {
    state.noProgressTurns += 1;
  }
  state.bonusPlacementOnly = false;
  checkBoardGameOver();
  checkGameOver();
  if (state.gameOver) {
    ui.resultOpen = true;
    render();
    return;
  }
  if (!progress && !canAnyBoardAction(state.activePlayerId)) {
    eliminateActivePlayer("置けるカードがなく、脱落しました。");
  }
  if (livingPlayers().length === 0) {
    state.gameOver = true;
    state.endReason = "stuck";
    ui.resultOpen = true;
    render();
    return;
  }
  nextTurn();
  resolveTurnStart();
  render();
}

function skipTurn() {
  if (canAnyTurnAction(state.activePlayerId)) return;
  pushHistory();
  eliminateActivePlayer("行動できず、脱落しました。");
  resolveTurnStart();
}

function nextTurn() {
  state.activePlayerId = nextLivingPlayerIndex(state.activePlayerId);
  state.turn += 1;
}

function checkBoardGameOver() {
  if (state.gameOver) return;
  const anyAction = livingPlayers().some((player) => canAnyTurnAction(player.id));
  if (anyAction) return;
  state.gameOver = true;
  state.endReason = "stuck";
  ui.resultOpen = true;
  clearCpuTurnTimer();
  addLog("全員がカードを出せなくなったため、ゲームを終了しました。");
}

function eliminateActivePlayer(reason) {
  const player = activePlayer();
  if (!player || player.eliminated) return;
  player.eliminated = true;
  player.eliminatedAtTurn = state.turn;
  addLog(`${player.name}：${reason}`);
}

function checkHandCompletion() {
  if (state.gameOver) return false;
  const finishedPlayer = state.players.find((player) => player.hand.length === 0);
  if (!finishedPlayer) return false;
  state.gameOver = true;
  state.endReason = "completed-hand";
  ui.resultOpen = true;
  clearCpuTurnTimer();
  addLog(`${finishedPlayer.name}が手札を出し切ったため、ゲームを終了しました。`);
  return true;
}

function chooseCpuPlacement(player) {
  let best = null;
  let bestSlotCount = Infinity;
  for (const cardId of player.hand) {
    const card = state.cards[cardId];
    if (card.kind === "rot") continue;
    const slots = legalSlotsForColor(card.color);
    if (slots.length === 0) continue;
    if (slots.length < bestSlotCount) {
      bestSlotCount = slots.length;
      const slot = singleLegalSlotForColor(card.color) || slots[0];
      best = { cardId, slot };
    }
  }
  return best;
}

function chooseCpuRecovery(player) {
  for (const cardId of player.hand) {
    const card = state.cards[cardId];
    if (card.kind !== "np") continue;
    const target = recoverableTargetsForNp(card)[0];
    if (target) return { cardId, target };
  }
  return null;
}

function chooseCpuDump(player) {
  for (const cardId of player.hand) {
    const card = state.cards[cardId];
    if (card.kind !== "rot") continue;
    const slots = physicalSlots();
    if (slots.length === 0) continue;
    const slot = slots.slice().sort((a, b) => a.row - b.row)[0];
    return { cardId, slot };
  }
  return null;
}

function runCpuBonusTurn() {
  if (state.gameOver) return;
  const player = activePlayer();
  if (!isCpuPlayer(player.id) || !state.bonusPlacementOnly) return;
  const placement = chooseCpuPlacement(player);
  if (placement) {
    selectCard(placement.cardId);
    placeSelectedCard(placement.slot.row, placement.slot.col);
    return;
  }
  endTurn(false);
}

function runCpuTurn() {
  if (state.gameOver) return;
  const player = activePlayer();
  if (!isCpuPlayer(player.id) || state.bonusPlacementOnly) return;

  const recovery = chooseCpuRecovery(player);
  const placement = chooseCpuPlacement(player);

  // NP解除は常に配置より優先する。理由：
  // ・NPカードはどちらの場合も盤面に残る（配置コストは同じ）
  // ・解除は盤面腐敗を取り除き共同ペナルティを下げる（盤面全体の恩恵）
  // ・解除はボーナスターンを得られる
  // ・解除は個人に +1点ボーナスが付く
  if (recovery) {
    selectCard(recovery.cardId);
    setMode("cleanCorruption");
    cleanCorruptionCard(recovery.target);
    return;
  }

  if (placement) {
    selectCard(placement.cardId);
    placeSelectedCard(placement.slot.row, placement.slot.col);
    return;
  }

  const dump = chooseCpuDump(player);
  if (dump) {
    selectCard(dump.cardId);
    setMode("dumpRot");
    dumpSelectedRot(dump.slot.row, dump.slot.col, true);
    return;
  }

  const rotId = player.hand.find((cardId) => state.cards[cardId].kind === "rot");
  if (rotId) {
    selectCard(rotId);
    holdSelectedRot();
    return;
  }

  eliminateActivePlayer("行動できず、脱落しました。");
  resolveTurnStart();
}

function resolveTurnStart() {
  if (state.gameOver) {
    clearCpuTurnTimer();
    return;
  }
  let checked = 0;
  while (!state.gameOver && checked < PLAYERS) {
    const player = activePlayer();
    if (player.eliminated) {
      state.activePlayerId = nextLivingPlayerIndex(state.activePlayerId);
      checked += 1;
      continue;
    }
    if (!canAnyTurnAction(player.id)) {
      eliminateActivePlayer("行動できず、脱落しました。");
      const livingCount = livingPlayers().length;
      if (livingCount === 0) {
        state.gameOver = true;
        state.endReason = "stuck";
        ui.resultOpen = true;
        clearCpuTurnTimer();
        return;
      }
      state.activePlayerId = nextLivingPlayerIndex(state.activePlayerId);
      state.turn += 1;
      state.noProgressTurns = 0;
      checked += 1;
      continue;
    }
    if (isCpuPlayer(player.id)) {
      scheduleCpuTurn();
      return;
    }
    clearCpuTurnTimer();
    return;
  }
  if (!state.gameOver && livingPlayers().length === 0) {
    state.gameOver = true;
    state.endReason = "stuck";
    ui.resultOpen = true;
    clearCpuTurnTimer();
  }
}

function checkGameOver() {
  const topRow = state.pyramid[STAGES - 1];
  if (topRow && topRow[0]) {
    state.gameOver = true;
    state.endReason = "completed";
    clearCpuTurnTimer();
  }
  if (state.noProgressTurns >= PLAYERS) {
    state.gameOver = true;
    state.endReason = "stuck";
    clearCpuTurnTimer();
  }
}

function clearSelection() {
  ui.selectedCardId = null;
  ui.mode = "select";
  ui.pendingNpId = null;
  ui.pendingColor = null;
}

function bestColorForCurrentBoard() {
  const counts = Object.fromEntries(COLORS.map((color) => [color.id, 0]));
  for (const slot of availableSlots()) {
    for (const color of slotAllowedColors(slot.row, slot.col)) {
      counts[color] += 1;
    }
  }
  return COLORS.slice().sort((a, b) => counts[b.id] - counts[a.id])[0].id;
}

function scoreBreakdown() {
  const rows = state.players.map((player) => ({
    player,
    leftover: 0,
    heldRot: 0,
    shared: 0,
    dumpSelf: 0,
    dumpedRot: 0,
    corrupted: 0,
    total: 0,
  }));

  for (const player of state.players) {
    for (const cardId of player.hand) {
      const card = state.cards[cardId];
      const row = rows[player.id];
      if (card.kind === "rot") row.heldRot += state.config.holdPenalty;
      else row.leftover += 1;
    }
  }

  for (const card of Object.values(state.cards)) {
    if (card.kind === "rot" && card.dumpedBy !== null) {
      rows[card.dumpedBy].dumpSelf += state.config.rotSelfPenalty;
      rows[card.dumpedBy].dumpedRot += 1;
      rows.forEach((row) => {
        row.shared += state.config.rotSharedPenalty;
      });
      continue;
    }
    if (card.kind === "nature" && card.state === "corrupted" && !card.initialCorruption) {
      rows.forEach((row) => {
        row.corrupted += 1;
      });
    }
  }

  rows.forEach((row) => {
    row.total = row.leftover + row.heldRot + row.shared + row.dumpSelf + row.corrupted;
  });
  return rows;
}

function handRankingRows() {
  const baseRows = scoreBreakdown();
  const rows = state.players.map((player) => ({
    player,
    handRemaining: player.hand.length,
    handPoints: baseRows[player.id].total,
    corruptionPenalty: baseRows[player.id].total - player.hand.length,
    recoverCount: player.npStats.recover,
    dumpedRot: baseRows[player.id].dumpedRot,
    boardPenalty: baseRows[player.id].shared + baseRows[player.id].corrupted,
    total: baseRows[player.id].total,
    rank: 0,
  }));

  rows.sort((a, b) => a.handRemaining - b.handRemaining || a.total - b.total || a.player.id - b.player.id);

  let rank = 0;
  let previous = null;
  rows.forEach((row, index) => {
    const sameAsPrevious =
      previous &&
      row.handRemaining === previous.handRemaining &&
      row.total === previous.total;
    if (!sameAsPrevious) rank = index + 1;
    row.rank = rank;
    previous = row;
  });

  return rows;
}

function humanScoreBreakdown() {
  if (!state) return { remaining: 0, corruptionPenalty: 0, total: 0 };
  const row = scoreBreakdown()[HUMAN_PLAYER_ID];
  const remaining = state.players[HUMAN_PLAYER_ID].hand.length;
  const corruptionPenalty = row.shared + row.dumpSelf + row.corrupted;
  return {
    remaining,
    corruptionPenalty,
    total: remaining + corruptionPenalty,
  };
}

function countBoardCorrupted() {
  return allBoardCardIds().filter((id) => state.cards[id].state === "corrupted").length;
}

function countNpUses() {
  return Object.values(state.cards).filter((card) => card.cleanedBy !== null || card.canceledBy !== null).length;
}

const COLOR_BADGES = {
  green: "緑",
  blue: "青",
  yellow: "黄",
  red: "赤",
  purple: "紫",
};

function cardColorClass(card) {
  if (card.state === "corrupted") return "rot";
  if (card.kind === "rot" && !card.color) return "rot";
  return card.color || "rot";
}

function cardThemeClass(card) {
  if (card.state === "corrupted" || card.kind === "rot") return "theme-rot";
  return `theme-${card.color || "rot"}`;
}

function cardCategory(card) {
  if (card.state === "corrupted" || card.kind === "rot") return "腐敗";
  if (card.kind === "np") return "NP";
  if (card.kind === "nature") return COLOR_MAP[card.color].label;
  return "腐敗";
}

function cardBadge(card) {
  if (card.state === "corrupted" || card.kind === "rot") return "腐敗中";
  if (card.kind === "np") return COLOR_BADGES[card.color];
  return `×${NATURE_COUNTS[card.color]}`;
}

function cardTitle(card) {
  if (card.state === "corrupted" || card.kind === "rot") {
    return "腐敗カード";
  }
  if (card.kind === "nature") {
    return COLOR_MAP[card.color].species;
  }
  if (card.kind === "np") {
    return NP_TYPES[card.npType].label;
  }
  return "";
}

function cardDescription(card) {
  if (card.state === "corrupted" || card.kind === "rot") {
    return "自然のつながりを弱らせるカード。置くとみんなの負担になるよ。";
  }
  if (card.kind === "nature") {
    return COLOR_MAP[card.color].description;
  }
  if (card.kind === "np") return NP_TYPES[card.npType].effect;
  return "自然のつながりを弱らせるカード。置くとみんなの負担になるよ。";
}

function cardSecondaryDescription(card) {
  if (card.kind === "np") return NP_TYPES[card.npType].placement;
  return "";
}

function cardFooter(card) {
  if (card.state === "corrupted" || card.kind === "rot") return "腐敗：1色のみ";
  if (card.kind === "np") return "NPカード：腐敗を回復する";
  return "通常：2色対応";
}

function cardHeaderMark(card) {
  if (card.state === "corrupted" || card.kind === "rot") {
    return `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 3 4 9l5 12 3-8 5 2 3-12-7 4z" />
      </svg>
    `;
  }
  if (card.kind === "np") {
    return `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 9a7 7 0 0 1 12-3l2-2v6h-6l2-2a4 4 0 1 0 1 6" />
        <path d="M19 15a7 7 0 0 1-12 3l-2 2v-6h6l-2 2a4 4 0 0 0 6-1" />
      </svg>
    `;
  }
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M19 3C11 4 6 8 6 14c0 3 2 6 5 7 0-4 2-8 6-11-3 4-4 8-4 11 5-2 8-7 6-18Z" />
    </svg>
  `;
}

function natureArt(color) {
  const arts = {
    green: `
      <path class="art-fill-light" d="M40 8 19 39h12L14 62h52L49 39h12Z" />
      <path class="art-fill" d="M40 19 25 44h10L22 63h36L45 44h10Z" />
      <path class="art-stroke-brown" d="M40 62v10" />
    `,
    blue: `
      <path class="art-fill" d="M13 42c12-11 31-14 47-4l10-8-2 13 2 13-10-8c-16 10-35 7-47-4l-5-1Z" />
      <path class="art-stroke" d="M18 43c12-6 25-7 38-2M30 39l7-5" />
      <circle class="art-eye" cx="24" cy="41" r="2" />
    `,
    yellow: `
      <path class="art-stroke-brown" d="M14 42c10-19 24 16 38-3 7-10 13-7 16-4" />
      <path class="art-stroke" d="M49 39c3-9 9-13 16-12-1 8-6 13-16 12Z" />
      <circle class="art-dot" cx="20" cy="57" r="5" />
      <circle class="art-dot" cx="40" cy="62" r="4" />
      <circle class="art-dot" cx="59" cy="56" r="5" />
    `,
    red: `
      <path class="art-stroke-brown" d="M40 12v57M40 28C29 22 24 17 22 11M40 37c12-5 18-11 20-18M40 47c-9-3-15-8-18-14" />
      <ellipse class="art-grain" cx="20" cy="12" rx="4" ry="7" />
      <ellipse class="art-grain" cx="27" cy="20" rx="4" ry="7" />
      <ellipse class="art-grain" cx="60" cy="18" rx="4" ry="7" />
      <ellipse class="art-grain" cx="54" cy="28" rx="4" ry="7" />
    `,
    purple: `
      <path class="art-stroke" d="M40 43v29M40 58c-9-9-16-8-21-4 5 8 12 10 21 4Zm0 6c8-8 15-7 20-3-5 7-11 9-20 3Z" />
      <circle class="art-center" cx="40" cy="31" r="8" />
      <g class="art-petal">
        <circle cx="40" cy="14" r="8" /><circle cx="56" cy="22" r="8" />
        <circle cx="56" cy="39" r="8" /><circle cx="24" cy="22" r="8" />
        <circle cx="24" cy="39" r="8" />
      </g>
    `,
  };
  return arts[color] || "";
}

function npArt(type) {
  const arts = {
    planting: `
      <path class="art-fill-light" d="M27 16 12 44h30Zm27 7L39 50h30Z" />
      <path class="art-fill" d="M27 29 16 52h22Zm27 7L43 58h22Z" />
      <path class="art-stroke-brown" d="M27 51v20M54 57v14" />
    `,
    water: `
      <path class="art-fill-light art-outline" d="M40 8C30 24 18 36 18 51a22 22 0 0 0 44 0C62 36 50 24 40 8Z" />
      <path class="art-stroke-white" d="m28 55 10-10 13 13" />
      <path class="art-drop-white" d="M31 27c-5 7-7 10-7 14a7 7 0 0 0 14 0c0-4-2-7-7-14Z" />
    `,
    soil: `
      <path class="art-stroke-brown" d="M14 46c10-18 24 15 38-3 7-9 13-6 16-3" />
      <path class="art-stroke" d="M49 43c3-10 9-14 17-13-1 9-7 14-17 13Z" />
      <circle class="art-dot" cx="21" cy="59" r="5" /><circle class="art-dot" cx="41" cy="65" r="4" /><circle class="art-dot" cx="59" cy="58" r="5" />
    `,
    food: `
      <path class="art-fill-light art-outline" d="M14 43h52c-2 17-11 27-26 27S16 60 14 43Z" />
      <path class="art-stroke" d="M20 43c5-12 11-18 20-18s15 6 20 18M40 13v26M40 24c-8-5-12-9-14-14M40 30c8-4 12-8 15-13" />
    `,
    energy: `
      <circle class="art-fill-light art-outline" cx="40" cy="38" r="20" />
      <path class="art-fill" d="m45 13-18 31h13l-5 24 19-34H41Z" />
      <path class="art-stroke" d="M40 4v7M40 65v8M6 38h8M66 38h8M16 14l6 6M58 56l6 6M64 14l-6 6M22 56l-6 6" />
    `,
  };
  return arts[type] || "";
}

function cardArt(card) {
  let art = "";
  if (card.state === "corrupted" || card.kind === "rot") {
    art = `<path class="art-rot" d="m35 7-15 27 15 2-8 37 32-43-17-2 10-21Z" />`;
  } else if (card.kind === "nature") {
    art = natureArt(card.color);
  } else if (card.kind === "np") {
    art = npArt(card.npType);
  }
  return `<svg viewBox="0 0 80 80" aria-hidden="true">${art}</svg>`;
}

function renderCard(cardId, options = {}) {
  const card = state.cards[cardId];
  const classes = [
    "game-card",
    cardColorClass(card),
    cardThemeClass(card),
    card.state,
    `${card.kind}-card`,
    options.hand ? "hand" : "",
    ui.selectedCardId === cardId ? "selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const attrs = options.hand
    ? `data-hand-card="${cardId}" tabindex="0" aria-label="${cardTitle(card)}"`
    : `aria-label="${cardTitle(card)}"`;
  const corruptionSeal =
    card.state === "corrupted" || card.kind === "rot"
      ? `<span class="corruption-seal">×</span>`
      : "";
  return `
    <div class="${classes}" ${attrs}>
      <div class="card-header">
        <span class="card-category">${cardCategory(card)}</span>
        <span class="card-meta">
          <span class="card-mark">${cardHeaderMark(card)}</span>
          <span class="card-badge">${cardBadge(card)}</span>
        </span>
      </div>
      <div class="card-body">
        <div class="card-art">${cardArt(card)}${corruptionSeal}</div>
        <div class="card-name">${cardTitle(card)}</div>
        <div class="card-description">${cardDescription(card)}</div>
        <div class="card-secondary">${cardSecondaryDescription(card)}</div>
      </div>
      <div class="card-footer">${cardFooter(card)}</div>
    </div>
  `;
}

function selectedCard() {
  return ui.selectedCardId ? state.cards[ui.selectedCardId] : null;
}

function activeGuide() {
  if (!state) return "1人プレイで3CPUと対戦し、自然を増やしながらピラミッドを完成させます。";
  if (state.gameOver) return "どの判断が自然を増やし、どの判断が負担を広げたか見てみましょう。";
  const player = activePlayer();
  if (player.hand.some((id) => state.cards[id].kind === "rot")) {
    return "手札の腐敗は、捨てるか持ち越すかを選びます。";
  }
  if (allBoardCardIds().some((id) => state.cards[id].state === "corrupted")) {
    return "盤面の腐敗は、NPで解除できます。上の段でも対象にできます。";
  }
  if (state.bonusPlacementOnly) {
    return "続けて1枚置けます。この追加行動では、カード配置だけができます。";
  }
  return "手札からカードを選ぶと、置ける場所が緑で表示されます。";
}

function selectedReason() {
  const card = selectedCard();
  if (!card) return "手札からカードを選んでください。";
  if (ui.mode === "rotBlockedAfterBonus") {
    return "追加行動でできるのは、自然カードかNPカードの配置だけです。";
  }
  if (state.bonusPlacementOnly && card.kind === "rot") {
    return "追加行動では腐敗カードは処理できません。自然カードかNPカードを置いてください。";
  }
  if (state.bonusPlacementOnly && card.kind === "np") {
    const slots = legalSlotsForColor(card.color).length;
    return slots
      ? `追加行動では、このNPは${COLOR_MAP[card.color].label}のマスに${slots}か所置けます。緑の枠を押してください。`
      : "追加行動では、このNPを置けるマスがありません。";
  }
  if (card.kind === "rot") {
    if (ui.mode === "dumpRot") {
      return physicalSlots().length
        ? "色ルールを無視して置けます。黄色い枠を押してください。"
        : "まだ物理的な支えがある空きマスがありません。";
    }
    return "腐敗カードは、捨てるか持ち越すかを選びます。";
  }
  if (card.kind === "np" && ui.mode === "cleanCorruption") {
    const targets = recoverableTargetsForNp(card).length;
    return targets
      ? `このNPで解除できる腐敗カードが${targets}枚あります。青緑の枠を押してください。`
      : "このNPで解除できる腐敗カードがありません。";
  }
  const slots = legalSlotsForColor(card.color).length;
  if (slots) return `置ける場所が${slots}か所あります。緑の枠を押してください。`;
  return "支えの自然が、この色を受け入れていません。腐敗でブロックされている場所もあります。";
}

function renderBoardTooltip(cardId) {
  const card = state.cards[cardId];
  const title = cardTitle(card);
  const desc = cardDescription(card);
  const secondary = cardSecondaryDescription(card);
  return `
    <div class="board-tooltip">
      <strong>${title}</strong>
      <p>${desc}</p>
      ${secondary ? `<p class="board-tooltip-sub">${secondary}</p>` : ""}
    </div>
  `;
}

function renderBoard() {
  const selected = selectedCard();
  const legalSet = new Set();
  const targetSet = new Set();
  const dumpSet = new Set();
  const hintTargetSet = new Set(); // NP配置モード中に「直せる腐敗」をヒント表示
  const hintSlotSet = new Set();   // NP解除モード中に「置けるスロット」をヒント表示
  const hintDumpSet = new Set();   // 腐敗カード選択時に「捨て場所」をヒント表示

  if (selected && selected.kind === "np") {
    if (ui.mode === "place") {
      legalSlotsForColor(selected.color).forEach((slot) => legalSet.add(`${slot.row}:${slot.col}`));
      recoverableTargetsForNp(selected).forEach((id) => hintTargetSet.add(id));
    } else if (ui.mode === "cleanCorruption") {
      recoverableTargetsForNp(selected).forEach((id) => targetSet.add(id));
      legalSlotsForColor(selected.color).forEach((slot) => hintSlotSet.add(`${slot.row}:${slot.col}`));
    }
  } else if (selected) {
    if (ui.mode === "place" && selected.kind !== "rot") {
      legalSlotsForColor(selected.color).forEach((slot) => legalSet.add(`${slot.row}:${slot.col}`));
    }
    if (ui.mode === "dumpRot") {
      physicalSlots().forEach((slot) => dumpSet.add(`${slot.row}:${slot.col}`));
    }
    if (ui.mode === "rotChoice" && selected.kind === "rot") {
      physicalSlots().forEach((slot) => hintDumpSet.add(`${slot.row}:${slot.col}`));
    }
  }

  const rows = [];
  const topRow = Math.max(
    0,
    ...state.pyramid.map((row, rowIndex) => {
      if (row.some(Boolean)) return rowIndex;
      if (rowIndex === 0) return 0;
      return availableSlots().some((slot) => slot.row === rowIndex) ? rowIndex : 0;
    })
  );
  for (let row = topRow; row >= 0; row -= 1) {
    const cells = state.pyramid[row]
      .map((cardId, col) => {
        const key = `${row}:${col}`;
        const slotClasses = [
          "slot",
          cardId ? "filled" : "empty",
          legalSet.has(key) ? "legal" : "",
          hintSlotSet.has(key) ? "legal-hint" : "",
          dumpSet.has(key) ? "dump-target" : "",
          hintDumpSet.has(key) ? "dump-hint" : "",
          cardId && targetSet.has(cardId) ? "clean-target" : "",
          cardId && hintTargetSet.has(cardId) ? "clean-hint" : "",
        ]
          .filter(Boolean)
          .join(" ");
        const clickAttr = cardId
          ? `data-board-card="${cardId}"`
          : `data-slot-row="${row}" data-slot-col="${col}"`;
        const cardContent = cardId ? (renderCard(cardId) + renderBoardTooltip(cardId)) : "";
        return `<div class="${slotClasses}" ${clickAttr}>${cardContent}</div>`;
      })
      .join("");
    rows.push(`<div class="board-row">${cells}</div>`);
  }
  return rows.join("");
}

function renderPlayers() {
  return state.players
    .map((player) => {
      const isHuman = player.id === HUMAN_PLAYER_ID;
      const isCpuThinking = ui.cpuThinkingPlayerId === player.id;
      const counts = isHuman
        ? {
            nature: player.hand.filter((id) => state.cards[id].kind === "nature").length,
            np: player.hand.filter((id) => state.cards[id].kind === "np").length,
            rot: player.hand.filter((id) => state.cards[id].kind === "rot").length,
          }
        : null;
      return `
        <div class="player-card ${player.id === state.activePlayerId && !player.eliminated ? "active" : ""} ${player.eliminated ? "eliminated" : ""} ${isCpuThinking ? "cpu-thinking" : ""}">
          <div class="player-head">
            <span>${player.name}${player.id === HUMAN_PLAYER_ID ? "" : " CPU"}</span>
            <span class="player-score">${player.eliminated ? "脱落" : `手札 ${player.hand.length}枚`}</span>
          </div>
          ${isCpuThinking ? `<div class="thinking-indicator">🤔 思考中...</div>` : ""}
          ${
            isHuman
              ? `
                <div class="player-meta">
                  <span>自然 ${counts.nature}</span>
                  <span>NP ${counts.np}</span>
                  <span>腐敗 ${counts.rot}</span>
                </div>
                <div class="player-meta">
                  <span>解除 ${player.npStats.recover}</span>
                  <span>捨て ${player.rotStats.dump}</span>
                  <span>持越 ${player.rotStats.hold}</span>
                </div>
              `
              : `<div class="player-meta cpu-private">非公開</div>`
          }
          ${player.eliminated ? `<div class="player-meta"><span>脱落時点 T${player.eliminatedAtTurn ?? state.turn}</span></div>` : ""}
        </div>
      `;
    })
    .join("");
}

function renderHand() {
  const player = state.players[HUMAN_PLAYER_ID];
  return player.hand.map((id) => renderCard(id, { hand: true })).join("");
}

function renderNpCapabilityBar(card) {
  const slots = legalSlotsForColor(card.color).length;
  const targets = recoverableTargetsForNp(card).length;
  const mode = ui.mode;
  return `
    <div class="np-capability-bar">
      <div class="np-cap-row np-cap-place${mode === "place" ? " np-cap-active" : ""}${slots === 0 ? " np-cap-empty" : ""}">
        <span class="np-cap-dot np-cap-dot-place"></span>
        <span class="np-cap-text">カードとして置く</span>
        <span class="np-cap-count">${slots > 0 ? `${slots}か所` : "置けない"}</span>
      </div>
      <div class="np-cap-row np-cap-clean${mode === "cleanCorruption" ? " np-cap-active" : ""}${targets === 0 ? " np-cap-empty" : ""}">
        <span class="np-cap-dot np-cap-dot-clean"></span>
        <span class="np-cap-text">腐敗を直す</span>
        <span class="np-cap-count">${targets > 0 ? `${targets}枚` : "対象なし"}</span>
      </div>
    </div>
  `;
}

function renderActions() {
  if (state.gameOver) {
    return `
      <div class="button-grid">
        <button class="btn primary" data-action="show-result">結果を見る</button>
        <button class="btn" data-action="restart-same">同じシードで再挑戦</button>
      </div>
    `;
  }

  const card = selectedCard();
  const skipEnabled = !state.bonusPlacementOnly && !canAnyTurnAction(state.activePlayerId);
  const endEnabled = state.bonusPlacementOnly;
  let buttons = "";
  const activeMode = ui.mode;

  if (!card) {
    buttons = `
      <button class="btn" data-action="skip" ${skipEnabled ? "" : "disabled"}>スキップ</button>
      <button class="btn" data-action="end-turn" ${endEnabled ? "" : "disabled"}>ターン終了</button>
    `;
  } else if (card.kind === "nature") {
    const singleSlot = singleLegalSlotForColor(card.color);
    buttons = `
      <button class="btn primary ${activeMode === "place" ? "active" : ""}" data-action="mode-place">配置モード</button>
      <button class="btn" data-action="clear">選択解除</button>
    `;
    if (singleSlot && activeMode === "place") {
      buttons = `
        <button class="btn primary" data-action="auto-place">ここに置く</button>
        <button class="btn" data-action="clear">選択解除</button>
      `;
    }
  } else if (card.kind === "np") {
    const slots = legalSlotsForColor(card.color).length;
    const recoverTargets = recoverableTargetsForNp(card);
    const targets = recoverTargets.length;
    const capBar = renderNpCapabilityBar(card);
    if (activeMode === "cleanCorruption" && targets === 1) {
      buttons = `
        ${capBar}
        <button class="btn primary" data-action="mode-place" ${slots ? "" : "disabled"}>カードとして置く${slots ? `（${slots}か所）` : ""}</button>
        <button class="btn clean active" data-action="auto-recover">この腐敗を直す</button>
        <button class="btn" data-action="clear">選択解除</button>
      `;
    } else {
      buttons = `
        ${capBar}
        <button class="btn primary ${activeMode === "place" ? "active" : ""}" data-action="mode-place" ${slots ? "" : "disabled"}>カードとして置く${slots ? `（${slots}か所）` : ""}</button>
        <button class="btn clean ${activeMode === "cleanCorruption" ? "active" : ""}" data-action="mode-clean" ${targets ? "" : "disabled"}>腐敗を直す${targets ? `（${targets}枚）` : ""}</button>
        <button class="btn" data-action="clear">選択解除</button>
      `;
    }
  } else if (ui.mode === "rotBlockedAfterBonus") {
    buttons = `<button class="btn" data-action="clear">選択解除</button>`;
  } else if (ui.mode === "dumpRot") {
    buttons = `
      <button class="btn warning" disabled>捨てる場所を選択</button>
      <button class="btn" data-action="clear">選択解除</button>
    `;
  } else {
    if (state.bonusPlacementOnly) {
      buttons = `
        <button class="btn" data-action="clear">選択解除</button>
      `;
    } else {
      const canDump = physicalSlots().length > 0;
      const dumpCost = `全員+${state.config.rotSharedPenalty}点・自分+${state.config.rotSelfPenalty}点`;
      const holdCost = `終了時 -${state.config.holdPenalty}点`;
      buttons = `
        <button class="btn warning ${activeMode === "dumpRot" ? "active" : ""}" data-action="rot-dump" ${canDump ? "" : "disabled"}>捨てる（${dumpCost}）</button>
        <button class="btn" data-action="rot-hold">持ち越す（${holdCost}）</button>
        <button class="btn" data-action="clear">選択解除</button>
      `;
    }
  }

  return `<div class="button-grid">${buttons}</div>`;
}

function modeLabel() {
  if (ui.cpuThinkingPlayerId !== null) return `${state.players[ui.cpuThinkingPlayerId].name} 思考中`;
  if (state.bonusPlacementOnly) return "追加行動：置く";
  if (ui.mode === "place") return "配置モード";
  if (ui.mode === "cleanCorruption") return "腐敗解除モード";
  if (ui.mode === "dumpRot") return "捨てるモード";
  if (ui.mode === "rotChoice") return "腐敗選択";
  if (ui.mode === "rotBlockedAfterBonus") return "追加行動中";
  return "体験モード v5";
}

function renderResultModal() {
  if (!state || !ui.resultOpen) return "";
  const handCompleted = state.endReason === "completed-hand";
  const rows = handCompleted ? handRankingRows() : scoreBreakdown();
  const minScore = handCompleted
    ? Math.min(...rows.map((row) => row.handRemaining))
    : Math.min(...rows.map((row) => row.total));
  const rotRecover = state.players.reduce((sum, player) => sum + player.npStats.recover, 0);
  const rotDump = state.players.reduce((sum, player) => sum + player.rotStats.dump, 0);
  const rotHold = state.players.reduce(
    (sum, player) => sum + player.hand.filter((id) => state.cards[id].kind === "rot").length,
    0
  );
  const status = state.endReason === "completed" ? "盤面を完走しました" : handCompleted ? "誰かが手札を出し切りました" : "詰まり終了です";
  return `
    <div class="modal-backdrop">
      <div class="modal">
        <h2>${status}</h2>
        <p>${handCompleted ? "残った手札の少なさで順位をつけます。点数が少ないほど有利です。" : "腐敗の残り、腐敗カードの判断、NPの使い方を見てみましょう。"}</p>
        ${
          handCompleted
            ? `
              <table class="score-table">
                <thead>
                  <tr><th>順位</th><th>プレイヤー</th><th>残手札</th><th>腐敗ペナルティ</th><th>NP解除</th><th>合計点↓</th></tr>
                </thead>
                <tbody>
                  ${rows
                    .map(
                      (row) => `
                        <tr class="${row.handRemaining === minScore ? "winner-row" : ""}">
                          <td>${row.rank}</td>
                          <td>${row.player.name}</td>
                          <td>${row.handRemaining}枚</td>
                          <td>${row.corruptionPenalty > 0 ? `-${row.corruptionPenalty}点` : "なし"}</td>
                          <td>${row.recoverCount}回</td>
                          <td>${row.handPoints}点</td>
                        </tr>
                      `
                    )
                    .join("")}
                </tbody>
              </table>
            `
            : `
              <div class="modal-grid">
                <div class="result-box">
                  <strong>自然の状態</strong>
                  <p>盤面に残った腐敗：${countBoardCorrupted()}枚</p>
                  <p>NPの解除回数：${countNpUses()}回</p>
                </div>
                <div class="result-box">
                  <strong>腐敗カードの判断</strong>
                  <p>解除：${rotRecover}回 / 捨てる：${rotDump}回 / 手札残り：${rotHold}枚</p>
                  <p>捨てた時点で全員+1点・本人+2点。盤面の残り枚数とは別に集計します。</p>
                </div>
              </div>
              <table class="score-table">
                <thead>
                  <tr><th>プレイヤー</th><th>残り手札</th><th>NP解除</th><th>腐敗ペナルティ</th><th>合計点↓</th></tr>
                </thead>
                <tbody>
                  ${rows
                    .map(
                      (row) => {
                        const penalty = row.heldRot + row.shared + row.dumpSelf + row.corrupted;
                        return `
                          <tr class="${row.total === minScore ? "winner-row" : ""}">
                            <td>${row.player.name}</td>
                            <td>${row.leftover}枚</td>
                            <td>${row.player.npStats.recover}回</td>
                            <td>${penalty > 0 ? `-${penalty}点` : "なし"}</td>
                            <td>${row.total}点</td>
                          </tr>
                        `;
                      }
                    )
                    .join("")}
                </tbody>
              </table>
              <details style="margin-top: 10px;">
                <summary>詳細内訳（持越し・捨て・共同・腐敗）</summary>
                <table class="score-table score-table-detail">
                  <thead>
                    <tr><th>プレイヤー</th><th>持越ペナ</th><th>捨て本人</th><th>共同負担</th><th>盤面腐敗</th></tr>
                  </thead>
                  <tbody>
                    ${rows
                      .map(
                        (row) => `
                          <tr>
                            <td>${row.player.name}</td>
                            <td>${row.heldRot > 0 ? `-${row.heldRot}点` : "-"}</td>
                            <td>${row.dumpSelf > 0 ? `-${row.dumpSelf}点` : "-"}</td>
                            <td>${row.shared > 0 ? `-${row.shared}点` : "-"}</td>
                            <td>${row.corrupted > 0 ? `-${row.corrupted}点` : "-"}</td>
                          </tr>
                        `
                      )
                      .join("")}
                  </tbody>
                </table>
              </details>
            `
        }
        <ul class="reflection">
          <li>腐敗カードを放置したとき、盤面はどう変わりましたか。</li>
          <li>他の人が捨てた腐敗を解除しましたか。それはなぜですか。</li>
          <li>NPカードを設置、回復、解除のどれに使いましたか。</li>
        </ul>
        <div class="top-actions" style="margin-top: 16px;">
          <button class="btn primary" data-action="close-result">盤面に戻る</button>
          <button class="btn" data-action="restart-same">同じシードで再挑戦</button>
          <button class="btn" data-action="new-random">新しい体験</button>
        </div>
      </div>
    </div>
  `;
}

function renderWelcome() {
  if (!ui.welcomeOpen) return "";
  const welcomeSeed = makeRandomSeed("np");
  return `
    <div class="welcome">
      <div class="welcome-card">
        <h1>ネイチャーポジティブ・ピラミッド</h1>
        <p>1人プレイで3CPUと対戦し、自然を増やしながらピラミッドを完成させます。NPカードは設置と腐敗解除に使えます。</p>
        <div class="top-actions">
          <button class="btn primary" data-action="start">体験をはじめる</button>
          <button class="btn" data-action="peek-rules">画面だけ見る</button>
        </div>
        <details style="margin-top: 16px;">
          <summary>詳細設定</summary>
          <div class="settings">
            <label>シード<input id="welcome-seed-input" value="${welcomeSeed}" /></label>
            <label>持ち越し失点<input id="welcome-hold-input" type="number" min="1" max="9" value="${DEFAULT_HOLD_PENALTY}" /></label>
          </div>
        </details>
      </div>
    </div>
  `;
}

function renderShell() {
  if (!state) {
    return `
      <div class="app-shell">
        <div class="topbar">
          <div class="title-block">
            <h1>ネイチャーポジティブ・ピラミッド</h1>
            <div class="guide">${activeGuide()}</div>
          </div>
        </div>
      </div>
      ${renderWelcome()}
    `;
  }

  const humanSummary = humanScoreBreakdown();
  return `
    <div class="app-shell">
      <div class="topbar">
        <div class="title-block">
          <h1>ネイチャーポジティブ・ピラミッド</h1>
          <div class="guide">${activeGuide()}</div>
        </div>
        <div class="top-actions">
          <span class="status-pill">シード ${state.config.seed}</span>
          <button class="btn" data-action="undo" ${state.history.length ? "" : "disabled"}>戻す</button>
          <button class="btn" data-action="new-random">新規</button>
        </div>
      </div>

      <div class="layout">
        <aside class="panel">
          <h2 class="section-title">プレイヤー</h2>
          <div class="players">${renderPlayers()}</div>
        </aside>

        <main>
          <section class="board-wrap">
            <div class="board-toolbar">
              <span class="turn-pill">第${state.turn}手 / ${activePlayer().name}</span>
              <span class="mode-pill">${modeLabel()}</span>
            </div>
            <div class="board">${renderBoard()}</div>
          </section>

          <section class="hand-panel">
            <div class="hand-head">
              <h2 class="section-title">自分の手札 <span class="score-hint">点数が少ないほど有利</span></h2>
              <div class="hand-stats">
                <span class="status-pill">残カード ${humanSummary.remaining}枚</span>
                <span class="status-pill self-score">${humanSummary.corruptionPenalty === 0 ? "腐敗ペナルティなし" : `腐敗 -${humanSummary.corruptionPenalty}点`}</span>
                <span class="status-pill">合計 ${humanSummary.total}点</span>
              </div>
            </div>
            <div class="hand">${renderHand()}</div>
          </section>
        </main>

        <aside class="panel action-panel">
          <div class="selected-box">
            <strong>選択中</strong>
            <div>${selectedCard() ? cardTitle(selectedCard()) : "なし"}</div>
          </div>
          <div class="reason-box">
            <strong>次にできること</strong>
            <div>${selectedReason()}</div>
          </div>
          ${renderActions()}
          <div class="mini-log">
            ${state.log.slice(0, 3).map((entry) => `<div>${entry.turn ? `T${entry.turn} ` : ""}${entry.text}</div>`).join("")}
          </div>
          <details>
            <summary>全ログと詳細設定</summary>
            <div class="log-box" style="margin-top: 10px;">
              <div class="log-list">
                ${state.log.map((entry) => `<div>${entry.turn ? `T${entry.turn} ` : ""}${entry.text}</div>`).join("")}
              </div>
            </div>
            <div class="settings">
              <label>シード<input id="seed-input" value="${state.config.seed}" /></label>
              <label>持越<input id="hold-input" type="number" value="${state.config.holdPenalty}" /></label>
              <label>未使用<input value="${state.unusedCardIds.length}枚" disabled /></label>
            </div>
          </details>
        </aside>
      </div>
    </div>
    ${renderResultModal()}
  `;
}

function render() {
  app.innerHTML = renderShell();
}

function handleClick(event) {
  const target = event.target.closest("[data-action], [data-hand-card], [data-slot-row], [data-board-card]");
  if (!target) return;

  const action = target.dataset.action;
  if (target.dataset.handCard) {
    selectCard(target.dataset.handCard);
    return;
  }

  if (target.dataset.slotRow) {
    const row = Number(target.dataset.slotRow);
    const col = Number(target.dataset.slotCol);
    if (ui.mode === "place") {
      placeSelectedCard(row, col);
    } else if (ui.mode === "dumpRot") {
      dumpSelectedRot(row, col);
    } else if (ui.mode === "rotChoice") {
      const card = selectedCard();
      if (card && card.kind === "rot" && physicalSlots().some((s) => s.row === row && s.col === col)) {
        setMode("dumpRot");
        dumpSelectedRot(row, col);
      }
    } else if (ui.mode === "cleanCorruption") {
      // NPの解除モード中にヒントスロット（破線緑）をクリック → 配置モードに自動切替して置く
      const npCard = selectedCard();
      if (npCard && npCard.kind === "np" && legalSlotsForColor(npCard.color).some((s) => s.row === row && s.col === col)) {
        setMode("place");
        placeSelectedCard(row, col);
      }
    }
    return;
  }

  if (target.dataset.boardCard) {
    if (ui.mode === "cleanCorruption") {
      cleanCorruptionCard(target.dataset.boardCard);
    } else if (ui.mode === "place") {
      // NPの配置モード中にヒント腐敗カード（破線ティール）をクリック → 解除モードに自動切替して直す
      const npCard = selectedCard();
      if (npCard && npCard.kind === "np") {
        const cardId = target.dataset.boardCard;
        if (recoverableTargetsForNp(npCard).includes(cardId)) {
          setMode("cleanCorruption");
          cleanCorruptionCard(cardId);
        }
      }
    }
    return;
  }

  if (!action) return;
  if (action === "start") {
    const seed = document.querySelector("#welcome-seed-input")?.value || makeRandomSeed("np");
    const hold = document.querySelector("#welcome-hold-input")?.value || DEFAULT_HOLD_PENALTY;
    startGame({ seed, holdPenalty: Number(hold) });
    return;
  }
  if (action === "peek-rules") {
    startGame({ seed: makeRandomSeed("np") });
    return;
  }
  if (!state && action !== "new-random") return;

  if (action === "undo") undo();
  if (action === "new-random") {
    const randomSeed = makeRandomSeed("np");
    startGame({ seed: randomSeed });
  }
  if (action === "restart-same") startGame({ seed: state.config.seed });
  if (action === "show-result") {
    ui.resultOpen = true;
    render();
  }
  if (action === "close-result") {
    ui.resultOpen = false;
    render();
  }
  if (action === "clear") {
    clearSelection();
    render();
  }
  if (action === "mode-place") {
    const card = selectedCard();
    if (card && card.kind !== "rot") {
      const singleSlot = singleLegalSlotForColor(card.color);
      if (singleSlot) {
        placeSelectedCard(singleSlot.row, singleSlot.col);
        return;
      }
    }
    setMode("place");
  }
  if (action === "mode-clean") {
    const card = selectedCard();
    const target = card ? recoverableTargetsForNp(card)[0] : null;
    if (target && recoverableTargetsForNp(card).length === 1) {
      cleanCorruptionCard(target);
      return;
    }
    setMode("cleanCorruption");
  }
  if (action === "rot-dump") setMode("dumpRot");
  if (action === "rot-hold") holdSelectedRot();
  if (action === "skip") skipTurn();
  if (action === "end-turn") {
    pushHistory();
    addLog(`${activePlayer().name}：ターンを終えました。`);
    endTurn(false);
  }
  if (action === "auto-place") {
    const card = selectedCard();
    const slot = card ? singleLegalSlotForColor(card.color) : null;
    if (card && slot) placeSelectedCard(slot.row, slot.col);
  }
  if (action === "auto-recover") {
    const card = selectedCard();
    const target = card ? recoverableTargetsForNp(card)[0] : null;
    if (target) cleanCorruptionCard(target);
  }
}

function handleKeydown(event) {
  if (event.key === "Escape") {
    clearSelection();
    render();
  }
}

app.addEventListener("click", handleClick);
window.addEventListener("keydown", handleKeydown);
render();

if (typeof URLSearchParams !== "undefined") {
  const startupParams = new URLSearchParams(window.location.search);
  if (startupParams.has("autostart")) {
    const seed = startupParams.get("seed") || makeRandomSeed("np");
    const holdPenalty = Number(startupParams.get("hold") || DEFAULT_HOLD_PENALTY);
    startGame({ seed, holdPenalty });
  }
}
