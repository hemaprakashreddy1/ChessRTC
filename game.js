// One game between two players: turns, clocks, results, draw offers and resuming.
const STORAGE_KEY = "chessrtc-game";
const drawResults = {
    2: "draw by stalemate",
    3: "draw by the fifty move rule",
    4: "draw by threefold repetition",
    5: "draw by insufficient material",
};

// {id, color, timeControl: {minutes, increment} | null, clocks: {w, b} in ms, ending: {type, loser} | null}
let match = null;
let connected = false; // the channel is open and both sides have the same game
let outOfSync = false;
let turnStartedAt = null; // set while a clock is running
let drawOffer = null; // "mine" or "theirs"
let newGameRequested = false;
let newGameOffered = false;
let notice = ""; // connection message shown instead of the turn

const resignButton = document.querySelector("#resign");
const drawButton = document.querySelector("#draw");
const newGameButton = document.querySelector("#new-game");
const leaveButton = document.querySelector("#leave");

function colorName(color) {
    return color === 'w' ? "white" : "black";
}

function oppositeOf(color) {
    return color === 'w' ? 'b' : 'w';
}

function sideToMove() {
    return whiteMove ? 'w' : 'b';
}

function isMyTurn() {
    return match !== null && sideToMove() === match.color;
}

function isGameOver() {
    return getGameState() !== 0 || outOfSync;
}

function canPlay() {
    return match !== null && connected && !isGameOver();
}

/* clocks */

function remainingTime(color) {
    let remaining = match.clocks[color];
    if (turnStartedAt !== null && color === sideToMove()) {
        remaining -= performance.now() - turnStartedAt;
    }
    return Math.max(0, remaining);
}

function stopClock() {
    if (turnStartedAt !== null) {
        match.clocks[sideToMove()] = remainingTime(sideToMove());
        turnStartedAt = null;
    }
}

// clocks run once White has made the first move, and only while both players are connected
function startClock() {
    if (match?.timeControl && canPlay() && moveHistory.length > 0 && turnStartedAt === null) {
        turnStartedAt = performance.now();
    }
}

function formatTime(ms) {
    let seconds = Math.ceil(ms / 1000);
    return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// each player decides only about their own time, so the two sides cannot disagree
function checkFlag() {
    if (match?.timeControl && canPlay() && isMyTurn() && turnStartedAt !== null && remainingTime(match.color) === 0) {
        send({type: "timeout", gameId: match.id});
        endGame({type: "timeout", loser: match.color});
    }
}

/* results */

function endGame(ending) {
    stopClock();
    match.ending = ending;
    drawOffer = null;
    stopGame();
    refresh();
}

function resultText() {
    if (outOfSync) {
        return "The two boards are out of sync. Start a new game.";
    }
    let ending = match.ending;
    if (ending?.type === "agreed") {
        return "Draw by agreement";
    } else if (ending?.type === "resign") {
        return colorName(oppositeOf(ending.loser)) + " won by resignation";
    } else if (ending?.type === "timeout") {
        let winner = oppositeOf(ending.loser);
        if (!canCheckmate(winner)) {
            return "draw: time ran out, but " + colorName(winner) + " cannot checkmate";
        }
        return colorName(winner) + " won on time";
    } else if (getGameState() === 1) {
        return colorName(oppositeOf(sideToMove())) + " won by checkmate";
    }
    return drawResults[getGameState()];
}

/* starting, saving and syncing */

function newMatch(color, timeControl) {
    initGame(START_FEN);
    let time = timeControl ? timeControl.minutes * 60000 : 0;
    match = {id: Math.random().toString(36).slice(2), color, timeControl, clocks: {w: time, b: time}, ending: null};
    resetOffers();
}

function resetOffers() {
    outOfSync = false;
    turnStartedAt = null;
    drawOffer = null;
    newGameRequested = false;
    newGameOffered = false;
    selectedSquare = null;
}

function snapshot() {
    return {
        id: match.id,
        color: match.color,
        timeControl: match.timeControl,
        clocks: {w: remainingTime('w'), b: remainingTime('b')},
        ending: match.ending,
        moves: moveHistory.map(({from, to, promotion}) => ({from, to, promotion})),
    };
}

// rebuilds a game by replaying its moves, so every move is validated again
function loadGame(game, color) {
    newMatch(color, game.timeControl);
    match.id = game.id;
    match.clocks = {w: Number(game.clocks.w) || 0, b: Number(game.clocks.b) || 0};
    for (let {from, to, promotion} of game.moves) {
        if (processMove(from, to, promotion)[0] === 0) {
            outOfSync = true;
            return;
        }
    }
    if (game.ending) {
        match.ending = game.ending;
        stopGame();
    }
}

function save() {
    try {
        if (match) {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot()));
        } else {
            sessionStorage.removeItem(STORAGE_KEY);
        }
    } catch {
        // storage is unavailable: the game just cannot survive a reload
    }
}

