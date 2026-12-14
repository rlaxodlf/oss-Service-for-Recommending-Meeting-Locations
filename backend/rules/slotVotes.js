// 학생 모드: "언제 만날까요?" 시간 후보에 대한 투표·동의 집계.
// 한 사람당 한 표이고, 참여자의 절반을 넘게 모이면 그 시간으로 확정한다. 집계 규칙은 일반 모드(rules/votes.js)와 같다.
//
// 표는 room.votes = { scheduleId: slotId }로 저장한다. 팀원이 시간표를 고치면 공통 시간이 바뀌어
// 이미 던진 표의 시간(slotId)이 사라질 수 있다. 그런 표는 세지 않고 staleCount로 알려, 화면이 다시 투표를 안내한다.

const { tallyVotes, majorityChoice } = require("./votes");

// room: { members, votes }, slots: 지금 계산된 공통 시간 목록(순위 정렬된 것이든 아니든 slotId만 있으면 된다)
// → { memberCount, votedCount, staleCount, tally: [{ slotId, count, voters }], confirmedSlotId }
function summarizeSlotVotes(room, slots) {
    const members = (room.members || []).map(m => ({ memberId: m.scheduleId, nickname: m.nickname }));
    const slotIds = new Set(slots.map(s => s.slotId));
    const memberIds = new Set(members.map(m => m.memberId));

    const valid = {};
    let staleCount = 0;
    for (const [scheduleId, slotId] of Object.entries(room.votes || {})) {
        if (!memberIds.has(scheduleId)) continue; // 시간표를 삭제한 사람의 표는 없는 것으로 본다
        if (slotIds.has(slotId)) valid[scheduleId] = slotId;
        else staleCount += 1;
    }

    // votes.js는 장소(stationId)용 이름을 쓰지만 값의 종류만 다를 뿐 계산은 같다
    const tally = tallyVotes(valid, members).map(({ stationId, count, voters }) => ({ slotId: stationId, count, voters }));

    return {
        memberCount: members.length,
        votedCount: Object.keys(valid).length,
        staleCount,
        tally,
        confirmedSlotId: majorityChoice(tally.map(t => ({ stationId: t.slotId, count: t.count })), members.length)
    };
}

module.exports = { summarizeSlotVotes };
