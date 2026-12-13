// 학생 모드: 시간 후보 투표·동의
//   GET    /rooms/:id/votes                → 집계 { tally, confirmedSlotId, ... }
//   PUT    /rooms/:id/votes/:scheduleId    { slotId } + X-Edit-Token → 집계   (이미 던진 표가 있으면 바꾼다)
//   DELETE /rooms/:id/votes/:scheduleId    X-Edit-Token → 집계                (표 취소)
// 시간표를 등록할 때 받은 수정 토큰이 있어야 그 사람 이름으로 투표할 수 있다.

const express = require("express");
const { readRooms, writeRooms } = require("../services/storage");
const { verifyEditToken } = require("../services/editToken");
const { calculateSlots } = require("../rules/slots");
const { summarizeSlotVotes } = require("../rules/slotVotes");

const router = express.Router();

// 집계에 시간 정보(요일·시각)를 붙여 화면이 바로 쓸 수 있게 한다
function buildResult(room) {
    const slots = calculateSlots(room);
    const summary = summarizeSlotVotes(room, slots);
    const byId = new Map(slots.map(s => [s.slotId, s]));
    const withSlot = item => ({ ...item, slot: byId.get(item.slotId) });

    return {
        roomId: room.roomId,
        memberCount: summary.memberCount,
        votedCount: summary.votedCount,
        staleCount: summary.staleCount,
        tally: summary.tally.map(withSlot),
        confirmedSlotId: summary.confirmedSlotId,
        confirmedSlot: summary.confirmedSlotId ? byId.get(summary.confirmedSlotId) : null,
        votes: room.votes ?? {}
    };
}

// 방과 투표하는 팀원을 찾고 수정 토큰을 확인한다. 문제가 있으면 응답을 보내고 null을 돌려준다
function findVoter(rooms, req, res) {
    const room = rooms.find(r => r.roomId === req.params.id);
    if (!room) {
        res.status(404).json({ error: "존재하지 않는 방입니다." });
        return null;
    }
    const member = room.members.find(m => m.scheduleId === req.params.scheduleId);
    if (!member) {
        res.status(404).json({ error: "존재하지 않는 시간표입니다." });
        return null;
    }
    if (!verifyEditToken(req.get("X-Edit-Token"), member.editTokenHash)) {
        res.status(403).json({ error: "투표 권한이 없습니다." });
        return null;
    }
    return { room, member };
}

// GET /rooms/:id/votes
router.get("/:id/votes", async (req, res, next) => {
    try {
        const room = (await readRooms()).find(r => r.roomId === req.params.id);
        if (!room) {
            return res.status(404).json({ error: "존재하지 않는 방입니다." });
        }
        res.json(buildResult(room));
    } catch (error) {
        next(error);
    }
});

// PUT /rooms/:id/votes/:scheduleId
router.put("/:id/votes/:scheduleId", async (req, res, next) => {
    try {
        const rooms = await readRooms();
        const found = findVoter(rooms, req, res);
        if (!found) return;
        const { room, member } = found;

        const slotId = req.body?.slotId;
        if (typeof slotId !== "string" || !calculateSlots(room).some(s => s.slotId === slotId)) {
            return res.status(400).json({ error: "지금 추천에 없는 시간입니다. 화면을 새로고침해 주세요." });
        }

        room.votes = { ...(room.votes ?? {}), [member.scheduleId]: slotId };
        await writeRooms(rooms);
        res.json(buildResult(room));
    } catch (error) {
        next(error);
    }
});

// DELETE /rooms/:id/votes/:scheduleId
router.delete("/:id/votes/:scheduleId", async (req, res, next) => {
    try {
        const rooms = await readRooms();
        const found = findVoter(rooms, req, res);
        if (!found) return;
        const { room, member } = found;

        const { [member.scheduleId]: removed, ...rest } = room.votes ?? {};
        room.votes = rest;
        await writeRooms(rooms);
        res.json(buildResult(room));
    } catch (error) {
        next(error);
    }
});

module.exports = router;
