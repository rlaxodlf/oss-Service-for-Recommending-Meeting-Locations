// 학생 모드: 모두 비는 시간이 없을 때, 한 명만 빠지면 가능한 시간을 찾는다.
// 사람마다 "이 사람을 빼고 계산하면" 어떤 공통 시간이 생기는지 구해, 가장 좋은 대안이 나오는 사람부터 보여 준다.

const { calculateSlots } = require("./slots");
const { rankSlots } = require("./scoring");

const SLOTS_PER_MEMBER = 3;

// room → [{ scheduleId, nickname, slots }] 빠지는 사람별 대안. 대안이 없는 사람은 넣지 않는다.
// 정렬: 1위 시간의 점수가 높은 순 → 대안 시간이 많은 순 → 등록 순서
function findAlternatives(room, limit = SLOTS_PER_MEMBER) {
    const members = room.members || [];
    if (members.length < 2) return [];

    const result = members.map((absent, index) => {
        const others = members.filter(m => m !== absent);
        const slots = rankSlots(calculateSlots({ ...room, members: others }), others, room.minMinutes);
        return { index, scheduleId: absent.scheduleId, nickname: absent.nickname, slots };
    });

    return result
        .filter(item => item.slots.length > 0)
        .sort((a, b) =>
            b.slots[0].score - a.slots[0].score ||
            b.slots.length - a.slots.length ||
            a.index - b.index
        )
        .map(({ scheduleId, nickname, slots }) => ({
            scheduleId,
            nickname,
            slotCount: slots.length,
            slots: slots.slice(0, limit)
        }));
}

module.exports = { findAlternatives };
