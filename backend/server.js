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
const meetupsRouter = require("./routes/meetups");
const stationsRouter = require("./routes/stations");
const { seedIfEmpty } = require("./services/seed");
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// 화면 파일(frontend/)도 이 서버가 내준다. 배포하면 화면과 API가 같은 주소를 쓴다.
// "/" 라우트보다 위에 두어야 첫 화면에 index.html이 나온다.
app.use(express.static(path.join(__dirname, "../frontend")));

// 방 관리 API 연결
app.use("/rooms", roomsRouter);
app.use("/rooms", schedulesRouter);
app.use("/rooms", slotsRouter);
app.use("/rooms", constraintsRouter);

// 일반 모드(친구 약속) API
app.use("/meetups", meetupsRouter);
app.use("/stations", stationsRouter);

app.get("/", (req, res) => {
    res.json({
        message: "Meeting Recommendation API",
        status: "running"
    });
});

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

// 서버 오류 처리
app.use((error, req, res, next) => {
    console.error(error);

    res.status(500).json({
        error: "서버 내부 오류가 발생했습니다."
    });
});

// 데모 데이터를 채운 뒤에 요청을 받는다
seedIfEmpty()
    .catch((error) => console.error("데모 데이터를 채우지 못했습니다:", error))
    .finally(() => {
        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });
    });
