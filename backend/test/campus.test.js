// 캠퍼스 장소 추천 시험: 건물 찾기, 도보 시간, 순위 계산, 실제 데이터 점검
const test = require("node:test");
const assert = require("node:assert/strict");
const campus = require("../rules/campus");
const { buildings } = require("../data/buildings.json");
const { places, categories } = require("../data/places.json");

// 계산을 눈으로 따라갈 수 있게 직선 위에 놓은 가짜 데이터 (위도 0.001도 ≈ 111m)
const B = [
    { id: "a", name: "가관", aliases: ["가", "a"], lat: 37.0, lon: 127.0 },
    { id: "b", name: "나관", aliases: ["나", "b"], lat: 37.002, lon: 127.0 }
];
const P = [
    { id: "near-a", name: "가옆", category: "cafe", tags: [], desc: "", capacity: 6, lat: 37.0002, lon: 127.0 },
    { id: "middle", name: "가운데", category: "meal", tags: [], desc: "", capacity: 20, lat: 37.001, lon: 127.0 },
    { id: "near-b", name: "나옆", category: "cafe", tags: [], desc: "", capacity: 6, lat: 37.0018, lon: 127.0 }
];
const data = { buildings: B, places: P };
const slot = { day: "mon", start: "12:00", end: "13:00" };
const member = (n, classes) => ({ scheduleId: "id-" + n, nickname: n, classes });

test("두 지점 사이 직선거리와 도보 시간", () => {
    const d = campus.distanceM(B[0], B[1]);
    assert.ok(d > 220 && d < 224, "위도 0.002도는 약 222m: " + d);
    // 222m × 1.3 ÷ (4300m ÷ 60분 = 71.7m/분) = 4.03 → 4.0분
    assert.equal(campus.WALK_KMH, 4.3);
    assert.equal(campus.walkMinutes(B[0], B[1]), 4);
    assert.equal(campus.walkMinutes(B[0], B[0]), 0);
});

test("수업의 건물 글자를 건물로 바꾼다 (이름·별칭·호수 붙은 글자, 모르면 null)", () => {
    const all = buildings;
    assert.equal(campus.findBuilding("새빛관 104", all).id, "saebit");
    assert.equal(campus.findBuilding("SAEBIT", all).id, "saebit");
    assert.equal(campus.findBuilding("새빛 관 304", all).id, "saebit", "띄어쓰기가 달라도 찾는다");
    assert.equal(campus.findBuilding("80주년기념관 201", all).id, "anniv80", "더 긴 별칭이 먼저 맞는다");
    assert.equal(campus.findBuilding("?", all), null);
    assert.equal(campus.findBuilding("", all), null);
    assert.equal(campus.findBuilding("없는건물 1", all), null);
});

test("직전·직후 수업은 같은 요일에서 가장 가까운 것이고, 너무 멀면 쓰지 않는다", () => {
    const m = member("가", [
        { day: "mon", start: "09:00", end: "10:00", building: "a" },  // 2시간 전: 한계 안
        { day: "mon", start: "10:00", end: "11:00", building: "a" },  // 더 가까운 직전
        { day: "mon", start: "14:00", end: "15:00", building: "b" },  // 직후
        { day: "mon", start: "17:00", end: "18:00", building: "b" },  // 너무 멀다
        { day: "tue", start: "11:00", end: "12:00", building: "b" }   // 다른 요일
    ]);
    const n = campus.neighborBuildings(m, slot, B);
    assert.equal(n.before.class.start, "10:00");
    assert.equal(n.after.class.start, "14:00");

    const far = campus.neighborBuildings(member("나", [{ day: "mon", start: "07:00", end: "09:00", building: "a" }]), slot, B);
    assert.equal(far.before.class, null, "3시간 전 수업은 오가는 길로 보지 않는다");
});

test("가는 길·오는 길 도보 시간을 합쳐 가까운 장소가 위로 온다", () => {
    // 가관에서 수업을 듣고, 이 시간 뒤에도 가관으로 돌아가는 사람: 가관 옆 장소가 가장 짧다
    const room = { members: [member("가", [{ day: "mon", start: "11:00", end: "12:00", building: "a" }, { day: "mon", start: "13:00", end: "14:00", building: "a" }])] };
    const r = campus.recommendPlaces(room, slot, {}, data);
    assert.equal(r.places[0].placeId, "near-a");
    const p = r.places[0].people[0];
    assert.equal(p.total, Math.round((p.walkTo + p.walkFrom) * 10) / 10);
    assert.equal(r.places[0].totalWalk, p.total);
    assert.equal(r.unknownCount, 0);
    assert.equal(r.places.at(-1).placeId, "near-b", "가장 먼 장소가 맨 아래다");
});

