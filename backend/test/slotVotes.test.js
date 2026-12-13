// 학생 모드 시간 투표 집계 시험
const test = require("node:test");
const assert = require("node:assert/strict");
const { summarizeSlotVotes } = require("../rules/slotVotes");

const slot = id => ({ slotId: id, day: "mon", start: "10:00", end: "11:00", duration: 60 });
const members = names => names.map(n => ({ scheduleId: "id-" + n, nickname: n }));

test("표가 없으면 집계가 비어 있고 확정된 시간이 없다", () => {
    const r = summarizeSlotVotes({ members: members(["가", "나", "다"]) }, [slot("A")]);
    assert.deepEqual(r.tally, []);
    assert.equal(r.confirmedSlotId, null);
    assert.equal(r.votedCount, 0);
    assert.equal(r.memberCount, 3);
});

test("과반(절반 초과)이 모이면 그 시간으로 확정한다", () => {
    const room = { members: members(["가", "나", "다"]), votes: { "id-가": "A", "id-나": "A", "id-다": "B" } };
    const r = summarizeSlotVotes(room, [slot("A"), slot("B")]);
    assert.equal(r.confirmedSlotId, "A");
    assert.deepEqual(r.tally.map(t => [t.slotId, t.count]), [["A", 2], ["B", 1]]);
    assert.deepEqual(r.tally[0].voters, ["가", "나"]);
});

test("절반이면 확정하지 않는다 (4명 중 2표)", () => {
    const room = { members: members(["가", "나", "다", "라"]), votes: { "id-가": "A", "id-나": "A" } };
    assert.equal(summarizeSlotVotes(room, [slot("A")]).confirmedSlotId, null);
});

test("지금 추천에 없는 시간에 던진 표는 세지 않고 staleCount로 센다", () => {
    const room = { members: members(["가", "나", "다"]), votes: { "id-가": "OLD", "id-나": "A", "id-다": "A" } };
    const r = summarizeSlotVotes(room, [slot("A")]);
    assert.equal(r.staleCount, 1);
    assert.equal(r.votedCount, 2);
    assert.equal(r.confirmedSlotId, "A");
});

test("시간표를 삭제한 사람의 표는 없는 것으로 본다", () => {
    const room = { members: members(["가", "나"]), votes: { "id-가": "A", "id-삭제됨": "A" } };
    const r = summarizeSlotVotes(room, [slot("A")]);
    assert.equal(r.votedCount, 1);
    assert.equal(r.staleCount, 0);
    assert.equal(r.tally[0].count, 1);
});

test("한 사람이 표를 바꾸면(같은 키) 마지막 표만 센다", () => {
    const room = { members: members(["가", "나", "다"]), votes: { "id-가": "B" } };
    const r = summarizeSlotVotes(room, [slot("A"), slot("B")]);
    assert.deepEqual(r.tally.map(t => t.slotId), ["B"]);
});

test("votes가 없는 방(옛 데이터)도 오류 없이 처리한다", () => {
    const r = summarizeSlotVotes({ members: members(["가"]) }, []);
    assert.equal(r.votedCount, 0);
    assert.equal(r.confirmedSlotId, null);
});
