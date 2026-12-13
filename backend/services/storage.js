
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes, createHash } = require("node:crypto");

const FILE_PATH = path.join(__dirname, "../data/rooms.json");
const SEED_PATH = path.join(__dirname, "../data/seed.json");

// 저장된 방 목록 읽기
async function readRooms() {
    try {
        const text = await fs.readFile(FILE_PATH, "utf8");
        return JSON.parse(text);
    } catch (error) {
        if (error.code === "ENOENT") {
            return [];
        }
        throw error;
    }
}

// 방 목록 저장
async function writeRooms(rooms) {
    await fs.mkdir(path.dirname(FILE_PATH), { recursive: true });

    await fs.writeFile(
        FILE_PATH,
        JSON.stringify(rooms, null, 2),
        "utf8"
    );
}

// 학생 모드 데모 데이터 초기화
async function initializeDemoData() {
    const rooms = await readRooms();

    // seed.json은 { rooms: [학생 모드 방], meetups: [일반 모드 약속] } 형식이다 (일반 모드는 services/seed.js)
    const text = await fs.readFile(SEED_PATH, "utf8");
    const seedRooms = JSON.parse(text).rooms ?? [];

    let changed = false;

    for (const seedRoom of seedRooms) {
        const exists = rooms.some(
            room => room.roomId === seedRoom.roomId
        );

        // 기존 데모 방이 없을 때만 생성
        if (!exists) {
            for (const member of seedRoom.members) {
                const editToken = randomBytes(32).toString("hex");

                member.editTokenHash = createHash("sha256")
                    .update(editToken)
                    .digest("hex");
            }

            rooms.push(seedRoom);
            changed = true;
        }
    }

    if (changed) {
        await writeRooms(rooms);
        console.log("Student demo data initialized.");
    }
}

module.exports = {
    readRooms,
    writeRooms,
    initializeDemoData
};
