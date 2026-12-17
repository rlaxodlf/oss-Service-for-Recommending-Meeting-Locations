// 서버와의 통신 코드를 한 파일에 모은다.
// 백엔드 API가 바뀌면 이 파일만 수정하면 된다.

// 백엔드 서버 주소. 로컬 개발(프론트 5500, 백엔드 3000)일 때만 따로 지정하고,
// 그 밖에는 화면과 같은 주소로 요청한다. (서버가 화면과 API를 함께 제공하는 배포 환경)
const API = location.port === "5500" ? "http://localhost:3000" : "";

// true이면 시간표 저장 API(POST /rooms/:id/schedules)를 호출하지 않고 가짜 응답을 사용한다.
// 서버에 해당 API가 구현되면 false로 변경한다.
const USE_MOCK_SCHEDULES = false;

// true이면 캡처 분석 API(POST /schedules/parse) 대신 가짜 응답을 사용한다.
// 서버에 해당 API가 구현되면 false로 변경한다.
const USE_MOCK_PARSE = false;

// 업로드 제한. 서버에서도 동일하게 검증해야 한다.
const MAX_IMAGE_MB = 5;
const IMAGE_TYPES = ["image/png", "image/jpeg"];

// 화면에서는 한글 요일·시간대를 쓰고, 서버에는 영어 코드로 보낸다. 주말 수업도 받는다.
const DAYS = ["월", "화", "수", "목", "금", "토", "일"];
const DAY_CODES = { "월": "mon", "화": "tue", "수": "wed", "목": "thu", "금": "fri", "토": "sat", "일": "sun" };
const PREFERRED_TIMES = ["오전", "오후", "저녁"];
const PREFERRED_CODES = { "오전": "morning", "오후": "afternoon", "저녁": "evening" };

// 코드 → 한글 변환 (서버 응답을 화면에 보여 줄 때 사용)
const invert = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [v, k]));
const DAY_LABELS = invert(DAY_CODES);
const PREFERRED_LABELS = invert(PREFERRED_CODES);

// 화면 형식 { nickname, preferredTimes: ["오후"], classes: [{ day: "월", start, end, room }] }
// → 서버 형식 { nickname, preferred: ["afternoon"], classes: [{ day: "mon", start, end, building }] }
function toServerSchedule({ nickname, preferredTimes, classes }) {
  return {
    nickname,
    preferred: preferredTimes.map((t) => PREFERRED_CODES[t] ?? t),
    classes: classes.map((c) => ({
      day: DAY_CODES[c.day] ?? c.day,
      start: c.start,
      end: c.end,
      building: c.room,
    })),
  };
}

// 서버 형식의 시간표 → 화면 형식 (내 시간표를 다시 불러올 때 사용)
function fromServerSchedule(schedule) {
  return {
    nickname: schedule.nickname,
    preferredTimes: (schedule.preferred || []).map((p) => PREFERRED_LABELS[p] ?? p),
    classes: schedule.classes.map((c) => ({
      day: DAY_LABELS[c.day] ?? c.day,
      start: c.start,
      end: c.end,
      room: c.building,
    })),
  };
}

// 서버 오류 응답에서 화면에 보여 줄 문장을 만든다.
// 서버는 { error: "..." } 또는 검증 실패 시 { message, errors: [...] } 형식으로 보낸다.
function errorText(data, fallback = "요청을 처리하지 못했어요.") {
  if (data && Array.isArray(data.errors) && data.errors.length > 0) return data.errors.join("\n");
  return (data && (data.error || data.message)) || fallback;
}

// 공통 요청 함수. 응답 본문이 JSON이 아니어도 실패하지 않도록 처리한다.
// 무료 서버는 한동안 쓰지 않으면 잠들어서 첫 요청이 최대 1분 걸린다.
// 응답이 늦어지면 멈춘 게 아니라는 것을 화면 위쪽 띠로 알리고, 응답이 오면 걷는다.
// 캡처 분석은 원래 오래 걸리고 화면에 "분석 중" 문구가 따로 있어서 띠를 띄우지 않는다.
const SLOW_NOTICE_MS = 3000;
let slowRequests = 0;

function setSlowNotice(on) {
  let bar = document.getElementById("slow-notice");
  if (!on) {
    if (bar) bar.hidden = true;
    return;
  }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "slow-notice";
    bar.className = "slow-notice";
    bar.setAttribute("role", "status");
    bar.textContent = "서버를 깨우는 중이에요. 무료 서버라 한동안 쓰지 않으면 첫 접속에 최대 1분 걸려요. 조금만 기다려 주세요.";
    document.body.prepend(bar);
  }
  bar.hidden = false;
}

