const path = require("node:path");
const express = require("express");
const cors = require("cors");
// 어느 폴더에서 실행해도(backend/에서 npm start, 저장소 루트에서 node backend/server.js) backend/.env를 읽는다.
// 배포 환경에는 .env가 없고 Render의 Environment Variables가 그 역할을 한다.
require("dotenv").config({ path: path.join(__dirname, ".env") });

const roomsRouter = require("./routes/rooms");
const schedulesRouter = require("./routes/schedules");
const slotsRouter = require("./routes/slots");
const constraintsRouter = require("./routes/constraints");
const slotVotesRouter = require("./routes/slotVotes");
const declinesRouter = require("./routes/declines");
const placesRouter = require("./routes/places");
const scheduleImageRouter = require("./routes/scheduleImage");
const meetupsRouter = require("./routes/meetups");
const stationsRouter = require("./routes/stations");
const { seedDemoData } = require("./services/seed");
const { errorHandler } = require("./middleware/errorHandler");
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

// 시간표 캡처 분석은 이미지가 담겨 본문이 크므로, 기본 JSON 파서(100KB 제한)보다 먼저 이 경로만 따로 처리한다
app.use("/schedules", scheduleImageRouter);

app.use(express.json());

// 화면 파일(frontend/)도 이 서버가 내준다. 배포하면 화면과 API가 같은 주소를 쓴다.
// "/" 라우트보다 위에 두어야 첫 화면에 index.html이 나온다.
app.use(express.static(path.join(__dirname, "../frontend")));

// 방 관리 API 연결
app.use("/rooms", roomsRouter);
app.use("/rooms", schedulesRouter);
app.use("/rooms", slotsRouter);
app.use("/rooms", constraintsRouter);
app.use("/rooms", slotVotesRouter);
app.use("/rooms", declinesRouter);

// 캠퍼스 장소 추천 (학생 모드): /places, /rooms/:id/slots/:slotId/places
app.use("/", placesRouter);

// 일반 모드(친구 약속) API
app.use("/meetups", meetupsRouter);
app.use("/stations", stationsRouter);

app.get("/", (req, res) => {
    res.json({
        message: "언제볼까 API",
        status: "running"
    });
});

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

// 오류 처리 (깨진 JSON 등 요청 잘못은 4xx, 나머지는 500)
app.use(errorHandler);

// 데모 데이터(학생 모드 방, 일반 모드 약속) 초기화 후 서버 실행
async function startServer() {
    try {
        await seedDemoData();

        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error("Server initialization failed:", error);
        process.exit(1);
    }
}

startServer();
