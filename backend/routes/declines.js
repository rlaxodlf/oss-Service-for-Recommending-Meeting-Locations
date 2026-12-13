// 학생 모드: "이 시간 못 가요"
//   GET    /rooms/:id/declines                          → { declines: [{ declineId, scheduleId, nickname, day, start, end }] }
//   POST   /rooms/:id/declines/:scheduleId              { slotId } + X-Edit-Token → 목록   (그 시간대를 못 가는 시간으로 저장)
//   DELETE /rooms/:id/declines/:scheduleId/:declineId   X-Edit-Token → 목록               (취소)
// 저장하면 공통 시간 계산에서 그 사람의 바쁜 시간으로 빠져, 추천이 자동으로 다시 계산된다.

const express = require("express");
const { readRooms, writeRooms } = require("../services/storage");
const { verifyEditToken } = require("../services/editToken");
const { calculateSlots } = require("../rules/slots");
const { listDeclines, addDecline, removeDecline, MAX_DECLINES } = require("../rules/declines");

const router = express.Router();

function findMember(rooms, req, res) {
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
        res.status(403).json({ error: "수정 권한이 없습니다." });
        return null;
    }
    return { room, member };
}

// GET /rooms/:id/declines
router.get("/:id/declines", async (req, res, next) => {
    try {
        const room = (await readRooms()).find(r => r.roomId === req.params.id);
        if (!room) {
            return res.status(404).json({ error: "존재하지 않는 방입니다." });
        }
        res.json({ roomId: room.roomId, declines: listDeclines(room) });
    } catch (error) {
        next(error);
    }
});

// POST /rooms/:id/declines/:scheduleId
router.post("/:id/declines/:scheduleId", async (req, res, next) => {
    try {
        const rooms = await readRooms();
        const found = findMember(rooms, req, res);
        if (!found) return;
        const { room, member } = found;

        const slot = calculateSlots(room).find(s => s.slotId === req.body?.slotId);
        if (!slot) {
            return res.status(400).json({ error: "지금 추천에 없는 시간입니다. 화면을 새로고침해 주세요." });
        }

        const result = addDecline(member, slot);
        if (result === "limit") {
            return res.status(400).json({ error: `못 가는 시간은 ${MAX_DECLINES}개까지 저장할 수 있어요.` });
        }

        // 못 가는 시간이 생겼으니 그 시간에 던진 표는 지금부터 무효가 된다(집계가 알아서 세지 않는다)
        await writeRooms(rooms);
        res.status(result === "added" ? 201 : 200).json({ roomId: room.roomId, declines: listDeclines(room) });
    } catch (error) {
        next(error);
    }
});

// DELETE /rooms/:id/declines/:scheduleId/:declineId
router.delete("/:id/declines/:scheduleId/:declineId", async (req, res, next) => {
    try {
        const rooms = await readRooms();
        const found = findMember(rooms, req, res);
        if (!found) return;
        const { room, member } = found;

        if (!removeDecline(member, req.params.declineId)) {
            return res.status(404).json({ error: "저장된 못 가는 시간이 아닙니다." });
        }
        await writeRooms(rooms);
        res.json({ roomId: room.roomId, declines: listDeclines(room) });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
