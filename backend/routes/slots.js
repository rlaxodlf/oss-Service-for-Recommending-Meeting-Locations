const { rankSlots } = require("../rules/scoring");
const express = require("express");
const router = express.Router();

const { readRooms } = require("../services/storage");
const { calculateSlots } = require("../rules/slots");
const { findAlternatives } = require("../rules/alternatives");

// GET /rooms/:id/slots
router.get("/:id/slots", async (req, res, next) => {
  try {
    const rooms = await readRooms();

    const room = rooms.find(
      (item) => item.roomId === req.params.id
    );

    if (!room) {
      return res.status(404).json({
        error: "방을 찾을 수 없습니다."
      });
    }

    const slots = calculateSlots(room);

    res.json({
      roomId: room.roomId,
      minMinutes: room.minMinutes,
      memberCount: room.members.length,
      slots
    });
  } catch (error) {
    next(error);
  }
});

// 공강 시간대 추천 API
router.get("/:id/recommendations", async (req, res, next) => {
    try {
        const rooms = await readRooms();
        const room = rooms.find(
            room => room.roomId === req.params.id
        );

        if (!room) {
            return res.status(404).json({
                error: "방을 찾을 수 없습니다."
            });
        }

        const slots = calculateSlots(room);
        const recommendations = rankSlots(slots, room.members, room.minMinutes);

        res.json({
            roomId: room.roomId,
            memberCount: room.members.length,
            recommendations
        });
    } catch (error) {
        next(error);
    }
});

// GET /rooms/:id/alternatives : 모두 비는 시간이 없을 때, 한 명만 빠지면 가능한 시간
// 모두 비는 시간이 있어도 계산해 돌려준다. 화면은 공통 시간이 없을 때만 보여 준다
router.get("/:id/alternatives", async (req, res, next) => {
    try {
        const rooms = await readRooms();
        const room = rooms.find(item => item.roomId === req.params.id);

        if (!room) {
            return res.status(404).json({ error: "방을 찾을 수 없습니다." });
        }

        res.json({
            roomId: room.roomId,
            memberCount: room.members.length,
            commonSlotCount: calculateSlots(room).length,
            alternatives: findAlternatives(room)
        });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
