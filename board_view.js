// Draws a board array from chess.js. Shared by the game and the replay page.
const PIECE_NAMES = {p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king"};

function createPieceImage(piece, piecePath) {
    let img = document.createElement("img");
    img.src = piecePath + piece + ".svg";
    img.alt = (piece[0] === 'w' ? "white " : "black ") + PIECE_NAMES[piece[1]];
    img.draggable = false;
    return img;
}

function createBoardView(element, piecePath, onSquareClick) {
    let squares = [];
    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            let square = document.createElement("button");
            square.type = "button";
            square.className = `square ${(i + j) % 2 === 0 ? "white" : "black"} cell-${i}${j}`;
            square.addEventListener("click", () => onSquareClick?.(i * 10 + j));
            squares.push(square);
        }
    }
    let flipped = null;

    function render({board, flip = false, selected = null, targets = [], lastMove = [], check = null}) {
        if (flip !== flipped) {
            flipped = flip;
            element.replaceChildren(...(flip ? [...squares].reverse() : squares));
        }
        squares.forEach((square, index) => {
            let i = Math.floor(index / 8), j = index % 8;
            let position = i * 10 + j;
            let piece = board[i][j];
            // redraw the image only when the piece changes, to avoid flicker
            if (square.dataset.piece !== piece) {
                square.dataset.piece = piece;
                square.replaceChildren(...(piece ? [createPieceImage(piece, piecePath)] : []));
            }
            let name = String.fromCharCode(97 + j) + (8 - i);
            square.setAttribute("aria-label", piece ? name + " " + square.firstChild.alt : name);
            // coordinates go along the left and bottom edges, whichever way the board faces
            square.dataset.rank = j === (flip ? 7 : 0) ? 8 - i : "";
            square.dataset.file = i === (flip ? 0 : 7) ? name[0] : "";
            square.classList.toggle("selected", position === selected);
            square.classList.toggle("target", targets.includes(position));
            square.classList.toggle("capture", targets.includes(position) && piece !== "");
            square.classList.toggle("last-move", lastMove.includes(position));
            square.classList.toggle("check", position === check);
        });
    }
    return {render};
}
