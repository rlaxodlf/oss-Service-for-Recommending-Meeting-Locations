// 시간표 캡처 분석: LLM 답 검증, 이미지 검사, 경로의 오류 처리를 가짜 LLM으로 시험한다
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const { parseScheduleImage, checkImage } = require("../services/scheduleParser");

// 1x1 PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const answer = (classes) => async () => ({ classes });

test("올바른 수업은 서버 형식(building)으로 돌려준다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { day: "mon", start: "10:30", end: "12:00", room: "한울관 301" },
        { day: "WED", start: "9:00", end: "10:15", room: " 새빛관 205 " }
    ]));
    assert.deepEqual(result.classes, [
        { day: "mon", start: "10:30", end: "12:00", building: "한울관 301" },
        { day: "wed", start: "09:00", end: "10:15", building: "새빛관 205" }
    ]);
    assert.equal(result.dropped, 0);
});

test("강의실이 없으면 ?로 두고, 틀린 수업은 버린다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { day: "tue", start: "13:00", end: "14:30" },
        { day: "funday", start: "10:00", end: "11:00", room: "A" },
        { day: "thu", start: "15:00", end: "14:00", room: "A" },
        { day: "fri", start: "25:00", end: "26:00", room: "A" },
        "수업",
        null
    ]));
    assert.deepEqual(result.classes, [{ day: "tue", start: "13:00", end: "14:30", building: "?" }]);
    assert.equal(result.dropped, 5);
});

test("같은 요일에 겹치는 수업은 먼저 나온 것만 남긴다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { day: "mon", start: "10:00", end: "12:00", room: "A" },
        { day: "mon", start: "11:00", end: "13:00", room: "B" },
        { day: "mon", start: "12:00", end: "13:00", room: "C" }
    ]));
    assert.deepEqual(result.classes.map((c) => c.building), ["A", "C"]);
    assert.equal(result.dropped, 1);
});

test("강의실을 모르는 수업은 같은 과목의 다른 요일 강의실을 쓴다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "어셈블리 프로그램설계", day: "mon", start: "15:00", end: "16:15", room: "새빛104" },
        { name: "어셈블리프로그램설계", day: "wed", start: "16:30", end: "18:45", room: "?" },
        { name: "공학설계입문", day: "mon", start: "16:30", end: "17:45", room: "" }
    ]));
    assert.deepEqual(result.classes.map((c) => c.building), ["새빛104", "새빛104", "?"]);
});

test("같은 과목이어도 다른 쪽 강의실도 모르면 ?로 남긴다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "운영체제", day: "mon", start: "10:00", end: "11:00", room: "?" },
        { name: "운영체제", day: "wed", start: "10:00", end: "11:00", room: "" },
        { name: "데이터베이스", day: "tue", start: "10:00", end: "11:00", room: "비마205" }
    ]));
    assert.deepEqual(result.classes.map((c) => c.building), ["?", "?", "비마205"]);
});

test("과목명은 강의실을 찾는 데만 쓰고 돌려주지 않는다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "운영체제", day: "mon", start: "10:00", end: "11:00", room: "A101" }
    ]));
    assert.deepEqual(Object.keys(result.classes[0]).sort(), ["building", "day", "end", "start"]);
});

test("시각을 알 수 없어 비워 온 수업은 버리고 dropped로 센다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "A", day: "mon", start: "10:00", end: "11:00", room: "A1" },
        { name: "B", day: "wed", start: "", end: "", room: "B1" }
    ]));
    assert.equal(result.classes.length, 1);
    assert.equal(result.dropped, 1);
});

