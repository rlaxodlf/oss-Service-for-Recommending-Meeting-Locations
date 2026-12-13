// 학생 모드: 조건 문장 분석과 조건 저장
//   POST /rooms/:id/constraints/parse                  { text } → { constraints, dropped }   (저장하지 않음)
//   PUT  /rooms/:id/schedules/:scheduleId/constraints  { constraints } + X-Edit-Token → { constraints }
// 분석 결과는 화면에서 사용자가 확인·수정한 뒤 PUT으로 저장한다. LLM 답만으로 결과를 바꾸지 않는다.

const express = require("express");
const { readRooms, writeRooms } = require("../services/storage");
const { verifyEditToken } = require("../services/editToken");
const { validateConstraints, normalizeConstraints } = require("../rules/constraints");
const { parseConstraintText, checkText } = require("../services/constraintParser");

const router = express.Router();

// LLM 실패 종류 → 상태 코드와 화면에 보여 줄 문장. 모두 "직접 고르기"로 이어진다
const FAILURES = {
    not_configured: [503, "지금은 문장 분석을 쓸 수 없어요."],
    busy: [503, "문장 분석 서비스가 붐벼요. 잠시 뒤에 다시 해 보세요."],
    timeout: [504, "문장 분석이 너무 오래 걸려요."],
    bad_answer: [502, "문장을 조건으로 바꾸지 못했어요."],
    failed: [502, "문장 분석에 실패했어요."]
};

// POST /rooms/:id/constraints/parse
router.post("/:id/constraints/parse", async (req, res, next) => {
    try {
        const text = req.body?.text;
        const textError = checkText(text);
        if (textError) {
            return res.status(400).json({ error: textError });
        }

        const rooms = await readRooms();
        if (!rooms.some((r) => r.roomId === req.params.id)) {
            return res.status(404).json({ error: "존재하지 않는 방입니다." });
        }

        try {
            const result = await parseConstraintText(text);
            res.json(result);
        } catch (error) {
            const [status, message] = FAILURES[error.kind] ?? FAILURES.failed;
            console.error("constraints/parse failed:", error.message);
            res.status(status).json({ error: message, fallback: "manual" });
        }
    } catch (error) {
        next(error);
    }
});

// PUT /rooms/:id/schedules/:scheduleId/constraints
// 빈 배열을 보내면 조건을 모두 지운다
router.put("/:id/schedules/:scheduleId/constraints", async (req, res, next) => {
    try {
        const constraints = req.body?.constraints;
        const errors = validateConstraints(constraints);
        if (errors.length > 0) {
            return res.status(400).json({ message: "조건 입력 오류", errors });
        }

        const rooms = await readRooms();
        const room = rooms.find((r) => r.roomId === req.params.id);
        if (!room) {
            return res.status(404).json({ error: "존재하지 않는 방입니다." });
        }

        const member = room.members.find((m) => m.scheduleId === req.params.scheduleId);
        if (!member) {
            return res.status(404).json({ error: "존재하지 않는 시간표입니다." });
        }
        if (!verifyEditToken(req.get("X-Edit-Token"), member.editTokenHash)) {
            return res.status(403).json({ error: "조건 수정 권한이 없습니다." });
        }

        member.constraints = normalizeConstraints(constraints);
        await writeRooms(rooms);

        res.json({ scheduleId: member.scheduleId, constraints: member.constraints });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
