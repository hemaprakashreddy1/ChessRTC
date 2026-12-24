const offer_button = document.querySelector("#create-offer");
const answer_button = document.querySelector("#create-answer");
const set_answer_button = document.querySelector("#set-answer");
const answer_input = document.querySelector("#answer-input");
const set_answer_input = document.querySelector("#set-answer-input");
const copy_button = document.querySelector("#copy-sdp");
const resign_button = document.querySelector("#resign");
const new_game_button = document.querySelector("#new-game");

const config = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        // STUN alone cannot connect some networks. Add a TURN server here for those:
        // { urls: "turn:your.turn.server:3478", username: "...", credential: "..." },
    ],
    iceCandidatePoolSize: 0,
};

let localConnection = new RTCPeerConnection(config);

let dataChannel = null;
let gameStarted = false;
let outOfSync = false;
let connectionLost = false;
let newGameRequested = false; // by this player
let newGameOffered = false; // by the opponent
let resultMessage = "";

const drawMessages = {
    3: "draw by stalemate",
    4: "draw by the fifty move rule",
    5: "draw by threefold repetition",
    6: "draw by insufficient material",
};

function setStatus(message) {
    document.querySelector("#status").innerText = message;
}

function colorName(color) {
    return color === 'w' ? "white" : "black";
}

function oppositeOf(color) {
    return color === 'w' ? 'b' : 'w';
}

function isGameOver() {
    return getGameState() !== 0 || outOfSync;
}

function isConnected() {
    return !connectionLost && dataChannel !== null && dataChannel.readyState === "open";
}

function send(message) {
    if (isConnected()) {
        dataChannel.send(JSON.stringify(message));
    }
}

// redraws the status line and the buttons from the current game and connection
function updateStatus() {
    if (!gameStarted) {
        return;
    }
    let status;
    if (isGameOver()) {
        status = resultMessage;
    } else {
        status = (myTurn ? "Your turn" : "Opponent's turn") + " (you are " + colorName(positionColor) + ")";
        let toMove = myTurn ? positionColor : oppositeOf(positionColor);
        if (isCheck(toMove === 'w' ? whiteKingPosition : blackKingPosition, toMove)) {
            status += " - check";
        }
    }
    if (connectionLost) {
        status = isGameOver() ? status + ". Opponent disconnected." : "Opponent disconnected. Reload to start again.";
    } else if (newGameOffered) {
        status += ". Your opponent wants a new game.";
    } else if (newGameRequested) {
        status += ". Waiting for your opponent to accept.";
    }
    setStatus(status);

    resign_button.hidden = isGameOver() || connectionLost;
    new_game_button.hidden = !isGameOver() || connectionLost;
    new_game_button.disabled = newGameRequested;
    new_game_button.innerText = newGameOffered ? "accept new game" : "new game";
}

function startGame(color) {
    if (gameStarted) {
        initGame(START_FEN);
    }
    gameStarted = true;
    outOfSync = false;
    newGameRequested = false;
    newGameOffered = false;
    resultMessage = "";
    setColorTurn(color, color === 'w');
    updateStatus();
}

function markOutOfSync() {
    outOfSync = true;
    resultMessage = "The two boards are out of sync. Start a new game.";
    updateStatus();
}

function connectionClosed() {
    if (connectionLost) {
        return;
    }
    connectionLost = true;
    if (gameStarted) {
        updateStatus();
    } else {
        setStatus("Connection failed. Reload both pages and try again.");
    }
}

function createDataChannel(channel, isAnswerer) {
    dataChannel = channel;

    dataChannel.onopen = () => {
        document.querySelector("#signaling").remove();
        document.querySelector("#main").style.display = "block";
        // only the answering side picks the colors
        if (isAnswerer) {
            generatePositionColor();
        }
    };

    dataChannel.onclose = connectionClosed;

    dataChannel.onmessage = e => {
        let data;
        try {
            data = JSON.parse(e.data);
        } catch {
            return;
        }
        if (data.type === "positionColor") {
            if (!isAnswerer && !gameStarted && (data.message === 'w' || data.message === 'b')) {
                startGame(data.message);
            }
        } else if (!gameStarted) {
            return;
        } else if (data.type === "move") {
            handleMoveMessage(data.message);
        } else if (data.type === "reject") {
            markOutOfSync();
        } else if (data.type === "resign") {
            if (!isGameOver()) {
                resignGame();
                resultMessage = colorName(positionColor) + " won by resignation";
                updateStatus();
            }
        } else if (data.type === "newGame") {
            if (newGameRequested) {
                startGame(oppositeOf(positionColor));
            } else {
                newGameOffered = true;
                updateStatus();
            }
        }
    };
}

function handleMoveMessage(message) {
    // a move can still be on its way when this player resigns
    if (isGameOver()) {
        return;
    }
    let from = Number(message?.from);
    let to = Number(message?.to);
    if (myTurn || !Number.isInteger(from) || !Number.isInteger(to)
            || !handleRemoteMove(from, to, message.promotionPiece)) {
        send({type: "reject"});
        markOutOfSync();
    }
}

