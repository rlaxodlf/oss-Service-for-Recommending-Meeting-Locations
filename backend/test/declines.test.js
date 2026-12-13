// "이 시간 못 가요" 시험: 저장 규칙과, 저장하면 공통 시간 계산에서 빠지는지
const test = require("node:test");
const assert = require("node:assert/strict");
const { addDecline, removeDecline, listDeclines, declineId, MAX_DECLINES } = require("../rules/declines");
const { calculateSlots } = require("../rules/slots");
const { summarizeSlotVotes } = require("../rules/slotVotes");

const slot = { day: "tue", start: "10:00", end: "12:00" };

test("못 가는 구간을 저장하고, 같은 구간을 두 번 저장하지 않는다", () => {
    const member = { scheduleId: "a", nickname: "가" };
    assert.equal(addDecline(member, slot), "added");
    assert.equal(addDecline(member, slot), "duplicate");
    assert.deepEqual(member.declines, [{ day: "tue", start: "10:00", end: "12:00" }]);
});

test("슬롯의 다른 값(duration, score 등)은 저장하지 않는다", () => {
    const member = {};
    addDecline(member, { ...slot, slotId: "x", duration: 120, score: 50 });
    assert.deepEqual(Object.keys(member.declines[0]).sort(), ["day", "end", "start"]);
});

test("저장 개수 제한을 넘으면 limit을 돌려준다", () => {
    const days = ["mon", "tue", "wed", "thu"];
    // 요일 4개 × 시작 시각 5개 = 서로 다른 구간 20개
    const member = {
        declines: days.flatMap(day => [9, 10, 11, 12, 13].map(h => ({ day, start: `${String(h).padStart(2, "0")}:00`, end: "18:00" })))
    };
    assert.equal(member.declines.length, MAX_DECLINES);
    assert.equal(addDecline(member, { day: "fri", start: "09:00", end: "18:00" }), "limit");
    assert.equal(member.declines.length, MAX_DECLINES);
});

test("못 가는 구간을 취소한다", () => {
    const member = { declines: [{ ...slot }] };
    assert.equal(removeDecline(member, "nope"), false);
    assert.equal(removeDecline(member, declineId(slot)), true);
    assert.deepEqual(member.declines, []);
});

test("방 전체 목록에 누가 언제 못 가는지 나온다", () => {
    const room = { members: [{ scheduleId: "a", nickname: "가", declines: [slot] }, { scheduleId: "b", nickname: "나" }] };
    assert.deepEqual(listDeclines(room), [{ declineId: "tue-1000-1200", scheduleId: "a", nickname: "가", ...slot }]);
});

test("못 가는 시간을 저장하면 공통 시간 계산에서 그 시간이 빠진다", () => {
    const room = {
        minMinutes: 60,
        members: [
            { scheduleId: "a", nickname: "가", classes: [] },
            { scheduleId: "b", nickname: "나", classes: [] }
        ]
    };
    const before = calculateSlots(room).find(s => s.day === "tue");
    assert.deepEqual([before.start, before.end], ["09:00", "18:00"]);

    addDecline(room.members[0], { day: "tue", start: "09:00", end: "18:00" });
    assert.equal(calculateSlots(room).some(s => s.day === "tue"), false, "화요일 구간이 통째로 사라진다");
});

test("확정된 시간에 못 가는 사람이 생기면 그 시간의 표가 무효가 되고 확정이 풀린다", () => {
    const room = {
        minMinutes: 60,
        members: [
            { scheduleId: "a", nickname: "가", classes: [] },
            { scheduleId: "b", nickname: "나", classes: [] },
            { scheduleId: "c", nickname: "다", classes: [] }
        ],
        votes: {}
    };
    const confirmed = calculateSlots(room).find(s => s.day === "tue");
    room.votes = { a: confirmed.slotId, b: confirmed.slotId };
    assert.equal(summarizeSlotVotes(room, calculateSlots(room)).confirmedSlotId, confirmed.slotId);

    addDecline(room.members[2], confirmed); // 다가 못 간다고 표시
    const after = summarizeSlotVotes(room, calculateSlots(room));
    assert.equal(after.confirmedSlotId, null);
    assert.equal(after.staleCount, 2, "사라진 시간에 던진 표 2개는 세지 않고 알려 준다");
});
