// 오류 처리기 시험: 요청 잘못은 4xx, 그 밖의 오류는 500
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { errorHandler } = require("../middleware/errorHandler");

async function call(setup, send) {
    const app = express();
    setup(app);
    app.use(errorHandler);
    const server = app.listen(0);
    try {
        const { port } = server.address();
        const res = await fetch(`http://127.0.0.1:${port}/x`, send);
        return { status: res.status, body: await res.json() };
    } finally {
        server.close();
    }
}

test("깨진 JSON을 보내면 500이 아니라 400이다", async () => {
    const r = await call(app => { app.use(express.json()); app.post("/x", (q, s) => s.json({})); },
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{깨진" });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /JSON/);
});

test("본문이 너무 크면 413이다", async () => {
    const r = await call(app => { app.use(express.json({ limit: "10b" })); app.post("/x", (q, s) => s.json({})); },
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ a: "x".repeat(100) }) });
    assert.equal(r.status, 413);
});

test("예상하지 못한 오류는 500이고 내부 내용을 내보내지 않는다", async () => {
    const original = console.error;
    console.error = () => {};
    try {
        const r = await call(app => app.get("/x", () => { throw new Error("비밀 경로 /etc/secret"); }));
        assert.equal(r.status, 500);
        assert.doesNotMatch(JSON.stringify(r.body), /secret/);
    } finally {
        console.error = original;
    }
});
