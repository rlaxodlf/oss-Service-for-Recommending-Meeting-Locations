// 캠퍼스 장소 추천: 만날 시간이 정해지면, 각자 직전 수업 건물 → 장소 → 직후 수업 건물로 걷는 시간이 가장 적은 곳을 고른다.
//
// 데이터: data/buildings.json(건물 이름·별칭·좌표), data/places.json(장소 이름·종류·좌표·수용 인원). 둘 다 OpenStreetMap에서 가져왔다.
// 도보 시간은 두 지점의 직선거리에 우회 계수와 걷는 속도를 적용한 추정값이다.

const buildingsData = require("../data/buildings.json");
const placesData = require("../data/places.json");

const DETOUR = 1.3;       // 직선거리 → 실제 걷는 거리 (길이 직선이 아니고, 광운대는 언덕이 있다)
const WALK_KMH = 4.3;      // 걷는 속도 (시속 km). 여성의 평균 보행 속도를 기준으로 여유 있게 잡았다
const WALK_M_PER_MIN = (WALK_KMH * 1000) / 60;
const LINK_GAP_MIN = 120;  // 수업이 이 시간(분)보다 더 떨어져 있으면 그 수업에서 오가는 것으로 보지 않는다
const WALK_PENALTY = 4;    // 점수: 한 사람당 평균 도보 1분마다 깎는 점
const MAX_PENALTY = 2;     // 점수: 가장 오래 걷는 사람의 도보 1분마다 깎는 점
const TOP_N = 5;

const toMin = (t) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
};

// 두 좌표 사이 직선거리(m)
function distanceM(a, b) {
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
}

// 두 지점 사이 도보 시간(분, 소수 첫째 자리까지). 같은 지점이면 0
// 분 단위로 올림하면 짧은 길을 여러 번 걷는 쪽이 억울하게 손해를 보므로 소수로 계산하고, 화면에서 반올림해 보여 준다
function walkMinutes(a, b) {
    return Math.round(((distanceM(a, b) * DETOUR) / WALK_M_PER_MIN) * 10) / 10;
}

const normalize = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, "");

// 수업의 건물 글자("새빛관 104", "saebit", "?")를 건물 데이터로 바꾼다. 모르면 null
function findBuilding(text, buildings = buildingsData.buildings) {
    const t = normalize(text);
    if (!t || t === "?") return null;
    let best = null;
    for (const b of buildings) {
        const keys = [b.name, ...b.aliases].map(normalize);
        // 긴 별칭이 먼저 맞도록 가장 긴 일치를 고른다 ("80주년기념관"이 "기념관"보다 우선)
        for (const k of keys) {
            if (k && t.includes(k) && (!best || k.length > best.len)) best = { building: b, len: k.length };
        }
    }
    return best ? best.building : null;
}

// 팀원 한 명의 이 시간 기준 직전·직후 수업 건물. 너무 멀리 떨어진 수업은 쓰지 않는다
function neighborBuildings(member, slot, buildings) {
    const start = toMin(slot.start);
    const end = toMin(slot.end);
    const sameDay = (member.classes || []).filter((c) => c.day === slot.day && c.start && c.end);

    const before = sameDay.filter((c) => toMin(c.end) <= start && start - toMin(c.end) <= LINK_GAP_MIN)
        .sort((a, b) => toMin(b.end) - toMin(a.end))[0];
    const after = sameDay.filter((c) => toMin(c.start) >= end && toMin(c.start) - end <= LINK_GAP_MIN)
        .sort((a, b) => toMin(a.start) - toMin(b.start))[0];

    const resolve = (c) => {
        if (!c) return { class: null, building: null, unknown: false };
        const building = findBuilding(c.building, buildings);
        return { class: c, building, unknown: !building };
    };
    return { before: resolve(before), after: resolve(after) };
}

// 장소 후보를 점수로 정렬한다.
// options: { category, groupSize } — 종류와 인원 조건. 종류가 없으면 모두, 인원이 장소 수용 인원보다 많으면 뺀다
// 반환: { places: [{ placeId, name, category, ..., totalWalk, avgWalk, maxWalk, score, people: [...] }], unknownCount, filteredBy }
function recommendPlaces(room, slot, options = {}, data = {}) {
    const buildings = data.buildings ?? buildingsData.buildings;
    const places = data.places ?? placesData.places;
    const members = room.members || [];
    const groupSize = options.groupSize ?? members.length;

    const neighbors = members.map((m) => ({ member: m, ...neighborBuildings(m, slot, buildings) }));
    // 건물을 알 수 없는 수업(강의실 "?" 등)은 걷는 시간을 계산하지 않는다. 몇 곳이나 빠졌는지 알려 준다
    const unknownCount = neighbors.reduce((n, p) => n + (p.before.unknown ? 1 : 0) + (p.after.unknown ? 1 : 0), 0);

    const candidates = places.filter((p) =>
        (!options.category || p.category === options.category) && (p.capacity ?? Infinity) >= groupSize);

    const ranked = candidates.map((place) => {
        const people = neighbors.map((n) => {
            const toPlace = n.before.building ? walkMinutes(n.before.building, place) : 0;
            const fromPlace = n.after.building ? walkMinutes(place, n.after.building) : 0;
            return {
                scheduleId: n.member.scheduleId,
                nickname: n.member.nickname,
                from: n.before.building ? n.before.building.name : null,
                to: n.after.building ? n.after.building.name : null,
                walkTo: n.before.building ? toPlace : null,
                walkFrom: n.after.building ? fromPlace : null,
                total: Math.round((toPlace + fromPlace) * 10) / 10
            };
        });
        const totals = people.map((p) => p.total);
        const totalWalk = Math.round(totals.reduce((a, b) => a + b, 0) * 10) / 10;
        const avgWalk = people.length ? totalWalk / people.length : 0;
        const maxWalk = totals.length ? Math.max(...totals) : 0; // 이미 소수 첫째 자리
        const score = Math.max(0, Math.round(100 - WALK_PENALTY * avgWalk - MAX_PENALTY * maxWalk));
        return {
            placeId: place.id,
            name: place.name,
            category: place.category,
            tags: place.tags,
            desc: place.desc,
            capacity: place.capacity,
            totalWalk,
            avgWalk: Math.round(avgWalk * 10) / 10,
            maxWalk,
            score,
            people
        };
    });

    // 점수 → 가장 오래 걷는 사람이 적은 순 → 이름 순 (같은 입력이면 같은 순서가 나오도록)
    ranked.sort((a, b) => b.score - a.score || a.maxWalk - b.maxWalk || a.name.localeCompare(b.name));

    return {
        places: ranked.slice(0, options.limit ?? TOP_N),
        candidateCount: ranked.length,
        unknownCount,
        knownCount: neighbors.reduce((n, p) => n + (p.before.building ? 1 : 0) + (p.after.building ? 1 : 0), 0)
    };
}

module.exports = {
    distanceM, walkMinutes, findBuilding, neighborBuildings, recommendPlaces,
    DETOUR, WALK_KMH, WALK_M_PER_MIN, LINK_GAP_MIN, TOP_N,
    categories: placesData.categories
};
