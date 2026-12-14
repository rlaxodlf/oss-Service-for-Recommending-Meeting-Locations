// 캠퍼스 장소 추천 (학생 모드)
//   GET /places                                  → 장소 목록과 종류 { categories, places, buildings }
//   GET /rooms/:id/slots/:slotId/places          → 그 시간에 모이기 좋은 장소 순위 (?category=cafe&groupSize=4)
// 순위는 rules/campus.js가 직전·직후 수업 건물로부터의 도보 시간으로 계산한다.

const express = require("express");
const { readRooms } = require("../services/storage");
const { calculateSlots } = require("../rules/slots");
const { recommendPlaces, categories } = require("../rules/campus");
const { places } = require("../data/places.json");
const { buildings } = require("../data/buildings.json");

const router = express.Router();

// GET /places
router.get("/places", (req, res) => {
    res.json({
        categories,
        places: places.map(({ id, name, category, tags, desc, capacity, lat, lon }) => ({ id, name, category, tags, desc, capacity, lat, lon })),
        buildings: buildings.map(({ id, name, lat, lon }) => ({ id, name, lat, lon }))
    });
});

// GET /rooms/:id/slots/:slotId/places
router.get("/rooms/:id/slots/:slotId/places", async (req, res, next) => {
    try {
        const room = (await readRooms()).find(r => r.roomId === req.params.id);
        if (!room) {
            return res.status(404).json({ error: "존재하지 않는 방입니다." });
        }
        const slot = calculateSlots(room).find(s => s.slotId === req.params.slotId);
        if (!slot) {
            return res.status(404).json({ error: "지금 추천에 없는 시간입니다. 화면을 새로고침해 주세요." });
        }

        const { category } = req.query;
        if (category !== undefined && category !== "" && !Object.hasOwn(categories, category)) {
            return res.status(400).json({ error: "알 수 없는 장소 종류입니다.", allowed: Object.keys(categories) });
        }

        let groupSize;
        if (req.query.groupSize !== undefined && req.query.groupSize !== "") {
            groupSize = Number(req.query.groupSize);
            if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > 100) {
                return res.status(400).json({ error: "인원은 1~100 사이의 정수여야 합니다." });
            }
        }

        const result = recommendPlaces(room, slot, { category: category || undefined, groupSize });
        res.json({
            roomId: room.roomId,
            slot: { slotId: slot.slotId, day: slot.day, start: slot.start, end: slot.end },
            groupSize: groupSize ?? room.members.length,
            category: category || null,
            ...result
        });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