async function request(path, options = {}) {
  const watch = !path.startsWith("/schedules/parse");
  let counted = false; // 이 요청이 띠를 띄우는 데 참여했는지
  const timer = watch ? setTimeout(() => { counted = true; slowRequests += 1; setSlowNotice(true); }, SLOW_NOTICE_MS) : null;
  try {
    const res = await fetch(API + path, options);
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    if (timer) clearTimeout(timer);
    // 띠를 띄운 요청이 모두 끝났을 때만 걷는다 (다른 느린 요청이 아직 있으면 유지)
    if (counted) {
      slowRequests -= 1;
      if (slowRequests === 0) setSlowNotice(false);
    }
  }
}

const jsonOptions = (method, body, headers = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

// ===== 방 =====
function createRoom(name, minMinutes) {
  return request("/rooms", jsonOptions("POST", { name, minMinutes }));
}

function getRoom(roomId) {
  return request(`/rooms/${roomId}`);
}

// ===== 시간표 =====
function getSchedules(roomId) {
  return request(`/rooms/${roomId}/schedules`);
}

async function saveSchedule(roomId, payload) {
  if (USE_MOCK_SCHEDULES) {
    // 서버가 수정 토큰을 발급한다고 가정한 가짜 응답
    return { ok: true, status: 201, data: { scheduleId: "mock-" + Date.now(), editToken: "mock-token" } };
  }
  return request(`/rooms/${roomId}/schedules`, jsonOptions("POST", toServerSchedule(payload)));
}

function updateSchedule(roomId, scheduleId, editToken, payload) {
  return request(
    `/rooms/${roomId}/schedules/${scheduleId}`,
    jsonOptions("PATCH", toServerSchedule(payload), { "X-Edit-Token": editToken })
  );
}

function deleteSchedule(roomId, scheduleId, editToken) {
  return request(`/rooms/${roomId}/schedules/${scheduleId}`, {
    method: "DELETE",
    headers: { "X-Edit-Token": editToken },
  });
}

// ===== 공통 시간 추천 =====
function getRecommendations(roomId) {
  return request(`/rooms/${roomId}/recommendations`);
}

// 모두 비는 시간이 없을 때, 한 명만 빠지면 가능한 시간.
// 응답: { alternatives: [{ scheduleId, nickname, slotCount, slots: [{ day, start, end, duration, score }] }] }
function getAlternatives(roomId) {
  return request(`/rooms/${roomId}/alternatives`);
}

// ===== 캠퍼스 장소 추천 =====
// 응답: { slot, groupSize, category, places: [{ placeId, name, category, tags, desc, capacity, totalWalk, avgWalk, maxWalk, score,
//         people: [{ nickname, from, to, walkTo, walkFrom, total }] }], candidateCount, unknownCount, knownCount }
function getPlaces(roomId, slotId, { category = "", groupSize = "" } = {}) {
  const q = new URLSearchParams();
  if (category) q.set("category", category);
  if (groupSize) q.set("groupSize", groupSize);
  const qs = q.toString();
  return request(`/rooms/${roomId}/slots/${encodeURIComponent(slotId)}/places${qs ? "?" + qs : ""}`);
}

// ===== 시간 투표·동의 =====
// 응답: { memberCount, votedCount, staleCount, tally: [{ slotId, count, voters, slot }],
//         confirmedSlotId, confirmedSlot, votes: { scheduleId: slotId } }
function getSlotVotes(roomId) {
  return request(`/rooms/${roomId}/votes`);
}

// 내 표를 던지거나 바꾼다. 시간표를 등록할 때 받은 수정 토큰이 필요하다
function putSlotVote(roomId, scheduleId, editToken, slotId) {
  return request(`/rooms/${roomId}/votes/${scheduleId}`, jsonOptions("PUT", { slotId }, { "X-Edit-Token": editToken }));
}

function deleteSlotVote(roomId, scheduleId, editToken) {
  return request(`/rooms/${roomId}/votes/${scheduleId}`, {
    method: "DELETE",
    headers: { "X-Edit-Token": editToken },
  });
}

// ===== "이 시간 못 가요" =====
// 못 가는 시간으로 저장하면 서버가 그 시간을 바쁜 시간으로 빼고 추천을 다시 계산한다.
// 응답: { declines: [{ declineId, scheduleId, nickname, day, start, end }] }
function getDeclines(roomId) {
  return request(`/rooms/${roomId}/declines`);
}

function postDecline(roomId, scheduleId, editToken, slotId) {
  return request(`/rooms/${roomId}/declines/${scheduleId}`, jsonOptions("POST", { slotId }, { "X-Edit-Token": editToken }));
}

function deleteDecline(roomId, scheduleId, editToken, declineId) {
  return request(`/rooms/${roomId}/declines/${scheduleId}/${declineId}`, {
    method: "DELETE",
    headers: { "X-Edit-Token": editToken },
  });
}

// ===== 시간 조건 =====
// 조건 하나: { day: "thu", after: "16:00" } | { day, before } | { day, after, before }
//          | { day, notFrom, notTo } | { day, off: true }
// 문장을 조건으로 바꾼다. 서버가 LLM으로 분석하고 저장하지는 않는다.
// 실패하면 data.fallback === "manual" 이고, 화면은 직접 고르는 입력으로 안내한다.
function parseConstraints(roomId, text) {
  return request(`/rooms/${roomId}/constraints/parse`, jsonOptions("POST", { text }));
}

// 확인한 조건을 내 시간표에 저장한다. 빈 배열이면 조건을 모두 지운다.
function saveConstraints(roomId, scheduleId, editToken, constraints) {
  return request(
    `/rooms/${roomId}/schedules/${scheduleId}/constraints`,
    jsonOptions("PUT", { constraints }, { "X-Edit-Token": editToken })
  );
}

// 조건 한 개를 사람이 읽는 문장으로 ("목 16:00 이후만")
function describeConstraint(c) {
  const day = DAY_LABELS[c.day] ?? c.day;
  if (c.off) return `${day} 하루 종일 안 돼요`;
  if (c.notFrom) return `${day} ${c.notFrom}~${c.notTo} 안 돼요`;
  if (c.after && c.before) return `${day} ${c.after}~${c.before} 사이만`;
  if (c.after) return `${day} ${c.after} 이후만`;
  return `${day} ${c.before} 전까지만`;
}

// ===== 시간표 캡처 분석 =====
// 시간표 캡처 이미지를 서버로 보내 수업 목록을 받는다. 서버가 LLM으로 분석하며 결과를 저장하지는 않는다.
// 성공 시 data.classes = [{ day, start, end, room }] (화면 형식)
// 서버의 POST /schedules/parse는 방과 상관없이 이미지만 받으므로 방 번호가 필요 없다.
// 이미지는 data URL로 바꿔 JSON으로 보낸다. (파일 업로드용 라이브러리 없이 서버가 받을 수 있게 하려는 방식)
async function parseSchedule(file) {
  if (USE_MOCK_PARSE) {
    await new Promise((resolve) => setTimeout(resolve, 800)); // 분석에 걸리는 시간을 흉내 내는 지연
    return {
      ok: true,
      data: {
        classes: [
          { day: "월", start: "10:30", end: "12:00", room: "한울관 301" },
          { day: "수", start: "13:00", end: "14:30", room: "새빛관 205" },
        ],
      },
    };
  }
  const image = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("이미지를 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
  const result = await request("/schedules/parse", jsonOptions("POST", { image }));
  if (result.ok && Array.isArray(result.data?.classes)) {
    result.data.classes = fromServerSchedule({ classes: result.data.classes }).classes;
  }
  return result;
}

// 일반 모드용 캡처 분석: 같은 이미지에서 수업 목록을 읽되, 강의실은 쓰지 않고 바쁜 시간 [{ day, start, end }]만 돌려준다.
async function parseBusy(file) {
  const result = await parseSchedule(file);
  if (!result.ok || !Array.isArray(result.data?.classes)) return result;
  return {
    ok: true,
    data: {
      busy: result.data.classes.map(({ day, start, end }) => ({ day, start, end })),
      dropped: result.data.dropped,
      periodCount: result.data.periodCount,
    },
  };
}

// ===== 수정 토큰 =====
// 시간표를 등록한 브라우저에만 토큰이 남는다. localStorage를 쓸 수 없는 환경에서도 앱이 멈추지 않게 한다.
function loadEditToken(roomId) {
  try {
    return JSON.parse(localStorage.getItem(`editToken:${roomId}`));
  } catch (e) {
    return null;
  }
}

function storeEditToken(roomId, scheduleId, editToken) {
  try {
    localStorage.setItem(`editToken:${roomId}`, JSON.stringify({ scheduleId, editToken }));
  } catch (e) { /* 저장하지 못해도 등록 자체는 계속 진행한다 */ }
}

function clearEditToken(roomId) {
  try {
    localStorage.removeItem(`editToken:${roomId}`);
  } catch (e) { /* 무시 */ }
}

// ============================================================
// 일반 모드 (친구 약속): 출발역으로 모두 오기 좋은 역을, 일정으로 함께 비는 시간을 찾는다
// ============================================================

// 일반 모드는 주말도 쓴다
const WEEK_DAYS = ["월", "화", "수", "목", "금", "토", "일"];
const WEEK_DAY_CODES = { ...DAY_CODES };
const WEEK_DAY_LABELS = invert(WEEK_DAY_CODES);

// 화면 형식 { nickname, stationId, busy: [{ day: "토", start, end }] | null, preferredTimes }
// → 서버 형식. busy가 null이면 일정을 넣지 않은 것이라 서버에 보내지 않는다
function toServerMember({ nickname, stationId, busy, preferredTimes }) {
  const body = {
    nickname,
    stationId,
    preferred: preferredTimes.map((t) => PREFERRED_CODES[t] ?? t),
  };
  if (busy) {
    body.busy = busy.map((b) => ({ day: WEEK_DAY_CODES[b.day] ?? b.day, start: b.start, end: b.end }));
  }
  return body;
}

function fromServerMember(member) {
  return {
    nickname: member.nickname,
    stationId: member.stationId,
    busy: member.hasSchedule
      ? member.busy.map((b) => ({ day: WEEK_DAY_LABELS[b.day] ?? b.day, start: b.start, end: b.end }))
      : null,
    preferredTimes: (member.preferred || []).map((p) => PREFERRED_LABELS[p] ?? p),
  };
}

function getStations() {
  return request("/stations");
}

function createMeetup(name, minMinutes) {
  return request("/meetups", jsonOptions("POST", { name, minMinutes }));
}

function getMeetup(meetupId) {
  return request(`/meetups/${meetupId}`);
}

function joinMeetup(meetupId, payload) {
  return request(`/meetups/${meetupId}/members`, jsonOptions("POST", toServerMember(payload)));
}

function updateMeetupMember(meetupId, memberId, editToken, payload) {
  return request(
    `/meetups/${meetupId}/members/${memberId}`,
    jsonOptions("PATCH", toServerMember(payload), { "X-Edit-Token": editToken })
  );
}

function deleteMeetupMember(meetupId, memberId, editToken) {
  return request(`/meetups/${meetupId}/members/${memberId}`, {
    method: "DELETE",
    headers: { "X-Edit-Token": editToken },
  });
}

function getMeetupPlaces(meetupId, tag) {
  return request(`/meetups/${meetupId}/places` + (tag ? "?tag=" + encodeURIComponent(tag) : ""));
}

// 장소 투표: 한 사람 한 표. 다른 장소에 다시 투표하면 바뀐다
function voteMeetupPlace(meetupId, memberId, editToken, stationId) {
  return request(`/meetups/${meetupId}/votes/${memberId}`, jsonOptions("PUT", { stationId }, { "X-Edit-Token": editToken }));
}

function cancelMeetupVote(meetupId, memberId, editToken) {
  return request(`/meetups/${meetupId}/votes/${memberId}`, {
    method: "DELETE",
    headers: { "X-Edit-Token": editToken },
  });
}

function getMeetupTimes(meetupId) {
  return request(`/meetups/${meetupId}/times`);
}

// 일반 모드 수정 토큰. 학생 모드와 키를 나눠 서로 덮어쓰지 않게 한다
function loadMeetupToken(meetupId) {
  try {
    return JSON.parse(localStorage.getItem(`meetupToken:${meetupId}`));
  } catch (e) {
    return null;
  }
}

function storeMeetupToken(meetupId, memberId, editToken) {
  try {
    localStorage.setItem(`meetupToken:${meetupId}`, JSON.stringify({ memberId, editToken }));
  } catch (e) { /* 저장하지 못해도 참여 자체는 계속 진행한다 */ }
}

function clearMeetupToken(meetupId) {
  try {
    localStorage.removeItem(`meetupToken:${meetupId}`);
  } catch (e) { /* 무시 */ }
}