function restoreSavedGame() {
    try {
        let saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
        if (saved) {
            loadGame(saved, saved.color);
            notice = "Game restored. Reconnect to continue.";
        }
    } catch {
        match = null;
        initGame(START_FEN);
    }
    refresh();
}

// called when the other player's saved state arrives on a new connection
function mergeGame(theirs) {
    let color = oppositeOf(theirs.color);
    if (!match || (theirs.id !== match.id && !isHost)) {
        loadGame(theirs, color);
        return;
    }
    if (theirs.id !== match.id) {
        return;
    }
    let mine = snapshot();
    let [shorter, longer] = mine.moves.length <= theirs.moves.length ? [mine, theirs] : [theirs, mine];
    let samePrefix = shorter.moves.every((move, i) =>
        move.from === longer.moves[i].from && move.to === longer.moves[i].to && move.promotion === longer.moves[i].promotion);
    if (!samePrefix || color !== match.color) {
        outOfSync = true;
        send({type: "reject", gameId: match.id});
        return;
    }
    // each player's own record of their clock is the accurate one
    loadGame({
        ...longer,
        clocks: {[match.color]: mine.clocks[match.color], [theirs.color]: theirs.clocks[theirs.color]},
        ending: mine.ending || theirs.ending,
    }, match.color);
}

/* connection events, called by rtc_handling.js */

function onChannelOpen() {
    send({type: "hello", game: match && snapshot()});
}

function onConnectionLost() {
    if (match) {
        stopClock();
    }
    connected = false;
    drawOffer = null;
    newGameRequested = false;
    newGameOffered = false;
    notice = match ? "Opponent disconnected. Reconnect to continue." : "Connection failed. Try again.";
    showSignaling();
    refresh();
}

function onConnectionInterrupted() {
    if (match) {
        stopClock();
    }
    notice = "Connection interrupted. Trying to reconnect...";
    refresh();
}

function onConnectionRecovered() {
    notice = "";
    startClock();
    refresh();
}

function onReady() {
    connected = true;
    notice = "";
    startClock();
    hideSignaling();
    refresh();
}

function startHostedGame(color, timeControl) {
    newMatch(color, timeControl);
    send({type: "start", game: snapshot()});
    onReady();
}

function onMessage(data) {
    if (data.type === "hello") {
        if (data.game) {
            mergeGame(data.game);
            onReady();
        } else if (match) {
            onReady();
        } else if (isHost) {
            startHostedGame(Math.random() < 0.5 ? 'w' : 'b', selectedTimeControl());
        }
    } else if (data.type === "start") {
        if (!isHost) {
            loadGame(data.game, oppositeOf(data.game.color));
            onReady();
        }
    } else if (!match || data.gameId !== match.id) {
        return; // about a game that has been replaced
    } else if (data.type === "move") {
        handleRemoteMove(data);
    } else if (data.type === "reject") {
        stopClock();
        outOfSync = true;
        refresh();
    } else if (data.type === "newGame") {
        if (!newGameRequested) {
            newGameOffered = true;
            refresh();
        } else if (isHost) {
            startHostedGame(oppositeOf(match.color), match.timeControl);
        }
    } else if (!isGameOver()) {
        if (data.type === "resign" || data.type === "timeout") {
            endGame({type: data.type, loser: oppositeOf(match.color)});
        } else if (data.type === "drawOffer" && data.ply === moveHistory.length) {
            drawOffer = "theirs";
            refresh();
        } else if (data.type === "drawAccept" && drawOffer === "mine" && data.ply === moveHistory.length) {
            endGame({type: "agreed"});
        }
    }
}

/* moves */

// plays a move and switches the clocks; moverTime is the mover's time left before any increment
function playMove(from, to, promotionPiece, moverTime) {
    let color = sideToMove();
    stopClock();
    if (processMove(from, to, promotionPiece)[0] === 0) {
        startClock();
        return false;
    }
    if (match.timeControl) {
        match.clocks[color] = moverTime;
    }
    drawOffer = null;
    startClock();
    return true;
}

function handleLocalMove(from, to, promotionPiece) {
    // a move made while disconnected would never reach the opponent
    if (!canPlay() || !isMyTurn()) {
        return false;
    }
    let timeLeft = remainingTime(match.color);
    if (match.timeControl && timeLeft === 0) {
        checkFlag();
        return false;
    }
    let clock = match.timeControl ? timeLeft + match.timeControl.increment * 1000 : 0;
    if (!playMove(from, to, promotionPiece, clock)) {
        return false;
    }
    send({type: "move", gameId: match.id, from, to, promotionPiece, clock});
    refresh();
    return true;
}

function handleRemoteMove({from, to, promotionPiece, clock}) {
    // a move can still be on its way when this player ends the game
    if (isGameOver()) {
        return;
    }
    if (isMyTurn() || !Number.isInteger(from) || !Number.isInteger(to)
            || !playMove(from, to, promotionPiece, Number(clock) || 0)) {
        send({type: "reject", gameId: match.id});
        stopClock();
        outOfSync = true;
    }
    refresh();
}

