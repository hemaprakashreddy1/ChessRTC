// The peer connection. Offers and answers are exchanged by hand, as compact text codes.
const config = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        // STUN alone cannot connect some networks. Add a TURN server here for those:
        // { urls: "turn:your.turn.server:3478", username: "...", credential: "..." },
    ],
};
const ICE_TIMEOUT_MS = 5000;

let localConnection = null;
let dataChannel = null;
let isHost = false; // the player who made the offer of the current connection

function closeConnection() {
    if (dataChannel) {
        dataChannel.onopen = dataChannel.onclose = dataChannel.onmessage = null;
        dataChannel = null;
    }
    if (localConnection) {
        localConnection.onconnectionstatechange = localConnection.ondatachannel = null;
        localConnection.close();
        localConnection = null;
    }
}

function connectionLost() {
    closeConnection();
    onConnectionLost();
}

function newConnection() {
    closeConnection();
    let connection = new RTCPeerConnection(config);
    connection.onconnectionstatechange = () => {
        let state = connection.connectionState;
        if (state === "failed" || state === "closed") {
            connectionLost();
        } else if (state === "disconnected") {
            onConnectionInterrupted(); // this state can recover by itself
        } else if (state === "connected") {
            onConnectionRecovered();
        }
    };
    localConnection = connection;
    return connection;
}

function useChannel(channel) {
    dataChannel = channel;
    channel.onopen = onChannelOpen;
    channel.onclose = connectionLost;
    channel.onmessage = e => {
        try {
            onMessage(JSON.parse(e.data));
        } catch (error) {
            console.error("bad message from the other player", error);
        }
    };
}

function send(message) {
    if (dataChannel?.readyState === "open") {
        dataChannel.send(JSON.stringify(message));
    }
}

async function encodeDescription(description) {
    let stream = new Blob([JSON.stringify(description)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    let bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// accepts a bare code or a whole invite link
async function decodeDescription(text, type) {
    let code = text.replace(/\s/g, "").split("#offer=").pop().replaceAll("-", "+").replaceAll("_", "/");
    let bytes = Uint8Array.from(atob(code), c => c.charCodeAt(0));
    let stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    let description = JSON.parse(await new Response(stream).text());
    if (description?.type !== type) {
        throw new Error("not an " + type);
    }
    return description;
}

// waits for the network addresses to be collected, but not forever
function gatheredDescription(connection) {
    return new Promise(resolve => {
        let done = () => resolve(encodeDescription(connection.localDescription));
        connection.addEventListener("icegatheringstatechange", () => {
            if (connection.iceGatheringState === "complete") {
                done();
            }
        });
        if (connection.iceGatheringState === "complete") {
            done();
        }
        setTimeout(done, ICE_TIMEOUT_MS);
    });
}

async function createInvite() {
    let connection = newConnection();
    isHost = true;
    useChannel(connection.createDataChannel("chess", {ordered: true}));
    await connection.setLocalDescription(await connection.createOffer());
    return gatheredDescription(connection);
}

async function acceptInvite(text) {
    let offer = await decodeDescription(text, "offer");
    let connection = newConnection();
    isHost = false;
    connection.ondatachannel = e => useChannel(e.channel);
    await connection.setRemoteDescription(offer);
    await connection.setLocalDescription(await connection.createAnswer());
    return gatheredDescription(connection);
}

async function acceptReply(text) {
    await localConnection.setRemoteDescription(await decodeDescription(text, "answer"));
}
