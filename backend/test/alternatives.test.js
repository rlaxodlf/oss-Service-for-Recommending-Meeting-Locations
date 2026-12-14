// "한 명만 빠지면 가능한 시간" 계산 시험
const test = require("node:test");
const assert = require("node:assert/strict");
const { findAlternatives } = require("../rules/alternatives");
const { calculateSlots } = require("../rules/slots");

const cls = (day, start, end) => ({ day, start, end, building: "A" });
// 월요일 하루(09:00~18:00)를 통째로 막는 수업
const fullDay = day => cls(day, "09:00", "18:00");

function week(blockedDays) {
    return blockedDays.map(fullDay);
}

// 한 사람만 월~일 전부 막혀 있으면, 그 사람을 빼야 공통 시간이 생긴다
const allDays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

test("모두 비는 시간이 없을 때 막힌 사람을 빼면 생기는 시간을 알려 준다", () => {
    const room = {
        minMinutes: 60,
        members: [
            { scheduleId: "a", nickname: "가", classes: week(allDays), preferred: [] },
            { scheduleId: "b", nickname: "나", classes: [], preferred: [] },
            { scheduleId: "c", nickname: "다", classes: [], preferred: [] }
        ]
    };
    assert.equal(calculateSlots(room).length, 0);

    const result = findAlternatives(room);
    assert.equal(result.length, 1, "가를 빼야만 공통 시간이 생긴다");
    assert.equal(result[0].nickname, "가");
    assert.ok(result[0].slots.length > 0);
    assert.ok(result[0].slots.every(s => s.score !== undefined), "순위 점수가 붙어 있다");
});

test("대안 시간은 최대 3개까지만 돌려주고, 전체 개수는 slotCount로 알려 준다", () => {
    const room = {
        minMinutes: 60,
        members: [
            { scheduleId: "a", nickname: "가", classes: week(allDays), preferred: [] },
            { scheduleId: "b", nickname: "나", classes: [], preferred: [] }
        ]
    };
    const [item] = findAlternatives(room);
    assert.equal(item.slots.length, 3);
    assert.equal(item.slotCount, 7);
});

test("1명만 있으면 대안을 계산하지 않는다", () => {
    const room = { minMinutes: 60, members: [{ scheduleId: "a", nickname: "가", classes: [], preferred: [] }] };
    assert.deepEqual(findAlternatives(room), []);
    assert.deepEqual(findAlternatives({ minMinutes: 60, members: [] }), []);
});

test("누구를 빼도 공통 시간이 안 생기면 빈 목록이다", () => {
    const room = {
        minMinutes: 60,
        members: [
            { scheduleId: "a", nickname: "가", classes: week(allDays), preferred: [] },
            { scheduleId: "b", nickname: "나", classes: week(allDays), preferred: [] },
            { scheduleId: "c", nickname: "다", classes: week(allDays), preferred: [] }
        ]
    };
    assert.deepEqual(findAlternatives(room), []);
});

test("1위 시간의 점수가 높은 사람이 앞선다", () => {
    // 가: 화요일만 비어 있다 / 나: 월요일 09~10시만 비어 있다 / 다: 항상 비어 있다
    // 나를 빼면 화요일 하루(긴 시간), 가를 빼면 월요일 한 시간(짧은 시간)이 생긴다
    const room = {
        minMinutes: 60,
        members: [
            { scheduleId: "a", nickname: "가", classes: week(allDays.filter(d => d !== "tue")), preferred: [] },
            { scheduleId: "b", nickname: "나", classes: [...week(allDays.slice(1)), cls("mon", "10:00", "18:00")], preferred: [] },
            { scheduleId: "c", nickname: "다", classes: [], preferred: [] }
        ]
    };
    const result = findAlternatives(room);
    assert.deepEqual(result.map(r => r.nickname), ["나", "가"]);
    assert.ok(result[0].slots[0].score > result[1].slots[0].score);
});