test("시각이 없고 교시 번호만 있는 칸은 서버가 교시표로 시각을 정한다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "A", day: "thu", start: "", end: "", firstPeriod: 0, lastPeriod: 2, room: "새빛304" },
        { name: "B", day: "tue", start: "", end: "", firstPeriod: 2, lastPeriod: 2, room: "새빛203" },
        { name: "C", day: "fri", start: "", end: "", firstPeriod: 3, lastPeriod: 4, room: "새빛102" },
        { name: "D", day: "mon", start: "", end: "", firstPeriod: 5, lastPeriod: 6, room: "새빛104" },
        { name: "E", day: "wed", start: "", end: "", firstPeriod: 7, lastPeriod: 7, room: "새빛301" }
    ]));
    assert.deepEqual(result.classes.map((c) => `${c.day} ${c.start}~${c.end}`), [
        "thu 08:00~11:45",
        "tue 10:30~11:45",
        "fri 12:00~14:45",
        "mon 15:00~17:45",
        "wed 18:00~19:15"
    ]);
});

test("칸에 시각이 적혀 있으면 교시 번호보다 그 시각을 쓴다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "A", day: "wed", start: "16:30", end: "18:45", firstPeriod: 6, lastPeriod: 6, room: "새빛104" }
    ]));
    assert.deepEqual(result.classes.map((c) => `${c.start}~${c.end}`), ["16:30~18:45"]);
});

test("교시 번호가 표에 없거나 순서가 틀리면 그 수업은 버린다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "A", day: "mon", start: "", end: "", firstPeriod: 8, lastPeriod: 8, room: "A1" },
        { name: "B", day: "tue", start: "", end: "", firstPeriod: 4, lastPeriod: 2, room: "B1" },
        { name: "C", day: "wed", start: "", end: "", firstPeriod: -1, lastPeriod: 1, room: "C1" },
        { name: "D", day: "thu", start: "", end: "", firstPeriod: "2", lastPeriod: "3", room: "D1" },
        { name: "E", day: "fri", start: "", end: "", room: "E1" }
    ]));
    assert.deepEqual(result.classes, []);
    assert.equal(result.dropped, 5);
});

test("프롬프트는 교시 번호를 읽게 하고 강의실 규칙을 담고 있다", () => {
    const { SYSTEM } = require("../services/scheduleParser");
    assert.match(SYSTEM, /firstPeriod/);
    assert.match(SYSTEM, /lastPeriod/);
    assert.match(SYSTEM, /같은 과목이 다른 요일에 있는지/);
    assert.match(SYSTEM, /"\?"로 씁니다/);
});

test("캡처 분석은 temperature 0으로 호출한다", async () => {
    let received;
    await parseScheduleImage(PNG, async (system, text, options) => {
        received = options;
        return { classes: [] };
    });
    assert.equal(received.temperature, 0);
});

test("수업이 하나도 없으면 빈 목록이다", async () => {
    assert.deepEqual(await parseScheduleImage(PNG, answer([])), { classes: [], dropped: 0, periodCount: 0 });
});

test("교시 번호로 시각을 정한 수업 수를 periodCount로 알린다", async () => {
    const result = await parseScheduleImage(PNG, answer([
        { name: "A", day: "mon", start: "", end: "", firstPeriod: 3, lastPeriod: 3, room: "A1" },
        { name: "B", day: "tue", start: "", end: "", firstPeriod: 4, lastPeriod: 5, room: "B1" },
        { name: "C", day: "wed", start: "10:00", end: "11:00", room: "C1" }
    ]));
    assert.equal(result.classes.length, 3);
    assert.equal(result.periodCount, 2, "칸에 시각이 적힌 수업은 세지 않는다");
});

test("시각이 모두 적힌 캡처는 periodCount가 0이다", async () => {
    const result = await parseScheduleImage(PNG, answer([{ name: "C", day: "wed", start: "10:00", end: "11:00", room: "C1" }]));
    assert.equal(result.periodCount, 0);
});

test("결과에는 fromPeriods 같은 내부 표시를 넣지 않는다", async () => {
    const result = await parseScheduleImage(PNG, answer([{ name: "A", day: "mon", start: "", end: "", firstPeriod: 0, lastPeriod: 0, room: "A1" }]));
    assert.deepEqual(Object.keys(result.classes[0]).sort(), ["building", "day", "end", "start"]);
});

