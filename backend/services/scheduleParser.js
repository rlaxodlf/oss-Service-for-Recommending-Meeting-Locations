// 시간표 캡처 이미지를 LLM으로 읽어 수업 목록으로 바꾼다.
// LLM 답은 사용자 입력처럼 믿지 않는다. 형식이 맞는 수업만 돌려주고, 확정은 사용자가 화면에서 고친 뒤 저장해서 한다.
// 이미지는 분석하는 동안만 메모리에 있고 저장하지 않는다.

const { askJson } = require("./llm");

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CLASSES = 40;
const MAX_ROOM_LENGTH = 50;

// 강의실을 읽을 수 없을 때 돌려주는 값. 화면에서 사용자가 직접 고친다
const UNKNOWN_ROOM = "?";

const SYSTEM = `당신은 대학교 시간표 캡처 이미지를 읽는 도구입니다.
이미지에서 수업 칸을 찾아, 수업마다 과목명·요일·시작 시각·끝 시각·강의실을 JSON 객체 하나로만 답합니다.
JSON 앞뒤에 다른 글이나 마크다운 코드 블록을 붙이지 않습니다.

형식: {"classes": [{"name": "운영체제", "day": "mon", "start": "10:30", "end": "12:00", "room": "한울관 301"}, ...]}

규칙:
1. day는 "mon", "tue", "wed", "thu", "fri", "sat", "sun" 중 하나입니다. (월화수목금토일)
2. start와 end는 24시간제 "HH:MM"입니다. 칸 안에 시각이 적혀 있으면 그대로 옮깁니다.
3. 칸에 시각이 없고 왼쪽에 교시 번호(0, 1, 2, …)만 있는 시간표라면 아래 광운대 교시표로 바꿉니다.
   수업 칸이 걸친 첫 교시의 시작 시각이 start, 마지막 교시의 끝 시각이 end입니다.
     0교시 08:00~09:15   1교시 09:15~10:30   2교시 10:30~11:45
     3교시 12:00~13:15   4교시 13:30~14:45   5교시 15:00~16:15   6교시 16:30~17:45
     7교시 18:00~19:15
   8교시 이후는 시각을 알 수 없습니다. 시각이 적혀 있지 않은 칸이 8교시 이후에 걸치면 start와 end를 "" (빈 문자열)로 둡니다.
   칸에 적힌 시각이 이 표와 다르면 칸에 적힌 시각을 우선합니다. 어느 경우에도 시각을 짐작해 만들지 않습니다.
4. room은 칸에 적힌 강의실(건물과 호수)입니다. 아래 순서로 정합니다.
   (1) 강의실이 또렷하게 보이면 그대로 씁니다.
   (2) 칸이 잘려 있거나 글자가 일부만 보이거나 흐려서 확실하지 않으면, 같은 과목이 다른 요일에 있는지 찾습니다.
       있고 그쪽 강의실이 또렷하게 보이면 그 강의실을 씁니다.
   (3) 그래도 알 수 없으면 "?"로 씁니다. 짐작해서 채우지 않습니다.
5. 같은 수업이 여러 요일에 있으면 요일마다 하나씩 따로 씁니다. 과목명은 칸에 적힌 대로 씁니다.
6. 시간표가 아닌 이미지이거나 수업을 하나도 읽을 수 없으면 {"classes": []}로 답합니다.
7. 교수명 등 그 밖의 정보는 쓰지 않습니다.`;

const USER_TEXT = "이 시간표 캡처의 수업 목록을 JSON으로 알려 주세요.";

// "9:00" → "09:00"처럼 모델이 자주 틀리는 모양을 고친다
function padTime(value) {
    return typeof value === "string" && /^\d:\d\d$/.test(value) ? "0" + value : value;
}

function toMinutes(time) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// 비교용 과목명: 공백을 없애 "운영 체제"와 "운영체제"를 같은 과목으로 본다
function normalizeName(name) {
    return typeof name === "string" ? name.replace(/\s+/g, "") : "";
}

// 강의실이 정해지지 않은 값인가 (빈 문자열, "?" 같은 표시)
function isUnknownRoom(room) {
    return !room || !room.replace(/[?？\s]/g, "");
}

// 모델 답의 수업 하나를 { day, start, end, building, name }으로 만든다. 쓸 수 없으면 null
// name은 같은 과목의 강의실을 찾는 데만 쓰고 돌려주지 않는다
function cleanClass(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;

    const day = typeof item.day === "string" ? item.day.trim().toLowerCase().slice(0, 3) : "";
    const start = padTime(item.start);
    const end = padTime(item.end);
    const startMin = toMinutes(start);
    const endMin = toMinutes(end);

    if (!DAYS.includes(day) || startMin === null || endMin === null || startMin >= endMin) return null;

    const room = typeof item.room === "string" ? item.room.trim().slice(0, MAX_ROOM_LENGTH) : "";
    return {
        day,
        start,
        end,
        building: isUnknownRoom(room) ? UNKNOWN_ROOM : room,
        name: normalizeName(item.name)
    };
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

// 강의실을 모르는 수업에, 같은 과목의 다른 요일 수업에서 읽은 강의실을 채운다.
// 모델에게도 같은 규칙을 시키지만 모델이 놓칠 수 있어서 서버가 한 번 더 확인한다
function fillRoomsFromSameCourse(classes) {
    const knownRoom = new Map();
    for (const c of classes) {
        if (c.name && c.building !== UNKNOWN_ROOM && !knownRoom.has(c.name)) {
            knownRoom.set(c.name, c.building);
        }
    }
    for (const c of classes) {
        if (c.building === UNKNOWN_ROOM && c.name && knownRoom.has(c.name)) {
            c.building = knownRoom.get(c.name);
        }
    }
}

// 이미지 → { classes, dropped }. dropped는 시각이 없거나 틀려 버린 수업 수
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

    fillRoomsFromSameCourse(classes);

    return {
        classes: classes.map(({ day, start, end, building }) => ({ day, start, end, building })),
        dropped: list.length - classes.length
    };
}

module.exports = { parseScheduleImage, checkImage, MAX_IMAGE_BYTES, UNKNOWN_ROOM, SYSTEM };
