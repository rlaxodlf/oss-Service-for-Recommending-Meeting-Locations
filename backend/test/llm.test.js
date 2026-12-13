// services/llm.js를 진짜 LLM 대신 이 파일이 띄운 가짜 서버로 시험한다
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

// 가짜 서버가 다음 요청에 할 행동을 차례로 넣어 둔다
let plan = [];
let requests = [];
const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
        requests.push(JSON.parse(body));
        const step = plan.shift() ?? { status: 200, content: "{}" };
        setTimeout(() => {
            res.writeHead(step.status, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ choices: [{ message: { content: step.content ?? "" } }] }));
        }, step.delay ?? 0);
    });
});

let llm;

test.before(async () => {
    await new Promise((resolve) => server.listen(0, resolve));
    process.env.LLM_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.LLM_MODEL = "test-model";
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_TIMEOUT_MS = "4000";
    llm = require("../services/llm");
});

test.after(() => {
    server.closeAllConnections();
    server.close();
});

test.beforeEach(() => {
    plan = [];
    requests = [];
});

test("JSON 답을 객체로 돌려주고, reasoning_effort와 response_format을 보낸다", async () => {
    plan = [{ status: 200, content: '{"constraints": []}' }];
    assert.deepEqual(await llm.askJson("규칙", "문장"), { constraints: [] });
    assert.equal(requests[0].reasoning_effort, "low");
    assert.deepEqual(requests[0].response_format, { type: "json_object" });
    assert.equal(requests[0].messages[0].role, "system");
});

test("```json 코드 블록으로 감싼 답도 읽는다", async () => {
    plan = [{ status: 200, content: '```json\n{"ok": true}\n```' }];
    assert.deepEqual(await llm.askJson("규칙", "문장"), { ok: true });
});

test("429면 기다렸다가 다시 시도한다", async () => {
    plan = [{ status: 429 }, { status: 200, content: '{"ok": true}' }];
    assert.deepEqual(await llm.askJson("규칙", "문장"), { ok: true });
    assert.equal(requests.length, 2);
});

test("너무 오래 걸리면 timeout 오류다", async () => {
    plan = [{ status: 200, content: "{}", delay: 6000 }];
    await assert.rejects(llm.askJson("규칙", "문장"), (error) => error.kind === "timeout");
});

test("429가 계속되면 정해진 시간 안에 busy나 timeout으로 끝난다", async () => {
    plan = [{ status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }];
    const started = Date.now();
    await assert.rejects(llm.askJson("규칙", "문장"), (error) => ["busy", "timeout"].includes(error.kind));
    assert.ok(Date.now() - started < 4500, "전체 제한 시간을 넘기면 안 된다");
});

test("답이 JSON이 아니면 failed 오류다", async () => {
    plan = [{ status: 200, content: "목요일 16시 이후입니다" }];
    await assert.rejects(llm.askJson("규칙", "문장"), (error) => error.kind === "failed");
});

test("키가 없으면 not_configured 오류다", async () => {
    const key = process.env.LLM_API_KEY;
    delete process.env.LLM_API_KEY;
    try {
        await assert.rejects(llm.askJson("규칙", "문장"), (error) => error.kind === "not_configured");
    } finally {
        process.env.LLM_API_KEY = key;
    }
});

test("image를 주면 문장과 이미지를 함께 보낸다", async () => {
    plan = [{ status: 200, content: '{"ok": true}' }];
    await llm.askJson("규칙", "문장", { image: "data:image/png;base64,AAAA" });
    assert.deepEqual(requests[0].messages[1].content, [
        { type: "text", text: "문장" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }
    ]);
});
