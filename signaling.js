// The connect panel: making and joining invites.
const signaling = document.querySelector("#signaling");
const timeControlSelect = document.querySelector("#time-control");

function selectedTimeControl() {
    if (!timeControlSelect.value) {
        return null;
    }
    let [minutes, increment] = timeControlSelect.value.split("+").map(Number);
    return {minutes, increment};
}

function showStep(name) {
    for (let step of signaling.querySelectorAll("[data-step]")) {
        step.hidden = step.dataset.step !== name;
    }
}

function showSignaling() {
    signaling.hidden = false;
    // a game being resumed keeps its own clock settings
    document.querySelector("#time-control-row").hidden = match !== null;
    showStep("start");
}

function hideSignaling() {
    signaling.hidden = true;
}

function setMessage(message) {
    document.querySelector("#signaling-message").innerText = message;
}

async function join(text) {
    setMessage("Creating the reply code...");
    try {
        document.querySelector("#reply-code").value = await acceptInvite(text);
        showStep("guest");
        setMessage("");
    } catch {
        setMessage("That invite could not be read. Copy all of it and try again.");
    }
}

document.querySelector("#create-invite").addEventListener("click", async () => {
    showStep(null);
    setMessage("Creating the invite...");
    try {
        let code = await createInvite();
        document.querySelector("#invite-link").value = location.href.split("#")[0] + "#offer=" + code;
        document.querySelector("#reply-input").value = "";
        showStep("host");
        setMessage("");
    } catch {
        showStep("start");
        setMessage("This browser could not create an invite.");
    }
});

document.querySelector("#join").addEventListener("click", () => join(document.querySelector("#invite-input").value));

document.querySelector("#connect").addEventListener("click", async () => {
    try {
        await acceptReply(document.querySelector("#reply-input").value);
        setMessage("Connecting...");
    } catch {
        setMessage("That reply code could not be used. Copy all of it and try again.");
    }
});

for (let button of signaling.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
        let field = document.querySelector(button.dataset.copy);
        try {
            await navigator.clipboard.writeText(field.value);
            button.innerText = "copied";
            setTimeout(() => button.innerText = "copy", 1500);
        } catch {
            field.select(); // clipboard access is blocked: copy by hand
        }
    });
}

for (let button of signaling.querySelectorAll("[data-back]")) {
    button.addEventListener("click", () => {
        closeConnection();
        setMessage("");
        showSignaling();
    });
}

// an invite link opens the page with the offer after the #
function joinFromLink() {
    if (location.hash.startsWith("#offer=") && !connected) {
        let code = location.hash;
        history.replaceState(null, "", location.pathname + location.search);
        showSignaling();
        join(code);
    }
}

window.addEventListener("hashchange", joinFromLink);
restoreSavedGame();
showSignaling();
joinFromLink();
