const test = require("node:test");
const assert = require("node:assert/strict");
const { validateConstraints, normalizeConstraints, constraintsToBusy } = require("../rules/constraints");
const { calculateSlots } = require("../rules/slots");
const { parseConstraintText, checkText } = require("../services/constraintParser");

// 하루 중 thu 공강만 뽑아 "HH:MM-HH:MM" 목록으로 본다
const daySlots = (room, day) =>
    calculateSlots(room).filter((s) => s.day === day).map((s) => `${s.start}-${s.end}`);

// ===== 형식 검사 =====

test("네 가지 모양의 조건은 모두 올바르다", () => {
    assert.deepEqual(validateConstraints([
        { day: "thu", after: "16:00" },
        { day: "fri", before: "15:00" },
        { day: "wed", after: "13:00", before: "17:00" },
        { day: "tue", notFrom: "14:00", notTo: "16:00" },
        { day: "mon", off: true }
    ]), []);
});

test("빈 목록은 올바르다 (조건을 모두 지울 때)", () => {
    assert.deepEqual(validateConstraints([]), []);
});

test("배열이 아니면 오류다", () => {
    assert.deepEqual(validateConstraints({ day: "thu" }), ["조건 목록(constraints)은 배열이어야 합니다."]);
});

test("없는 요일과 잘못된 시각은 오류다", () => {
    const errors = validateConstraints([{ day: "xyz", after: "4시" }]);
    assert.equal(errors.length, 2);
});

test("시각이 하나도 없는 조건은 오류다", () => {
    assert.equal(validateConstraints([{ day: "thu" }]).length, 1);
});

test("이후·전까지만과 안 되는 시간을 한 조건에 섞으면 오류다", () => {
    assert.equal(validateConstraints([{ day: "thu", after: "16:00", notFrom: "10:00", notTo: "11:00" }]).length, 1);
    assert.equal(validateConstraints([{ day: "thu", off: true, after: "16:00" }]).length, 1);
});

test("시작이 끝보다 늦으면 오류다", () => {
    assert.equal(validateConstraints([{ day: "wed", after: "17:00", before: "13:00" }]).length, 1);
    assert.equal(validateConstraints([{ day: "tue", notFrom: "16:00", notTo: "14:00" }]).length, 1);
});

test("조건은 14개까지만 받는다", () => {
    const many = Array.from({ length: 15 }, () => ({ day: "mon", off: true }));
    assert.deepEqual(validateConstraints(many), ["조건은 14개까지 넣을 수 있습니다."]);
});

// ===== 정리 =====

test("모르는 키는 버리고, 같은 조건은 합치고, 요일 순으로 정렬한다", () => {
    const result = normalizeConstraints([
        { day: "thu", after: "16:00", memo: "알바" },
        { day: "mon", off: true },
        { day: "thu", after: "16:00" }
    ]);
    assert.deepEqual(result, [{ day: "mon", off: true }, { day: "thu", after: "16:00" }]);
});

// ===== 바쁜 시간으로 바꾸기 =====

test("조건을 바쁜 시간으로 바꾼다", () => {
    assert.deepEqual(constraintsToBusy([
        { day: "thu", after: "16:00" },
        { day: "wed", after: "13:00", before: "17:00" },
        { day: "tue", notFrom: "14:00", notTo: "16:00" },
        { day: "mon", off: true }
    ]), [
        { day: "thu", start: "00:00", end: "16:00" },
        { day: "wed", start: "00:00", end: "13:00" },
        { day: "wed", start: "17:00", end: "24:00" },
        { day: "tue", start: "14:00", end: "16:00" },
        { day: "mon", start: "00:00", end: "24:00" }
    ]);
});

test("조건이 없으면 바쁜 시간도 없다", () => {
    assert.deepEqual(constraintsToBusy(undefined), []);
});

// ===== 공통 시간 계산에 반영 =====

test("'목요일 16시 이후만'이면 목요일 공강은 16:00부터다", () => {
    const room = {
        minMinutes: 60,
        members: [
            { classes: [], constraints: [{ day: "thu", after: "16:00" }] },
            { classes: [] }
        ]
    };
    assert.deepEqual(daySlots(room, "thu"), ["16:00-18:00"]);
    assert.deepEqual(daySlots(room, "fri"), ["09:00-18:00"]);
});

test("'화요일 14~16시 안 됨'이면 그 시간이 빠진다", () => {
    const room = { minMinutes: 60, members: [{ classes: [], constraints: [{ day: "tue", notFrom: "14:00", notTo: "16:00" }] }] };
    assert.deepEqual(daySlots(room, "tue"), ["09:00-14:00", "16:00-18:00"]);
});

test("하루 종일 안 되는 날은 공강이 없다", () => {
    const room = { minMinutes: 60, members: [{ classes: [], constraints: [{ day: "mon", off: true }] }] };
    assert.deepEqual(daySlots(room, "mon"), []);
});

test("조건과 수업을 함께 뺀다", () => {
    const room = {
        minMinutes: 60,
        members: [{
            classes: [{ day: "wed", start: "15:00", end: "16:30", building: "새빛관" }],
            constraints: [{ day: "wed", after: "13:00" }]
        }]
    };
    assert.deepEqual(daySlots(room, "wed"), ["13:00-15:00", "16:30-18:00"]);
});

// ===== LLM 답 검사 (LLM 대신 가짜 함수를 넣는다) =====

const fakeAsk = (answer) => async () => answer;

test("LLM 답의 올바른 조건만 남기고, 틀린 조건 수를 알려 준다", async () => {
    const result = await parseConstraintText("목요일 4시 이후, 금요일은 25시 이후", fakeAsk({
        constraints: [
            { day: "thu", after: "16:00" },
            { day: "fri", after: "25:00" }
        ]
    }));
    assert.deepEqual(result, { constraints: [{ day: "thu", after: "16:00" }], dropped: 1 });
});

test("LLM이 '9:00'처럼 쓰면 '09:00'으로 고치고, 'Thursday'는 'thu'로 줄인다", async () => {
    const result = await parseConstraintText("목요일 9시 전까지만", fakeAsk({
        constraints: [{ day: "Thursday", before: "9:30" }]
    }));
    assert.deepEqual(result.constraints, [{ day: "thu", before: "09:30" }]);
});

test("LLM 답에 constraints 목록이 없으면 bad_answer 오류다", async () => {
    await assert.rejects(
        parseConstraintText("아무 말", fakeAsk({ answer: "몰라요" })),
        (error) => error.kind === "bad_answer"
    );
});

test("시간 조건이 없는 문장은 빈 목록이다", async () => {
    const result = await parseConstraintText("저는 아무 때나 좋아요", fakeAsk({ constraints: [] }));
    assert.deepEqual(result, { constraints: [], dropped: 0 });
});

test("조건 문장은 비어 있거나 200자를 넘으면 안 된다", () => {
    assert.ok(checkText(""));
    assert.ok(checkText("가".repeat(201)));
    assert.equal(checkText("목요일은 4시 이후만 가능해요"), null);
});
