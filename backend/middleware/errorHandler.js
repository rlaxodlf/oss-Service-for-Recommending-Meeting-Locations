// 처리하지 못한 오류를 JSON 응답으로 바꾼다.
// 본문을 읽다 난 오류(깨진 JSON, 너무 큰 본문)는 서버 잘못이 아니라 요청 잘못이므로 500이 아니라 4xx로 알려 준다.

const CLIENT_ERRORS = {
    "entity.parse.failed": [400, "요청 본문이 올바른 JSON 형식이 아닙니다."],
    "entity.too.large": [413, "요청 본문이 너무 큽니다."],
    "encoding.unsupported": [415, "지원하지 않는 인코딩입니다."]
};

function errorHandler(error, req, res, next) {
    const known = CLIENT_ERRORS[error?.type];
    if (known) {
        return res.status(known[0]).json({ error: known[1] });
    }

    console.error(error);
    if (res.headersSent) {
        return next(error);
    }
    res.status(500).json({ error: "서버 내부 오류가 발생했습니다." });
}

module.exports = { errorHandler, CLIENT_ERRORS };
