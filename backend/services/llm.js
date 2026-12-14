// LLM을 부르는 곳은 이 파일 하나다.
// 제공자, 모델, 키는 환경 변수에서 읽는다 (로컬은 backend/.env, 배포는 Render의 Environment Variables).
//   LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
//   LLM_MODEL=gemini-3.1-flash-lite
//   LLM_API_KEY=...
// OpenAI 호환 /chat/completions를 쓰므로 다른 제공자로 바꿀 때도 이 세 값만 바꾸면 된다.
// 시간표 캡처 분석은 이미지를 읽을 수 있는 모델이어야 한다.

// 무료 서비스가 붐비면 20초를 넘기기도 한다. 그보다 오래 걸리면 화면은 직접 입력으로 넘어간다
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 40000; // LLM_TIMEOUT_MS는 테스트에서만 쓴다
const MAX_TRIES = 3;

// 화면이 실패 이유에 맞게 안내할 수 있도록 종류를 붙인 오류
//   not_configured: 키가 없다  busy: 429가 계속된다  timeout: 너무 오래 걸린다  failed: 그 밖의 실패
class LlmError extends Error {
    constructor(kind, message) {
        super(message);
        this.name = "LlmError";
        this.kind = kind;
    }
}

function isConfigured() {
    return Boolean(process.env.LLM_BASE_URL && process.env.LLM_MODEL && process.env.LLM_API_KEY);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// system 규칙과 사용자 문장을 보내고, 모델이 돌려준 JSON 객체를 반환한다.
// options.image에 data URL("data:image/png;base64,...")을 주면 문장과 함께 이미지도 보낸다. (시간표 캡처 분석)
// options.temperature를 주면 답의 무작위성을 정한다. 0이면 같은 입력에 거의 같은 답이 나온다.
async function askJson(system, userText, options = {}) {
    const userContent = options.image
        ? [
              { type: "text", text: userText },
              { type: "image_url", image_url: { url: options.image } }
          ]
        : userText;

    if (!isConfigured()) {
        throw new LlmError("not_configured", "LLM 키가 설정되지 않았습니다.");
    }

    // 재시도까지 합쳐 전체가 TIMEOUT_MS를 넘지 않게 한다
    const deadline = Date.now() + TIMEOUT_MS;

    for (let attempt = 1; ; attempt++) {
        let res;
        try {
            res = await fetch(`${process.env.LLM_BASE_URL}/chat/completions`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${process.env.LLM_API_KEY}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    model: process.env.LLM_MODEL,
                    messages: [
                        { role: "system", content: system },
                        { role: "user", content: userContent }
                    ],
                    response_format: { type: "json_object" },
                    reasoning_effort: "low",
                    ...(options.temperature !== undefined && { temperature: options.temperature })
                }),
                signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now()))
            });
        } catch (error) {
            if (error.name === "TimeoutError") {
                throw new LlmError("timeout", "LLM 응답이 너무 오래 걸립니다.");
            }
            throw new LlmError("failed", `LLM에 연결하지 못했습니다: ${error.message}`);
        }

        // 무료 서비스는 자주 붐벼 429를 돌려준다. 잠깐 기다렸다가 몇 번 더 시도한다
        if (res.status === 429 && attempt < MAX_TRIES && deadline - Date.now() > 1500 * attempt + 1000) {
            await wait(1500 * attempt);
            continue;
        }
        if (res.status === 429) {
            throw new LlmError("busy", "LLM 서비스가 붐빕니다.");
        }
        if (!res.ok) {
            // 서버 로그에서 원인을 알 수 있도록 오류 본문 앞부분을 붙인다. (키는 요청 헤더에만 있어 본문에 나오지 않는다)
            const detail = (await res.text().catch(() => "")).slice(0, 200);
            throw new LlmError("failed", `LLM: HTTP ${res.status} ${detail}`.trim());
        }

        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== "string") {
            throw new LlmError("failed", "LLM 응답에 답이 없습니다.");
        }

        try {
            // 모델이 가끔 ```json 코드 블록으로 감싸므로 벗겨 낸다
            return JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
        } catch (error) {
            throw new LlmError("failed", "LLM 답이 JSON이 아닙니다.");
        }
    }
}

module.exports = { LlmError, isConfigured, askJson };
