## Play Now

[Live Chess Game](https://hemaprakashreddy1.github.io/ChessRTC)

Two-player chess in the browser. Moves go directly between the two players over WebRTC, with no game server.

## How to connect

1. One player picks a time control, clicks **create invite link** and sends the link.
2. The friend opens the link and sends back the reply code it shows.
3. The first player pastes the reply code and clicks **connect**.

If the connection drops, both keep their pages open and repeat these steps to resume.
A reload in the same tab keeps the game too.

Some networks cannot connect with STUN alone and need a TURN server (see `rtc_handling.js`).

## Run locally

    python -m http.server 8000

Then open http://localhost:8000.

## Tests

    node --test test/game_test.js
    cd test && bash test.sh < test_case/test_cases.txt

`test/replay_game.html` steps through recorded games.
