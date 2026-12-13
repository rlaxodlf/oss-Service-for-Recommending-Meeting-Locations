// 데모 데이터 채우기.
// Render 무료 서버는 잠들었다 깨거나 다시 배포되면 서버에 쓴 파일(rooms.json, meetups.json)이 사라진다.
// 서버가 시작할 때 파일이 없거나 비어 있으면 data/seed.json의 데모 방과 약속을 다시 넣어,
// 처음 들어온 사람이 빈 화면이 아니라 써 볼 만한 상태에서 시작하게 한다.

const { readRooms, writeRooms } = require("./storage");
const { readMeetups, writeMeetups } = require("./meetupStorage");
const seed = require("../data/seed.json");

async function seedIfEmpty() {
    const filled = [];

    if ((await readRooms()).length === 0 && seed.rooms.length > 0) {
        await writeRooms(seed.rooms);
        filled.push(`학생 모드 방 ${seed.rooms.length}개`);
    }
    if ((await readMeetups()).length === 0 && seed.meetups.length > 0) {
        await writeMeetups(seed.meetups);
        filled.push(`일반 모드 약속 ${seed.meetups.length}개`);
    }

    if (filled.length > 0) {
        console.log(`데모 데이터를 채웠습니다: ${filled.join(", ")}`);
    }
}

module.exports = { seedIfEmpty };
