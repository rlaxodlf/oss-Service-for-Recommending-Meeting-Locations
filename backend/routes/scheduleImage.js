// 시간표 캡처 분석 (학생 모드·일반 모드 공용)
//   POST /schedules/parse  { image: "data:image/png;base64,..." } → { classes: [{ day, start, end, building }], dropped }
// 분석 결과는 저장하지 않는다. 화면에서 사용자가 확인·수정한 뒤 시간표 저장 API로 따로 저장한다.
// 이미지는 JSON(data URL)으로 받는다. 파일 업로드용 추가 라이브러리 없이 처리하려는 선택이다.

const express = require("express");
const { parseScheduleImage, checkImage, MAX_IMAGE_BYTES } = require("../services/scheduleParser");

const router = express.Router();

// 5MB 이미지는 base64로 바꾸면 약 6.7MB가 되므로 이 경로만 본문 제한을 넉넉히 둔다
const jsonBody = express.json({ limit: Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 1024 });

// LLM 실패 종류 → 상태 코드와 화면에 보여 줄 문장. 모두 "직접 칠하기"로 이어진다
const FAILURES = {
    not_configured: [503, "지금은 캡처 분석을 쓸 수 없어요."],
    busy: [503, "캡처 분석 서비스가 붐벼요. 잠시 뒤에 다시 해 보세요."],
    timeout: [504, "캡처 분석이 너무 오래 걸려요."],
    bad_answer: [502, "캡처에서 수업을 읽지 못했어요."],
    failed: [502, "캡처 분석에 실패했어요."]
};

// POST /schedules/parse
router.post("/parse", jsonBody, async (req, res, next) => {
    try {
        const image = req.body?.image;
        const imageError = checkImage(image);
        if (imageError) {
            return res.status(400).json({ error: imageError });
        }

        try {
            res.json(await parseScheduleImage(image));
        } catch (error) {
            const [status, message] = FAILURES[error.kind] ?? FAILURES.failed;
            console.error("schedules/parse failed:", error.message);
            res.status(status).json({ error: message, fallback: "manual" });
        }
    } catch (error) {
        next(error);
    }
});

module.exports = router;