test("두 건물 사이를 오가는 사람은 길 위 어디든 합이 같고, 이름 순으로 정해진다", () => {
    const room = { members: [member("가", [{ day: "mon", start: "11:00", end: "12:00", building: "a" }, { day: "mon", start: "13:00", end: "14:00", building: "b" }])] };
    const totals = campus.recommendPlaces(room, slot, {}, data).places.map(p => p.totalWalk);
    assert.ok(Math.max(...totals) - Math.min(...totals) < 0.2, "일직선 위에서는 거의 같다: " + totals);
});

test("여러 명이면 모두의 도보 시간 합과 가장 오래 걷는 사람을 함께 본다", () => {
    const room = { members: [
        member("가", [{ day: "mon", start: "11:00", end: "12:00", building: "a" }]),
        member("나", [{ day: "mon", start: "11:00", end: "12:00", building: "b" }])
    ] };
    const r = campus.recommendPlaces(room, slot, {}, data);
    assert.equal(r.places[0].placeId, "middle", "두 사람의 중간 지점이 가장 공평하다");
    const near = r.places.find(p => p.placeId === "near-a");
    assert.ok(near.maxWalk > r.places[0].maxWalk, "한쪽에 치우친 곳은 먼 사람이 오래 걷는다");
});

test("종류와 인원 조건으로 후보를 거른다", () => {
    const room = { members: [member("가", [])] };
    const cafes = campus.recommendPlaces(room, slot, { category: "cafe" }, data);
    assert.deepEqual(cafes.places.map(p => p.category), ["cafe", "cafe"]);

    const big = campus.recommendPlaces(room, slot, { groupSize: 10 }, data);
    assert.deepEqual(big.places.map(p => p.placeId), ["middle"], "수용 인원 6인 곳은 10명에게서 빠진다");
});

test("건물을 모르는 수업은 계산에서 빼고 몇 곳이 빠졌는지 알린다", () => {
    const room = { members: [member("가", [
        { day: "mon", start: "11:00", end: "12:00", building: "?" },
        { day: "mon", start: "13:00", end: "14:00", building: "b" }
    ])] };
    const r = campus.recommendPlaces(room, slot, {}, data);
    assert.equal(r.unknownCount, 1);
    assert.equal(r.knownCount, 1);
    const p = r.places[0].people[0];
    assert.equal(p.walkTo, null);
    assert.equal(p.from, null);
});

test("수업 정보가 전혀 없어도 오류 없이 순위를 만든다 (점수는 모두 같다)", () => {
    const r = campus.recommendPlaces({ members: [member("가", [])] }, slot, {}, data);
    assert.equal(r.knownCount, 0);
    assert.ok(r.places.every(p => p.score === 100));
});

test("같은 입력이면 같은 순서가 나온다", () => {
    const room = { members: [member("가", [{ day: "mon", start: "11:00", end: "12:00", building: "a" }])] };
    const a = campus.recommendPlaces(room, slot, {}, data).places.map(p => p.placeId);
    const b = campus.recommendPlaces(room, slot, {}, data).places.map(p => p.placeId);
    assert.deepEqual(a, b);
});

test("실제 데이터 점검: 건물·장소 id가 겹치지 않고, 좌표가 광운대 근처이며, 종류가 정의돼 있다", () => {
    for (const list of [buildings, places]) {
        assert.equal(new Set(list.map(x => x.id)).size, list.length, "id 중복");
        for (const x of list) {
            assert.ok(Math.abs(x.lat - 37.619) < 0.01 && Math.abs(x.lon - 127.06) < 0.01, `${x.name} 좌표가 캠퍼스 근처가 아니다`);
        }
    }
    for (const p of places) {
        assert.ok(Object.hasOwn(categories, p.category), `${p.name}: 정의되지 않은 종류 ${p.category}`);
        assert.ok(p.capacity > 0);
    }
    for (const b of buildings) assert.ok(b.aliases.length > 0, `${b.name}: 별칭이 필요하다`);
});

test("시연용 데이터의 건물(saebit, bima)을 찾을 수 있다", () => {
    assert.equal(campus.findBuilding("saebit").name, "새빛관");
    assert.equal(campus.findBuilding("bima").name, "비마관");
});
