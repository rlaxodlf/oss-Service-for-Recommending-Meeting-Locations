// 팀원이 쓴 조건 문장을 LLM으로 조건 목록으로 바꾼다.
// LLM 답은 사용자 입력처럼 믿지 않는다. 형식을 검사해 맞는 조건만 돌려주고, 확정은 사용자가 화면에서 한다.

const { askJson } = require("./llm");
const { validateConstraints, normalizeConstraints, MAX_CONSTRAINTS } = require("../rules/constraints");

const MAX_TEXT_LENGTH = 200;

const SYSTEM = `당신은 조별과제 회의 시간을 정하는 앱의 입력 분석 도구입니다.
팀원이 자기가 언제 되는지, 언제 안 되는지를 한국어 문장으로 쓰면 요일별 시간 조건으로 바꿔 JSON 객체 하나로만 답합니다.
JSON 앞뒤에 다른 글이나 마크다운 코드 블록을 붙이지 않습니다.

형식: {"constraints": [조건, ...]}
조건 하나는 요일 하나에 대한 것이고, 아래 다섯 모양 중 하나입니다. 다른 키는 쓰지 않습니다.
- 그 시각 이후만 가능: {"day": "thu", "after": "16:00"}
- 그 시각 전까지만 가능: {"day": "fri", "before": "15:00"}
- 두 시각 사이만 가능: {"day": "wed", "after": "13:00", "before": "17:00"}
- 그 시간만 안 됨: {"day": "tue", "notFrom": "14:00", "notTo": "16:00"}
- 하루 종일 안 됨: {"day": "mon", "off": true}

규칙:
1. day는 "mon", "tue", "wed", "thu", "fri", "sat", "sun" 중 하나입니다. "평일"은 mon~fri 다섯 개, "주말"은 sat와 sun, "매일"이나 "항상"은 일곱 요일 모두로 나눠 씁니다.
2. 시각은 24시간제 "HH:MM"입니다. 회의는 낮에 잡으므로 오전·오후 표시 없이 1시~8시라고 하면 오후(13:00~20:00)로 봅니다. 9시~12시는 그대로 09:00~12:00입니다. "반"은 30분입니다.
3. "오전만"은 before "12:00", "오후만"은 after "12:00", "점심 이후"는 after "13:00"입니다.
4. "안 돼요", "못 가요", "힘들어요"처럼 안 되는 시간을 말하면 반대쪽만 가능한 것으로 바꿉니다.
   "오후는 안 돼요"는 before "12:00", "오전은 안 돼요"는 after "12:00",
   "N시 이후는 안 돼요"는 before N시, "N시 전에는 안 돼요"는 after N시입니다.
5. 시간 조건이 아닌 내용(장소, 기분, 이유)은 무시합니다. 시간 조건이 하나도 없으면 {"constraints": []}로 답합니다.

예:
입력: 목요일은 4시 이후만 가능해요
답: {"constraints": [{"day": "thu", "after": "16:00"}]}
입력: 월요일은 안 되고 수요일 2시부터 4시까지 알바 있어요
답: {"constraints": [{"day": "mon", "off": true}, {"day": "wed", "notFrom": "14:00", "notTo": "16:00"}]}
입력: 주말엔 오전만 돼요
답: {"constraints": [{"day": "sat", "before": "12:00"}, {"day": "sun", "before": "12:00"}]}
입력: 금요일 오후는 안 돼요
답: {"constraints": [{"day": "fri", "before": "12:00"}]}
입력: 화요일은 5시 넘으면 힘들어요
답: {"constraints": [{"day": "tue", "before": "17:00"}]}`;

const KEYS = ["day", "after", "before", "notFrom", "notTo", "off"];

// "9:00" → "09:00"처럼 모델이 자주 틀리는 모양을 고친다. 그 밖의 값은 그대로 두고 검사에 맡긴다
function padTime(value) {
    return typeof value === "string" && /^\d:\d\d$/.test(value) ? "0" + value : value;
}

// 모델 답에서 알려진 키만 남긴다
function pickFields(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const result = {};
    for (const key of KEYS) {
        if (item[key] !== undefined && item[key] !== null) {
            result[key] = key === "day" && typeof item[key] === "string"
                ? item[key].trim().toLowerCase().slice(0, 3)
                : padTime(item[key]);
        }
    }
    return result;
}

function checkText(text) {
    if (typeof text !== "string" || !text.trim()) {
        return "조건 문장을 입력해 주세요.";
    }
    if (text.length > MAX_TEXT_LENGTH) {
        return `조건 문장은 ${MAX_TEXT_LENGTH}자까지 쓸 수 있습니다.`;
    }
    return null;
}

// 문장 → { constraints, dropped }. dropped는 형식이 틀려 버린 조건 수
// LLM 호출이 실패하면 LlmError를 그대로 던진다
async function parseConstraintText(text, ask = askJson) {
    const answer = await ask(SYSTEM, text.trim());
    const list = Array.isArray(answer?.constraints) ? answer.constraints : null;

    if (!list) {
        const error = new Error("LLM 답에 constraints 목록이 없습니다.");
        error.kind = "bad_answer";
        throw error;
    }

    const picked = list.slice(0, MAX_CONSTRAINTS).map(pickFields);
    const valid = picked.filter((c) => validateConstraints([c]).length === 0);

    return {
        constraints: normalizeConstraints(valid),
        dropped: list.length - valid.length
    };
}

module.exports = { parseConstraintText, checkText, MAX_TEXT_LENGTH, SYSTEM };
