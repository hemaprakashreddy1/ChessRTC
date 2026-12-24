// Plays moves through processMove, which the perft script skips.
// Run from the repository root: node --test test/game_test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "chess.js"), "utf8");

function newGame(fen) {
    const context = vm.createContext({});
    vm.runInContext(source, context);
    const run = code => vm.runInContext(code, context);
    if (fen) {
        run(`initGame("${fen}")`);
    }
    const square = name => (8 - Number(name[1])) * 10 + name.charCodeAt(0) - 97;
    // plays moves such as "e2e4" or "a7a8q" and returns the result of the last one
    const play = (...moves) => {
        let result;
        for (const move of moves) {
            const color = run("whiteMove") ? "w" : "b";
            const promotion = move[4] ? color + move[4] : "";
            result = run(`processMove(${square(move.slice(0, 2))}, ${square(move.slice(2, 4))}, "${promotion}")[0]`);
            assert.notStrictEqual(result, 0, "illegal move " + move);
        }
        return result;
    };
    return {play, run, fen: () => run("getFen()")};
}

test("black can checkmate", () => {
    assert.strictEqual(newGame().play("f2f3", "e7e5", "g2g4", "d8h4"), 2);
});

test("white can checkmate", () => {
    assert.strictEqual(newGame().play("e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"), 2);
});

test("black can stalemate white", () => {
    assert.strictEqual(newGame("8/8/8/8/8/5k2/4q3/7K b - - 0 1").play("e2f2"), 3);
});

test("halfmove clock counts quiet moves", () => {
    const game = newGame();
    game.play("g1f3", "g8f6");
    assert.match(game.fen(), / 2 2$/);
});

test("en passant square round trips through FEN", () => {
    const game = newGame();
    game.play("e2e4");
    assert.strictEqual(game.fen().split(" ")[3], "e3");
    newGame("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1").play("e5d6");
});

test("capturing a rook with a rook removes both castling rights", () => {
    const game = newGame("4k2r/8/8/8/8/8/8/4K2R w Kk - 0 1");
    game.play("h1h8");
    assert.strictEqual(game.fen().split(" ")[2], "-");
});

test("draw by the fifty move rule", () => {
    assert.strictEqual(newGame("4k3/8/8/8/8/8/8/R3K3 w - - 99 80").play("a1a2"), 4);
});

test("checkmate wins over the fifty move rule", () => {
    assert.strictEqual(newGame("6k1/5ppp/8/8/8/8/8/R5K1 w - - 99 80").play("a1a8"), 2);
});

test("draw by threefold repetition", () => {
    const game = newGame();
    const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
    assert.strictEqual(game.play(...shuffle, ...shuffle.slice(0, 3)), 1);
    assert.strictEqual(game.play("f6g8"), 5);
});

test("an unusable en passant square does not hide a repetition", () => {
    const game = newGame();
    const shuffle = ["g8f6", "g1f3", "f6g8", "f3g1"];
    assert.strictEqual(game.play("e2e4", ...shuffle, ...shuffle), 5);
});

test("draw by insufficient material", () => {
    assert.strictEqual(newGame("4k3/8/8/8/8/8/3r4/4K3 w - - 0 1").play("e1d2"), 6);
    assert.strictEqual(newGame("2b1k3/8/8/8/8/8/3r4/2B1K3 w - - 0 1").play("e1d2"), 1);
    assert.strictEqual(newGame("5bk1/8/8/8/8/8/3r4/2B1K3 w - - 0 1").play("e1d2"), 6);
});

test("no moves after the players end the game", () => {
    const game = newGame();
    game.run("stopGame()");
    assert.strictEqual(game.run("processMove(64, 44, '')[0]"), 0);
});

test("moves are recorded in algebraic notation", () => {
    const game = newGame();
    game.play("e2e4", "d7d5", "e4d5", "g8f6", "f1b5", "c7c6", "d5c6", "d8b6", "c6b7", "b8d7", "b7a8q", "e7e6", "g1f3", "f8e7", "a2a3", "e8g8");
    assert.deepStrictEqual(JSON.parse(game.run("JSON.stringify(moveHistory.map(m => m.notation))")),
        ["e4", "d5", "exd5", "Nf6", "Bb5+", "c6", "dxc6", "Qb6", "cxb7+", "Nbd7", "bxa8=Q", "e6", "Nf3", "Be7", "a3", "O-O"]);
});

test("notation tells apart two pieces that reach the same square", () => {
    const notation = (fen, move) => {
        const game = newGame(fen);
        game.play(move);
        return game.run("moveHistory[0].notation");
    };
    assert.strictEqual(notation("4k3/8/8/8/8/8/4K3/R6R w - - 0 1", "a1d1"), "Rad1");
    assert.strictEqual(notation("4k3/8/8/R7/8/8/4K3/R7 w - - 0 1", "a1a3"), "R1a3");
});