test("classes 목록이 없는 답은 bad_answer 오류다", async () => {
    await assert.rejects(parseScheduleImage(PNG, async () => ({ foo: 1 })), (e) => e.kind === "bad_answer");
});

test("이미지를 LLM 호출에 그대로 넘긴다", async () => {
    let received;
    await parseScheduleImage(PNG, async (system, text, options) => {
        received = options;
        return { classes: [] };
    });
    assert.equal(received.image, PNG);
});

test("checkImage: png/jpeg 데이터만 통과하고 가짜 파일·다른 형식은 막는다", () => {
    assert.equal(checkImage(PNG), null);
    assert.ok(checkImage(undefined));
    assert.ok(checkImage("hello"));
    assert.ok(checkImage("data:image/gif;base64,R0lGODlhAQABAAAAACw="));
    assert.ok(checkImage("data:image/png;base64," + Buffer.from("not a png at all").toString("base64")));
    assert.ok(checkImage(PNG.replace("data:image/png", "data:image/jpeg")), "jpeg라고 했는데 png 내용이면 막는다");
});

test("checkImage: 5MB를 넘으면 막는다", () => {
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(5 * 1024 * 1024)]);
    assert.match(checkImage("data:image/png;base64," + big.toString("base64")), /5MB/);
});

// ----- 경로: 가짜 LLM 서버를 띄우고 실제 라우터로 시험한다 -----
let llmPlan;
let llmRequests;
const llmServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
        llmRequests.push(JSON.parse(body));
        const step = llmPlan.shift() ?? { status: 200, content: '{"classes": []}' };
        res.writeHead(step.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: step.content ?? "" } }] }));
    });
});
let appServer;
let base;

test.before(async () => {
    await new Promise((r) => llmServer.listen(0, r));
    process.env.LLM_BASE_URL = `http://127.0.0.1:${llmServer.address().port}`;
    process.env.LLM_MODEL = "test-model";
    process.env.LLM_API_KEY = "test-key";
    const app = express();
    app.use("/schedules", require("../routes/scheduleImage"));
    appServer = http.createServer(app);
    await new Promise((r) => appServer.listen(0, r));
    base = `http://127.0.0.1:${appServer.address().port}`;
});

test.after(() => {
    llmServer.closeAllConnections();
    llmServer.close();
    appServer.closeAllConnections();
    appServer.close();
});

test.beforeEach(() => {
    llmPlan = [];
    llmRequests = [];
});

const post = (body) => fetch(`${base}/schedules/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});

test("경로: 이미지를 보내면 수업 목록을 돌려주고, LLM에는 이미지가 들어간다", async () => {
    llmPlan = [{ status: 200, content: '{"classes":[{"day":"mon","start":"10:30","end":"12:00","room":"한울관 301"}]}' }];
    const res = await post({ image: PNG });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
        classes: [{ day: "mon", start: "10:30", end: "12:00", building: "한울관 301" }],
        dropped: 0,
        periodCount: 0
    });
    const userContent = llmRequests[0].messages[1].content;
    assert.equal(userContent[1].type, "image_url");
    assert.equal(userContent[1].image_url.url, PNG);
});

test("경로: 이미지가 아니면 400이고 LLM을 부르지 않는다", async () => {
    const res = await post({ image: "hello" });
    assert.equal(res.status, 400);
    assert.equal(llmRequests.length, 0);
});

test("경로: 100KB가 넘는 이미지도 받는다 (이 경로만 본문 제한이 크다)", async () => {
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300 * 1024)]);
    const res = await post({ image: "data:image/png;base64," + big.toString("base64") });
    assert.equal(res.status, 200);
});

test("경로: LLM이 실패하면 503/502와 직접 입력 안내를 돌려준다", async () => {
    llmPlan = [{ status: 500 }];
    const res = await post({ image: PNG });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.fallback, "manual");
    assert.ok(body.error);
});

test("경로: LLM이 이상한 답을 하면 502다", async () => {
    llmPlan = [{ status: 200, content: '{"hello": 1}' }];
    assert.equal((await post({ image: PNG })).status, 502);
});
