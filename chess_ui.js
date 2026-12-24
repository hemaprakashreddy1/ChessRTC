// The board of the current game: selecting, moving and promoting.
const boardElement = document.querySelector("#board");
const boardView = createBoardView(boardElement, "piece/", handleSquareClick);
let selectedSquare = null;

function targetSquares(from) {
    if (from === null) {
        return [];
    }
    return legalMoves(getPiece(from)[0])[row(from)][column(from)].map(move => move[0][1]);
}

function renderBoard() {
    // a selection is kept only while it can still be moved
    if (selectedSquare !== null && !(canPlay() && isMyTurn() && isCurrentMovePiece(selectedSquare))) {
        selectedSquare = null;
    }
    let toMove = whiteMove ? 'w' : 'b';
    let kingPosition = whiteMove ? whiteKingPosition : blackKingPosition;
    let lastMove = moveHistory.at(-1);
    boardView.render({
        board,
        flip: match?.color === 'b',
        selected: selectedSquare,
        targets: targetSquares(selectedSquare),
        lastMove: lastMove ? [lastMove.from, lastMove.to] : [],
        check: isCheck(kingPosition, toMove) ? kingPosition : null,
    });
    if (!canPlay() || !isMyTurn()) {
        closePromotionWindow();
    }
}

function handleSquareClick(position) {
    if (!canPlay() || !isMyTurn()) {
        return;
    }
    if (selectedSquare !== null && targetSquares(selectedSquare).includes(position)) {
        let from = selectedSquare;
        selectedSquare = null;
        // only a pawn is promoted: a queen's own moves would also match "queen" here
        if (getPiece(from)[1] === 'p' && validateMove(from, position, match.color + 'q')[0]) {
            openPromotionWindow(from, position);
        } else {
            handleLocalMove(from, position, "");
        }
    } else if (isCurrentMovePiece(position) && position !== selectedSquare) {
        selectedSquare = position;
    } else {
        selectedSquare = null;
    }
    renderBoard();
}

function closePromotionWindow() {
    boardElement.querySelector(".transparent-window")?.remove();
}

function openPromotionWindow(from, to) {
    closePromotionWindow();
    let transparentWindow = document.createElement("div");
    transparentWindow.className = "transparent-window";
    let flexContainer = document.createElement("div");
    flexContainer.className = "flex-container";
    for (let type of ['q', 'r', 'b', 'n']) {
        let piece = match.color + type;
        let button = document.createElement("button");
        button.type = "button";
        button.className = "square white";
        button.appendChild(createPieceImage(piece, "piece/"));
        button.addEventListener("click", () => handleLocalMove(from, to, piece));
        flexContainer.appendChild(button);
    }
    transparentWindow.appendChild(flexContainer);
    // clicking anywhere, on a piece or outside, closes the window
    transparentWindow.addEventListener("click", () => transparentWindow.remove());
    boardElement.appendChild(transparentWindow);
}
