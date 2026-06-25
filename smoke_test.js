"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const appElement = {
  innerHTML: "",
  addEventListener() {},
};

const timers = [];
let nextTimerId = 1;

const context = {
  console,
  setTimeout(fn) {
    const id = nextTimerId++;
    timers.push({ id, fn });
    return id;
  },
  clearTimeout(id) {
    const index = timers.findIndex((timer) => timer.id === id);
    if (index >= 0) timers.splice(index, 1);
  },
  window: {
    addEventListener() {},
    confirm() {
      return true;
    },
    location: { search: "" },
  },
  document: {
    querySelector(selector) {
      if (selector === "#app") return appElement;
      return null;
    },
  },
  __timers: timers,
};

vm.createContext(context);
const source = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
vm.runInContext(source, context, { filename: "app.js" });

function evaluate(expression) {
  return vm.runInContext(expression, context);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(appElement.innerHTML.includes("体験をはじめる"), "welcome screen should render");

evaluate('startGame({ seed: "ncp-smoke-test", holdPenalty: 3 })');

const setup = JSON.parse(
  evaluate(`JSON.stringify({
    players: state.players.length,
    handSizes: state.players.map((player) => player.hand.length),
    unused: state.unusedCardIds.length,
    rows: state.pyramid.map((row) => row.length),
    bottomCorrupted: state.pyramid[0].filter((id) => state.cards[id].state === "corrupted").length,
    higherCorrupted: state.pyramid.slice(1).flat().filter((id) => id && state.cards[id].state === "corrupted").length,
    bottomColors: [...new Set(state.pyramid[0].map((id) => state.cards[id].color))].length,
    bottomColorCounts: Object.fromEntries(["green", "blue", "yellow", "red", "purple"].map((color) => [
      color,
      state.pyramid[0].filter((id) => state.cards[id].color === color).length
    ])),
    bottomVisibleGreen: state.pyramid[0].filter((id) => state.cards[id].color === "green" && state.cards[id].state !== "corrupted").length,
    bottomVisibleColorCounts: Object.fromEntries(["green", "blue", "yellow", "red", "purple"].map((color) => [
      color,
      state.pyramid[0].filter((id) => state.cards[id].color === color && state.cards[id].state !== "corrupted").length
    ])),
    npCounts: Object.fromEntries(Object.keys(NP_TYPES).map((type) => [
      type,
      Object.values(state.cards).filter((card) => card.kind === "np" && card.npType === type).length
    ])),
    bottomCorruptionIndices: state.pyramid[0]
      .map((id, index) => state.cards[id].initialCorruption ? index : null)
      .filter((value) => value !== null),
    cpuPrivatePanels: (document.querySelector("#app").innerHTML.match(/player-meta cpu-private/g) || []).length
  })`)
);

assert(setup.players === 4, "should create 4 players");
assert(setup.handSizes.every((size) => size === 10), "each player should have 10 cards");
assert(setup.unused === 11, "should leave 11 unused cards");
assert(setup.rows.join(",") === "8,7,6,5,4,3,2,1", "should create the full 8-row pyramid");
assert(setup.bottomCorrupted === 2, "bottom row should start with 2 corrupted cards");
assert(setup.higherCorrupted === 0, "only the bottom row should start corrupted");
assert(setup.bottomColors === 5, "bottom row should contain all 5 colors");
assert(Object.values(setup.bottomColorCounts).every((count) => count >= 1), "bottom row should contain at least one card of each color");
assert(setup.bottomVisibleGreen >= 1, "bottom row should keep at least one visible green card");
assert(Object.values(setup.bottomVisibleColorCounts).every((count) => count >= 1), "each of the 5 colors must have at least one visible (non-corrupted) card in the bottom row");
assert(Object.values(setup.npCounts).every((count) => count === 4), "should use 5 NP types with 4 cards each");
assert(setup.npCounts.planting === 4, "green NP cards should exist in a count of 4");
assert(setup.bottomCorruptionIndices.length === 2, "bottom corruption should contain two cards");
assert(setup.cpuPrivatePanels === 3, "CPU player panels should be hidden");
const initialScore = JSON.parse(
  evaluate(`JSON.stringify(scoreBreakdown().map((row) => row.corrupted))`)
);
assert(initialScore.every((score) => score === 0), "initial bottom corruption should not count toward corruption penalties");
assert(!appElement.innerHTML.includes("仮 "), "live score should not be shown on player panels");
assert(!appElement.innerHTML.includes("劣化"), "old degraded wording should not appear in the UI");
assert(appElement.innerHTML.includes("自分の手札"), "hand panel should always show the human player's hand");
assert(appElement.innerHTML.includes("残カード"), "hand panel should show the remaining-card count");
assert(appElement.innerHTML.includes("腐敗 -") || appElement.innerHTML.includes("腐敗ペナルティなし"), "hand panel should show the corruption penalty or indicate none");
assert(appElement.innerHTML.includes("合計"), "hand panel should show the total score");
const liveHumanScore = JSON.parse(
  evaluate(`JSON.stringify(humanScoreBreakdown())`)
);
const baseHumanScore = JSON.parse(
  evaluate(`(() => {
    const row = scoreBreakdown()[0];
    return JSON.stringify({
      total: row.total,
      heldRot: row.heldRot,
      heldRotCount: state.players[0].hand.filter((id) => state.cards[id].kind === "rot").length
    });
  })()`)
);
assert(
  liveHumanScore.total === baseHumanScore.total - baseHumanScore.heldRot + baseHumanScore.heldRotCount,
  "live score should not count corruption cards held in hand as extra penalty"
);
assert(!appElement.innerHTML.includes("NP回復"), "result-only NP recovery column should not show during play");

const randomSeedStarts = JSON.parse(
  evaluate(`(() => {
    startGame({ holdPenalty: 3 });
    const first = state.config.seed;
    startGame({ holdPenalty: 3 });
    const second = state.config.seed;
    return JSON.stringify([first, second]);
  })()`)
);
assert(randomSeedStarts[0] !== randomSeedStarts[1], "new games should start with a different seed each time");

const corruptionVisual = JSON.parse(
  evaluate(`(() => {
    const corruptedId = state.pyramid[0].find((id) => state.cards[id].state === "corrupted");
    const rotId = Object.values(state.cards).find((card) => card.kind === "rot").id;
    return JSON.stringify({
      corruptedTheme: cardThemeClass(state.cards[corruptedId]),
      rotTheme: cardThemeClass(state.cards[rotId]),
      corruptedTitle: cardTitle(state.cards[corruptedId]),
      rotTitle: cardTitle(state.cards[rotId]),
      corruptedArt: cardArt(state.cards[corruptedId]),
      rotArt: cardArt(state.cards[rotId]),
      corruptedSeal: renderCard(corruptedId).includes("corruption-seal"),
      rotSeal: renderCard(rotId).includes("corruption-seal")
    });
  })()`)
);
assert(corruptionVisual.corruptedTheme === corruptionVisual.rotTheme, "corrupted bottom cards should use the same theme as rot cards");
assert(corruptionVisual.corruptedTitle === corruptionVisual.rotTitle, "corrupted bottom cards should use the same title as rot cards");
assert(corruptionVisual.corruptedArt === corruptionVisual.rotArt, "corrupted bottom cards should use the same art as rot cards");
assert(corruptionVisual.corruptedSeal === corruptionVisual.rotSeal, "corrupted bottom cards should use the same seal treatment as rot cards");

const humanHandDuringCpuTurn = JSON.parse(
  evaluate(`(() => {
    const cpu = state.players.find((player) => player.id !== 0 && !player.eliminated);
    state.activePlayerId = cpu.id;
    render();
    return JSON.stringify({
      includesHumanHand: document.querySelector("#app").innerHTML.includes("自分の手札"),
      includesCpuHandLabel: document.querySelector("#app").innerHTML.includes("CPUの手札")
    });
  })()`)
);
assert(humanHandDuringCpuTurn.includesHumanHand, "hand panel should keep showing the human player's cards during CPU turns");
assert(!humanHandDuringCpuTurn.includesCpuHandLabel, "CPU hand label should not appear in the hand panel");

const seedPositions = JSON.parse(
  evaluate(`(() => {
    const seeds = ["position-a", "position-b", "position-c", "position-d", "position-e"];
    return JSON.stringify(seeds.map((seed) => {
      startGame({ seed, holdPenalty: 3 });
      return state.pyramid[0]
        .map((id, index) => state.cards[id].initialCorruption ? index : null)
        .filter((value) => value !== null)
        .join(",");
    }));
  })()`)
);
assert(new Set(seedPositions).size > 1, "bottom corruption positions should vary between seeds");

const startingPlayers = JSON.parse(
  evaluate(`(() => {
    const seeds = ["starter-a", "starter-b", "starter-c", "starter-d", "starter-e", "starter-f", "starter-g", "starter-h"];
    return JSON.stringify(seeds.map((seed) => {
      startGame({ seed, holdPenalty: 3 });
      return state.activePlayerId;
    }));
  })()`)
);
assert(new Set(startingPlayers).size > 1, "starting player should vary between games");

evaluate('startGame({ seed: "ncp-clean-test", holdPenalty: 3 })');
const cleanResult = JSON.parse(
  evaluate(`(() => {
    const targetId = state.pyramid[0].find((id) => state.cards[id].state === "corrupted");
    const npOwner = state.players.find((player) => player.hand.some((id) => state.cards[id].kind === "np"));
    const npId = npOwner.hand.find((id) => state.cards[id].kind === "np");
    state.activePlayerId = npOwner.id;
    selectCard(npId);
    const before = state.pyramid[0].indexOf(targetId);
    cleanCorruptionCard(targetId);
    const placedId = state.pyramid[0][before];
    return JSON.stringify({
      cleaned: state.cards[targetId].state === "removed",
      replacedByNp: placedId === npId,
      npStillOnBoard: state.cards[npId].owner === npOwner.id,
      bonusPlacementOnly: state.bonusPlacementOnly
    });
  })()`)
);
assert(cleanResult.cleaned === true, "any NP should clean a bottom-row corruption");
assert(cleanResult.replacedByNp === true, "cleaned corruption should be replaced by the NP card");
assert(cleanResult.npStillOnBoard === true, "used NP card should remain on the board");
assert(cleanResult.bonusPlacementOnly === true, "cleaning should grant a bonus placement");

evaluate('startGame({ seed: "ncp-cpu-delay", holdPenalty: 3 })');
const cpuThink = JSON.parse(
  evaluate(`(() => {
    const cpuId = [1, 2, 3].find((id) => canAnyTurnAction(id));
    state.activePlayerId = cpuId;
    render();
    const humanHandVisible = document.querySelector("#app").innerHTML.includes("自分の手札");
    const humanHandCountVisible = document.querySelector("#app").innerHTML.includes("残カード " + state.players[0].hand.length + "枚");
    resolveTurnStart();
    return JSON.stringify({
      queued: __timers.length,
      thinkingPlayer: ui.cpuThinkingPlayerId,
      label: document.querySelector("#app").innerHTML.includes("思考中"),
      humanHandVisible,
      humanHandCountVisible
    });
  })()`)
);
assert(cpuThink.queued === 1, "CPU turn should schedule a delayed action");
assert(cpuThink.thinkingPlayer === 1, "CPU thinking indicator should point at the active CPU");
assert(cpuThink.label === true, "CPU thinking state should be visible");
assert(cpuThink.humanHandVisible === true, "hand panel should stay on the human player's cards");
assert(cpuThink.humanHandCountVisible === true, "hand panel should show the human player's hand count");
assert(appElement.innerHTML.includes("残カード"), "remaining-card count should stay visible during CPU turns");
assert(appElement.innerHTML.includes("腐敗 -") || appElement.innerHTML.includes("腐敗ペナルティなし"), "corruption penalty indicator should stay visible during CPU turns");

evaluate('startGame({ seed: "ncp-dump-penalty", holdPenalty: 3 })');
const dumpPenalty = JSON.parse(
  evaluate(`(() => {
    const owner = state.players.findIndex((player) => player.hand.some((id) => state.cards[id].kind === "rot"));
    if (owner < 0) return null;
    state.activePlayerId = owner;
    const rotId = state.players[owner].hand.find((id) => state.cards[id].kind === "rot");
    selectCard(rotId);
    setMode("dumpRot");
    const slot = physicalSlots()[0];
    dumpSelectedRot(slot.row, slot.col);
    const rows = scoreBreakdown();
    state.cards[rotId].state = "removed";
    const clearedRows = scoreBreakdown();
    const handRows = handRankingRows();
    return JSON.stringify({
      owner,
      shared: rows.map((row) => row.shared),
      dumpSelf: rows.map((row) => row.dumpSelf),
      dumpedRot: rows.map((row) => row.dumpedRot),
      total: rows.map((row) => row.total),
      clearedShared: clearedRows.map((row) => row.shared),
      clearedDumpSelf: clearedRows.map((row) => row.dumpSelf),
      handPoints: handRows.map((row) => row.handPoints),
      handRemaining: handRows.map((row) => row.handRemaining),
      corruptionPenalty: handRows.map((row) => row.corruptionPenalty)
    });
  })()`)
);
assert(dumpPenalty, "at least one player should have a rot card");
assert(dumpPenalty.shared.every((score) => score === 1), "dumped rot should add shared penalty to everyone");
assert(dumpPenalty.dumpSelf[dumpPenalty.owner] === 2, "dumping player should receive two self penalty points");
assert(dumpPenalty.dumpedRot[dumpPenalty.owner] === 1, "dumping player should have one dumped rot counted");
assert(dumpPenalty.clearedShared.every((score) => score === 1), "shared penalty should remain even after the dumped corruption is removed");
assert(dumpPenalty.clearedDumpSelf[dumpPenalty.owner] === 2, "self penalty should remain even after the corruption is removed");
assert(dumpPenalty.handPoints[dumpPenalty.owner] > dumpPenalty.handRemaining[dumpPenalty.owner], "hand-completion points should include corruption penalties");
assert(dumpPenalty.corruptionPenalty[dumpPenalty.owner] >= 3, "hand-completion corruption penalty should reflect dumped rot");

evaluate('startGame({ seed: "ncp-result-np-recover", holdPenalty: 3 })');
const resultRecoverColumn = JSON.parse(
  evaluate(`(() => {
    ui.resultOpen = true;
    state.gameOver = true;
    return JSON.stringify({
      html: renderResultModal(),
      recoverCounts: state.players.map((player) => player.npStats.recover)
    });
  })()`)
);
assert(resultRecoverColumn.html.includes("NP解除"), "result modal should show per-player NP recovery counts");
assert(resultRecoverColumn.recoverCounts.every((count) => count >= 0), "NP recovery counts should be tracked per player");

evaluate('startGame({ seed: "ncp-cpu-recovery-priority", holdPenalty: 3 })');
const cpuRecoveryPriority = JSON.parse(
  evaluate(`(() => {
    const cpu = state.players.find((player) => !player.eliminated && player.id !== 0 && chooseCpuRecovery(player) && chooseCpuPlacement(player));
    if (!cpu) return JSON.stringify(null);
    state.activePlayerId = cpu.id;
    const beforeCorrupted = countBoardCorrupted();
    const recovery = chooseCpuRecovery(cpu);
    runCpuTurn();
    return JSON.stringify({
      beforeCorrupted,
      afterCorrupted: countBoardCorrupted(),
      cleanedByCpu: state.cards[recovery.cardId].cleanedBy,
      cpuId: cpu.id
    });
  })()`)
);
assert(cpuRecoveryPriority, "should find a CPU with both placement and recovery options");
assert(cpuRecoveryPriority.afterCorrupted === cpuRecoveryPriority.beforeCorrupted - 1, "CPU should always prioritize corruption recovery over placement when both are available");
assert(cpuRecoveryPriority.cleanedByCpu === cpuRecoveryPriority.cpuId, "CPU recovery branch should leave a cleaned marker");

evaluate('startGame({ seed: "ncp-undo-rng", holdPenalty: 3 })');
const undoRng = JSON.parse(
  evaluate(`(() => {
    const stateBeforeRng = state.cpuRng.getState();
    state.cpuRng();
    const stateAfterRng = state.cpuRng.getState();
    pushHistory();
    state.cpuRng();
    state.cpuRng();
    const stateAfterExtra = state.cpuRng.getState();
    undo();
    const stateAfterUndo = state.cpuRng.getState();
    return JSON.stringify({ stateBeforeRng, stateAfterRng, stateAfterExtra, stateAfterUndo });
  })()`)
);
assert(undoRng.stateAfterUndo === undoRng.stateAfterRng, "undo should restore cpuRng to the state at the time of pushHistory");
assert(undoRng.stateAfterExtra !== undoRng.stateAfterRng, "cpuRng state should advance when called");

console.log("smoke_test passed");
