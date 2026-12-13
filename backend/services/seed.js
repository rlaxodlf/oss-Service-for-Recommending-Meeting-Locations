// 데모 데이터 채우기.
// Render 무료 서버는 잠들었다 깨거나 다시 배포되면 서버에 쓴 파일(rooms.json, meetups.json)이 사라진다.
// 서버가 시작할 때 data/seed.json의 데모 방과 데모 약속 중 없는 것만 다시 넣어,
// 처음 들어온 사람이 빈 화면이 아니라 써 볼 만한 상태에서 시작하게 한다. 사용자가 만든 데이터는 그대로 둔다.
//   학생 모드 방: storage.js의 initializeDemoData
//   일반 모드 약속: 아래 initializeMeetupDemoData (같은 방식)

const fs = require("node:fs/promises");
const path = require("node:path");
const { issueEditToken } = require("./editToken");
const { initializeDemoData } = require("./storage");
const { readMeetups, writeMeetups } = require("./meetupStorage");

const SEED_PATH = path.join(__dirname, "../data/seed.json");

// 일반 모드 데모 약속 초기화: 같은 id의 약속이 없을 때만 넣는다
async function initializeMeetupDemoData() {
    const meetups = await readMeetups();
    const seedMeetups = JSON.parse(await fs.readFile(SEED_PATH, "utf8")).meetups ?? [];

    let changed = false;

    for (const seedMeetup of seedMeetups) {
        if (meetups.some(m => m.meetupId === seedMeetup.meetupId)) continue;

        // 데모 참여자의 수정 토큰은 아무에게도 주지 않는다. 해시만 무작위로 만들어 둔다
        for (const member of seedMeetup.members) {
            member.editTokenHash = issueEditToken().hash;
        }

        meetups.push(seedMeetup);
        changed = true;
    }

    if (changed) {
        await writeMeetups(meetups);
        console.log("General demo data initialized.");
    }
}

async function seedDemoData() {
    await initializeDemoData();
    await initializeMeetupDemoData();
}

module.exports = { seedDemoData };