/* display */

function statusText() {
    if (!match) {
        return notice || "Invite a friend, or join with their link.";
    }
    if (isGameOver()) {
        return notice && !connected ? resultText() + ". " + notice : resultText();
    }
    if (notice) {
        return notice;
    }
    let status = (isMyTurn() ? "Your turn" : "Opponent's turn") + " (you are " + colorName(match.color) + ")";
    if (moveHistory.at(-1)?.notation.endsWith("+")) {
        status += " - check";
    }
    return status;
}

function offerText() {
    if (newGameOffered) {
        return "Your opponent wants a new game.";
    } else if (newGameRequested) {
        return "Waiting for your opponent to accept.";
    } else if (drawOffer === "theirs") {
        return "Your opponent offers a draw. Accept it, or make a move to decline.";
    } else if (drawOffer === "mine") {
        return "Draw offered.";
    }
    return "";
}

function renderPlayer(element, color, label) {
    element.querySelector(".player-name").innerText = label + " (" + colorName(color) + ")";
    let captured = moveHistory.map(move => move.captured).filter(piece => piece && piece[0] !== color);
    captured.sort((a, b) => "qrbnp".indexOf(a[1]) - "qrbnp".indexOf(b[1]));
    element.querySelector(".captured").replaceChildren(...captured.map(piece => createPieceImage(piece, "piece/")));
}

function renderClocks() {
    for (let [selector, color] of playerColors()) {
        let clock = document.querySelector(selector + " .clock");
        clock.hidden = !match?.timeControl;
        if (match?.timeControl) {
            clock.innerText = formatTime(remainingTime(color));
            clock.classList.toggle("running", turnStartedAt !== null && color === sideToMove());
        }
    }
}

function playerColors() {
    let mine = match?.color ?? 'w';
    return [["#opponent", oppositeOf(mine)], ["#you", mine]];
}

function renderMoveList() {
    let list = document.querySelector("#moves");
    let rows = [];
    for (let i = 0; i < moveHistory.length; i += 2) {
        let item = document.createElement("li");
        for (let move of moveHistory.slice(i, i + 2)) {
            let span = document.createElement("span");
            span.innerText = move.notation;
            item.appendChild(span);
        }
        rows.push(item);
    }
    list.replaceChildren(...rows);
    list.scrollTop = list.scrollHeight;
}

// redraws the page from the current game
function refresh() {
    document.querySelector("#main").hidden = !match;
    document.querySelector("#status").innerText = statusText();
    document.querySelector("#offer").innerText = match ? offerText() : "";
    if (match) {
        renderBoard();
        renderMoveList();
        playerColors().forEach(([selector, color], i) => renderPlayer(document.querySelector(selector), color, i ? "You" : "Opponent"));
        renderClocks();
    }
    let playing = canPlay();
    resignButton.hidden = !playing;
    // a draw is offered while the opponent is to move, so an offer and a move cannot cross
    drawButton.hidden = !playing || moveHistory.length < 2 || (isMyTurn() && drawOffer !== "theirs");
    drawButton.disabled = drawOffer === "mine";
    drawButton.innerText = drawOffer === "theirs" ? "accept draw" : "offer draw";
    newGameButton.hidden = !match || !connected || !isGameOver();
    newGameButton.disabled = newGameRequested;
    newGameButton.innerText = newGameOffered ? "accept new game" : "new game";
    leaveButton.hidden = !match || connected;
    save();
}

resignButton.addEventListener("click", () => {
    // the game can end while the confirm box is open, so check again after it
    if (confirm("Resign this game?") && canPlay()) {
        send({type: "resign", gameId: match.id});
        endGame({type: "resign", loser: match.color});
    }
});

drawButton.addEventListener("click", () => {
    if (!canPlay()) {
        return;
    }
    if (drawOffer === "theirs") {
        send({type: "drawAccept", gameId: match.id, ply: moveHistory.length});
        endGame({type: "agreed"});
    } else if (!isMyTurn()) {
        drawOffer = "mine";
        send({type: "drawOffer", gameId: match.id, ply: moveHistory.length});
        refresh();
    }
});

// a new game starts, with colors swapped, once both players have asked for it
newGameButton.addEventListener("click", () => {
    if (newGameOffered && isHost) {
        startHostedGame(oppositeOf(match.color), match.timeControl);
    } else {
        newGameRequested = !newGameOffered;
        send({type: "newGame", gameId: match.id});
        refresh();
    }
});

leaveButton.addEventListener("click", () => {
    if (confirm("Leave this game? It cannot be resumed afterwards.")) {
        closeConnection();
        match = null;
        notice = "";
        resetOffers();
        initGame(START_FEN);
        showSignaling();
        refresh();
    }
});

window.addEventListener("pagehide", save);

setInterval(() => {
    if (match?.timeControl) {
        checkFlag();
        renderClocks();
    }
}, 200);
