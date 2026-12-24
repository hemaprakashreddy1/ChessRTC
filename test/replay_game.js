// Steps through recorded games. Arrow keys move, "n" and "b" change the game.
let games = [];
let currentGame = 0;
let currentPos = 0;
let positions = []; // the board and the last move after each ply
const view = createBoardView(document.querySelector("#board"), "../piece/");

function buildPositions(recordedMoves) {
    let current = initChessBoard(START_FEN.split(" ")[0]);
    let result = [{board: current, lastMove: []}];
    for (let move of recordedMoves) {
        let next = current.map(rank => [...rank]);
        for (let part of move) {
            let [from, to, capture] = part;
            // chess.js moves have six fields; older recordings have the placed piece fourth
            let piece = part.length >= 6 ? part[4] : part[3];
            next[row(from)][column(from)] = "";
            next[row(capture)][column(capture)] = "";
            next[row(to)][column(to)] = piece;
        }
        current = next;
        result.push({board: current, lastMove: [move[0][0], move[0][1]]});
    }
    return result;
}

function showPosition() {
    view.render(positions[currentPos]);
    document.querySelector("#game-no").innerText =
        "game " + (currentGame + 1) + " / " + games.length + ", move " + currentPos + " / " + (positions.length - 1);
}

function showGame(index) {
    if (index < 0 || index >= games.length) {
        return;
    }
    currentGame = index;
    currentPos = 0;
    positions = buildPositions(games[index].currentGame);
    showPosition();
}

function step(by) {
    currentPos = Math.min(Math.max(currentPos + by, 0), positions.length - 1);
    showPosition();
}

document.querySelector("#start-game").addEventListener("click", () => {
    try {
        games = JSON.parse(document.querySelector("#game-input").value).games;
        showGame(0);
    } catch {
        alert("That is not a recorded games file.");
        return;
    }
    document.querySelector("#input-handling").hidden = true;
    document.querySelector("#main").hidden = false;
});

const keys = {
    ArrowRight: () => step(1),
    ArrowLeft: () => step(-1),
    n: () => showGame(currentGame + 1),
    b: () => showGame(currentGame - 1),
};
document.addEventListener("keydown", event => {
    if (positions.length) {
        keys[event.key]?.();
    }
});
for (let button of document.querySelectorAll("[data-key]")) {
    button.addEventListener("click", () => keys[button.dataset.key]());
}
