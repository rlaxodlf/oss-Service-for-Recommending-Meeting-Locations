// 시간표 캡처 이미지를 LLM으로 읽어 수업 목록으로 바꾼다.
// LLM 답은 사용자 입력처럼 믿지 않는다. 형식이 맞는 수업만 돌려주고, 확정은 사용자가 화면에서 고친 뒤 저장해서 한다.
// 이미지는 분석하는 동안만 메모리에 있고 저장하지 않는다.

const { askJson } = require("./llm");
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CLASSES = 40;
const MAX_ROOM_LENGTH = 50;

const SYSTEM = `당신은 대학교 시간표 캡처 이미지를 읽는 도구입니다.
이미지에서 수업 칸을 찾아, 수업마다 요일·시작 시각·끝 시각·강의실을 JSON 객체 하나로만 답합니다.
JSON 앞뒤에 다른 글이나 마크다운 코드 블록을 붙이지 않습니다.

형식: {"classes": [{"day": "mon", "start": "10:30", "end": "12:00", "room": "한울관 301"}, ...]}

규칙:
1. day는 "mon", "tue", "wed", "thu", "fri", "sat", "sun" 중 하나입니다. (월화수목금토일)
2. start와 end는 24시간제 "HH:MM"입니다. 이미지에 적힌 시각을 그대로 옮기고, 적혀 있지 않은 시각을 짐작해 만들지 않습니다.
3. room은 칸에 적힌 강의실(건물과 호수)입니다. 읽을 수 없거나 적혀 있지 않으면 빈 문자열 ""로 둡니다.
4. 같은 수업이 여러 요일에 있으면 요일마다 하나씩 따로 씁니다.
5. 시간표가 아닌 이미지이거나 수업을 하나도 읽을 수 없으면 {"classes": []}로 답합니다.
6. 과목명, 교수명 등 그 밖의 정보는 쓰지 않습니다.`;

const USER_TEXT = "이 시간표 캡처의 수업 목록을 JSON으로 알려 주세요.";

// "9:00" → "09:00"처럼 모델이 자주 틀리는 모양을 고친다
function padTime(value) {
    return typeof value === "string" && /^\d:\d\d$/.test(value) ? "0" + value : value;
}

function toMinutes(time) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// 모델 답의 수업 하나를 { day, start, end, building }으로 만든다. 쓸 수 없으면 null
function cleanClass(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;

    const day = typeof item.day === "string" ? item.day.trim().toLowerCase().slice(0, 3) : "";
    const start = padTime(item.start);
    const end = padTime(item.end);
    const startMin = toMinutes(start);
    const endMin = toMinutes(end);

    if (!DAYS.includes(day) || startMin === null || endMin === null || startMin >= endMin) return null;

    const room = typeof item.room === "string" ? item.room.trim().slice(0, MAX_ROOM_LENGTH) : "";
    return { day, start, end, building: room };
}

// 이미지 data URL 검사: png/jpeg만, 크기 제한, 실제 파일 머리 부분(시그니처)까지 확인한다.
// 문제가 있으면 화면에 보여 줄 문장을, 괜찮으면 null을 돌려준다
function checkImage(image) {
    const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(image ?? "");
    if (!match) return "png 또는 jpg 이미지만 올릴 수 있어요.";

    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length > MAX_IMAGE_BYTES) return "이미지가 너무 커요. 5MB 이하로 올려 주세요.";

    const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if ((match[1] === "image/png" && !isPng) || (match[1] === "image/jpeg" && !isJpeg)) {
        return "이미지 파일이 올바르지 않아요.";
    }
    return null;
}

// 이미지 → { classes, dropped }. dropped는 형식이 틀려 버린 수업 수
// 같은 요일에 겹치는 수업은 먼저 나온 것만 남긴다. LLM 호출이 실패하면 LlmError를 그대로 던진다
async function parseScheduleImage(image, ask = askJson) {
    const answer = await ask(SYSTEM, USER_TEXT, { image });
    const list = Array.isArray(answer?.classes) ? answer.classes : null;

    if (!list) {
        const error = new Error("LLM 답에 classes 목록이 없습니다.");
        error.kind = "bad_answer";
        throw error;
    }

    const classes = [];
    for (const item of list.slice(0, MAX_CLASSES)) {
        const cls = cleanClass(item);
        if (!cls) continue;
        const overlaps = classes.some(
            (c) => c.day === cls.day && toMinutes(c.start) < toMinutes(cls.end) && toMinutes(cls.start) < toMinutes(c.end)
        );
        if (!overlaps) classes.push(cls);
    }

    return { classes, dropped: list.length - classes.length };
}

module.exports = { parseScheduleImage, checkImage, MAX_IMAGE_BYTES, SYSTEM };
