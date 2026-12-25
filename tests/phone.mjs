// Run from the project root with node tests/phone.mjs. No browser or network.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const noop = () => {};
const nodes = {};
const document = {
    getElementById: id => nodes[id] ??= {
        removeAttribute: noop, showModal() { this.open = true; }, close() { this.open = false; }
    }
};
const game = {
    window: { addEventListener: noop }, document, AbortController, setTimeout, clearTimeout,
    state: "menu", paused: false,
    beginMatch(mode) { assert.equal(mode, "pvp"); game.state = "play"; phone.sync(); },
    setPaused(value) { game.paused = value; phone.sync(); }
};
const setup = runInNewContext(readFileSync("src/js/phone.js", "utf8") + "\nsetupPhone", game);
const room = Object.assign(new EventEmitter(), {
    session: new EventEmitter(), players: new Map(), joinCode: "mock",
    view(id, view) { assert.equal(id, "red"); this.pad = view; },
    close() { this.closed = true; }
});
let loads = 0;
const phone = setup(async () => {
    loads++;
    return { createRoom: () => room, movement: input => input.axes };
});
const red = { id: "red", connected: true, source: "phone", name: "R" };
const send = playerId => room.emit("input", {
    playerId, source: "phone", input: { axes: [-0.4, 0.2], buttons: [0] }
});
const choose = target => room.emit("event", { playerId: "red", event: "choice", payload: { target } });

nodes["phone-pair"].onclick();
assert.equal(loads, 0);
await nodes["phone-connect"].onclick();
room.players.set(red.id, red);
room.session.emit("state");
choose("START MATCH");
assert.equal(room.pad.layout, "compact");
send("red");
assert.deepEqual([...phone.stick], [-0.4, 0.2]);
room.session.emit("disconnected");
assert.equal(phone.stick, null);
assert.ok(game.paused);
room.session.emit("state");
assert.equal(room.pad.choices[0].label, "RESUME");
choose("RESUME");
send("blue");
room.emit("event", { playerId: "blue", event: "controller-leave", payload: { playerId: "red" } });
assert.ok(!room.closed);
assert.equal(phone.stick, null);
send("red");
assert.ok(phone.stick);
room.players.delete("red");
room.players.set("new", { ...red, id: "new" });
room.session.emit("state");
assert.ok(room.closed);
assert.equal(phone.stick, null);
