// 학생 모드: 팀원이 문장으로 쓴 시간 조건("목요일은 4시 이후만 가능해요")을 계산할 수 있는 값으로 다룬다.
//
// 조건 하나는 요일 하나에 대한 제한이다. 모양은 넷 중 하나다.
//   { day: "thu", after: "16:00" }                    목요일은 16:00 이후만 가능
//   { day: "fri", before: "15:00" }                   금요일은 15:00 전까지만 가능
//   { day: "wed", after: "13:00", before: "17:00" }   수요일은 13:00~17:00 사이만 가능
//   { day: "tue", notFrom: "14:00", notTo: "16:00" }  화요일 14:00~16:00은 안 됨
//   { day: "mon", off: true }                         월요일은 하루 종일 안 됨
//
// 공통 시간 계산(rules/slots.js)은 조건을 "그 시간에는 수업이 있다"처럼 바쁜 시간으로 바꿔 함께 뺀다.

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_CONSTRAINTS = 14;

function toMinutes(time) {
    const [hour, minute] = time.split(":").map(Number);
    return hour * 60 + minute;
}

const has = (value) => value !== undefined && value !== null;

// 시각 하나를 검사한다. 잘못됐으면 오류 문장, 맞으면 null
function checkTime(value, label) {
    if (typeof value !== "string" || !TIME_PATTERN.test(value)) {
        return `${label}은 HH:MM 형식이어야 합니다.`;
    }
    return null;
}

// 조건 하나를 검사해 오류 문장을 모은다
function checkConstraint(c, at) {
    if (!c || typeof c !== "object" || Array.isArray(c)) {
        return [`${at}의 형식이 올바르지 않습니다.`];
    }

    const errors = [];
    if (!DAYS.includes(c.day)) {
        errors.push(`${at}의 요일이 올바르지 않습니다.`);
    }
    if (has(c.off) && typeof c.off !== "boolean") {
        errors.push(`${at}의 off 값은 true 또는 false여야 합니다.`);
    }

    const off = c.off === true;
    const only = has(c.after) || has(c.before);
    const not = has(c.notFrom) || has(c.notTo);

    if ([off, only, not].filter(Boolean).length !== 1) {
        errors.push(`${at}은 "이후·전까지만", "이 시간 안 됨", "하루 종일 안 됨" 중 하나여야 합니다.`);
        return errors;
    }

    if (only) {
        const timeErrors = [
            has(c.after) ? checkTime(c.after, `${at}의 시작 시각`) : null,
            has(c.before) ? checkTime(c.before, `${at}의 끝 시각`) : null
        ].filter(Boolean);
        errors.push(...timeErrors);
        if (timeErrors.length === 0 && has(c.after) && has(c.before) && toMinutes(c.after) >= toMinutes(c.before)) {
            errors.push(`${at}: 시작 시각이 끝 시각보다 빨라야 합니다.`);
        }
    }

    if (not) {
        const timeErrors = [
            checkTime(c.notFrom, `${at}의 안 되는 시간 시작`),
            checkTime(c.notTo, `${at}의 안 되는 시간 끝`)
        ].filter(Boolean);
        errors.push(...timeErrors);
        if (timeErrors.length === 0 && toMinutes(c.notFrom) >= toMinutes(c.notTo)) {
            errors.push(`${at}: 안 되는 시간의 시작이 끝보다 빨라야 합니다.`);
        }
    }

    return errors;
}

// 조건 목록의 형식을 검사한다. 문제가 없으면 빈 배열
function validateConstraints(constraints) {
    if (!Array.isArray(constraints)) {
        return ["조건 목록(constraints)은 배열이어야 합니다."];
    }
    if (constraints.length > MAX_CONSTRAINTS) {
        return [`조건은 ${MAX_CONSTRAINTS}개까지 넣을 수 있습니다.`];
    }
    return constraints.flatMap((c, i) => checkConstraint(c, `${i + 1}번째 조건`));
}

// 저장할 필드만 남기고, 똑같은 조건은 하나로 합치고, 요일 순으로 정렬한다.
// validateConstraints를 통과한 목록에만 쓴다.
function normalizeConstraints(constraints) {
    const seen = new Set();
    const result = [];

    for (const c of constraints) {
        let item;
        if (c.off === true) {
            item = { day: c.day, off: true };
        } else if (has(c.notFrom)) {
            item = { day: c.day, notFrom: c.notFrom, notTo: c.notTo };
        } else {
            item = { day: c.day };
            if (has(c.after)) item.after = c.after;
            if (has(c.before)) item.before = c.before;
        }

        const key = JSON.stringify(item);
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(item);
    }

    const firstTime = (c) => c.after ?? c.notFrom ?? c.before ?? "";
    return result.sort((a, b) =>
        DAYS.indexOf(a.day) - DAYS.indexOf(b.day) ||
        firstTime(a).localeCompare(firstTime(b))
    );
}

// 조건 → 바쁜 시간 [{ day, start, end }]. 공통 시간 계산이 수업과 똑같이 뺀다.
// 하루의 처음과 끝은 "00:00"과 "24:00"으로 두고, 회의 가능 시간(09~18시) 밖은 slots.js가 잘라 낸다.
function constraintsToBusy(constraints) {
    if (!Array.isArray(constraints)) return [];

    const busy = [];

    for (const c of constraints) {
        if (!c || !DAYS.includes(c.day)) continue;

        if (c.off === true) {
            busy.push({ day: c.day, start: "00:00", end: "24:00" });
        } else if (c.notFrom && c.notTo) {
            busy.push({ day: c.day, start: c.notFrom, end: c.notTo });
        } else {
            if (c.after) busy.push({ day: c.day, start: "00:00", end: c.after });
            if (c.before) busy.push({ day: c.day, start: c.before, end: "24:00" });
        }
    }

    return busy;
}

module.exports = {
    DAYS,
    MAX_CONSTRAINTS,
    validateConstraints,
    normalizeConstraints,
    constraintsToBusy
};
