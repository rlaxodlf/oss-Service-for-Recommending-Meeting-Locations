// 학생 모드: "이 시간 못 가요". 확정했거나 추천받은 시간에 한 명이 못 오게 되면, 그 시간대를 그 사람의 바쁜 시간으로 저장한다.
// 공통 시간 계산(rules/slots.js)이 이 시간을 수업처럼 빼므로, 못 가는 사람이 생기면 추천 순위가 저절로 다시 계산된다.
// member.declines = [{ day, start, end }]

const MAX_DECLINES = 20;

// 못 가는 구간 하나의 id. 같은 구간을 두 번 저장하지 않고, 취소할 때 가리키는 데 쓴다
function declineId(d) {
    return `${d.day}-${d.start.replace(":", "")}-${d.end.replace(":", "")}`;
}

// 방 전체의 불참 목록 → [{ declineId, scheduleId, nickname, day, start, end }]
function listDeclines(room) {
    return (room.members || []).flatMap(m =>
        (m.declines || []).map(d => ({
            declineId: declineId(d),
            scheduleId: m.scheduleId,
            nickname: m.nickname,
            day: d.day,
            start: d.start,
            end: d.end
        }))
    );
}

// 팀원에게 못 가는 구간을 더한다. slot은 { day, start, end }.
// → "added" | "duplicate" | "limit"
function addDecline(member, slot) {
    const declines = member.declines || [];
    const entry = { day: slot.day, start: slot.start, end: slot.end };
    if (declines.some(d => declineId(d) === declineId(entry))) return "duplicate";
    if (declines.length >= MAX_DECLINES) return "limit";
    member.declines = [...declines, entry];
    return "added";
}

// 못 가는 구간을 지운다. → 지웠으면 true, 그런 구간이 없으면 false
function removeDecline(member, id) {
    const declines = member.declines || [];
    const kept = declines.filter(d => declineId(d) !== id);
    if (kept.length === declines.length) return false;
    member.declines = kept;
    return true;
}

module.exports = { MAX_DECLINES, declineId, listDeclines, addDecline, removeDecline };