// shows an accepted move on the board and records the result if it ended the game
function showMove(result, moves, moverColor) {
    myTurn = !myTurn;
    for (let move of moves) {
        let [fromPosition, toPosition, capturePosition, , toPiece] = move;
        let moveElems = [getSquareByPosition(fromPosition), getSquareByPosition(toPosition), getSquareByPosition(capturePosition), generatePiece(toPiece)];
        applyMove(moveElems);
    }
    if (result === 2) {
        resultMessage = colorName(moverColor) + " won by checkmate";
    } else if (result > 2) {
        resultMessage = drawMessages[result];
    }
    updateStatus();
}

function handleRemoteMove(from, to, promotionPiece) {
    let [res, moves] = processMove(from, to, promotionPiece);
    if (res === 0) {
        return false;
    }
    showMove(res, moves, oppositeOf(positionColor));
    return true;
}

function handleLocalMove(from, to, promotionPiece) {
    // a move made now would never reach the opponent
    if (!isConnected() || outOfSync) {
        return false;
    }
    let [res, moves] = processMove(from, to, promotionPiece);
    if (res === 0) {
        return false;
    }
    send({type: "move", message: {from, to, promotionPiece}});
    showMove(res, moves, positionColor);
    return true;
}

function generatePositionColor() {
    let color = Math.random() < 0.5 ? 'w' : 'b';
    send({type: "positionColor", message: oppositeOf(color)});
    startGame(color);
}

resign_button.addEventListener("click", () => {
    // the game can end while the confirm box is open, so check again after it
    if (confirm("Resign this game?") && !isGameOver() && isConnected()) {
        resignGame();
        resultMessage = colorName(oppositeOf(positionColor)) + " won by resignation";
        send({type: "resign"});
        updateStatus();
    }
});

// a new game starts, with colors swapped, once both players have asked for it
new_game_button.addEventListener("click", () => {
    send({type: "newGame"});
    if (newGameOffered) {
        startGame(oppositeOf(positionColor));
    } else {
        newGameRequested = true;
        updateStatus();
    }
});

localConnection.ondatachannel = e => {
    createDataChannel(e.channel, true);
};

localConnection.onconnectionstatechange = () => {
    let state = localConnection.connectionState;
    if (state === "failed" || state === "closed") {
        connectionClosed();
    } else if (state === "disconnected") {
        // this state can recover by itself
        setStatus("Connection interrupted. Trying to reconnect...");
    } else if (state === "connected") {
        updateStatus();
    }
};

localConnection.onicegatheringstatechange = () => {
    if (localConnection.iceGatheringState === "complete") {
        let description = localConnection.localDescription;
        document.querySelector("#sdp").textContent = JSON.stringify(description);
        copy_button.hidden = false;
        copy_button.innerText = "copy " + description.type;
        setStatus("Copy the " + description.type + " and send it to your friend.");
    }
};

copy_button.addEventListener("click", async () => {
    let sdp = document.querySelector("#sdp");
    try {
        await navigator.clipboard.writeText(sdp.textContent);
        copy_button.innerText = "copied";
    } catch {
        // clipboard access is blocked: select the text so it can be copied by hand
        getSelection().selectAllChildren(sdp);
    }
});

function parseDescription(text, type) {
    let description = JSON.parse(text);
    if (description?.type !== type) {
        throw new Error("not an " + type);
    }
    return description;
}

function setSignalingDisabled(disabled, elements) {
    for (let element of elements) {
        element.disabled = disabled;
    }
}

const allSignaling = [offer_button, answer_button, answer_input, set_answer_button, set_answer_input];

offer_button.addEventListener("click", async () => {
    setSignalingDisabled(true, [offer_button, answer_button, answer_input]);
    setStatus("Creating the offer...");
    createDataChannel(localConnection.createDataChannel("chat", {ordered: true}), false);
    let offer = await localConnection.createOffer();
    await localConnection.setLocalDescription(offer);
});

answer_button.addEventListener("click", async () => {
    setSignalingDisabled(true, allSignaling);
    try {
        await localConnection.setRemoteDescription(parseDescription(answer_input.value, "offer"));
        answer_input.value = '';
        setStatus("Creating the answer...");
        let answer = await localConnection.createAnswer();
        await localConnection.setLocalDescription(answer);
    } catch {
        setSignalingDisabled(false, allSignaling);
        setStatus("That offer could not be read. Copy all of it and paste it again.");
    }
});

set_answer_button.addEventListener("click", async () => {
    set_answer_button.disabled = true;
    try {
        await localConnection.setRemoteDescription(parseDescription(set_answer_input.value, "answer"));
        set_answer_input.value = '';
        setStatus("Connecting...");
    } catch {
        set_answer_button.disabled = false;
        setStatus("That answer could not be used. Create an offer first, then paste the whole answer.");
    }
});
