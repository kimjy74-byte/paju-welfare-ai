/**
 * 파주 복지비서 (파주시청 직원복지 AI 웹앱) - Cloudflare Workers 보안 프록시 서버
 *
 * 역할:
 * 1. 브라우저에 Gemini API 키(GEMINI_API_KEY)가 노출되지 않도록 서버 측에서 안전하게 보관·호출합니다.
 * 2. Google Gemini Interactions API (/v1/interactions, Api-Revision: 2026-05-20) 규격으로 요청을 중계합니다.
 * 3. 허용된 도메인(ALLOWED_ORIGIN)에 대한 CORS 헤더를 처리합니다.
 *
 * 배포 방법 (README.md 참고):
 *   npx wrangler deploy
 *   npx wrangler secret put GEMINI_API_KEY
 */

const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1/interactions';
const DEFAULT_MODEL = 'gemini-helium';

// 레거시 모델명이 전달될 경우 최신 권장 모델(gemini-helium)로 자동 매핑
function normalizeModelName(requestedModel, envDefault) {
  const model = (requestedModel || envDefault || DEFAULT_MODEL).trim();
  if (
    model.startsWith('gemini-2.5') ||
    model.startsWith('gemini-2.0') ||
    model.startsWith('gemini-1.5') ||
    model === 'gemini-3.5-flash' ||
    model === 'gemini-3.7-flash'
  ) {
    return DEFAULT_MODEL;
  }
  return model;
}

function getCorsHeaders(request, env) {
  const allowedOrigin = env.ALLOWED_ORIGIN || '*';
  const requestOrigin = request.headers.get('Origin') || '*';
  const originHeader =
    allowedOrigin === '*'
      ? '*'
      : allowedOrigin
          .split(',')
          .map((o) => o.trim())
          .includes(requestOrigin)
      ? requestOrigin
      : allowedOrigin.split(',')[0].trim();

  return {
    'Access-Control-Allow-Origin': originHeader,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-App',
    'Access-Control-Max-Age': '86400',
  };
}

function extractOutputText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim().length > 0) {
    return data.output_text;
  }
  if (Array.isArray(data?.steps)) {
    const modelSteps = data.steps.filter((s) => s.type === 'model_output' && Array.isArray(s.content));
    if (modelSteps.length > 0) {
      const lastStep = modelSteps[modelSteps.length - 1];
      const combined = lastStep.content
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('');
      if (combined) return combined;
    }
  }
  return '';
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request, env);
    const url = new URL(request.url);

    // 1. CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 2. 상태 확인용 헬스체크 (GET / 또는 GET /health)
    if (request.method === 'GET') {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'paju-welfare-ai-proxy',
          configured: Boolean(env.GEMINI_API_KEY),
          defaultModel: normalizeModelName(env.GEMINI_MODEL, DEFAULT_MODEL),
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }

    // 3. AI 요청 중계 (POST)
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (!env.GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Cloudflare Workers에 GEMINI_API_KEY 시크릿이 등록되지 않았습니다. (wrangler secret put GEMINI_API_KEY)',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }

    try {
      const body = await request.json();
      const model = normalizeModelName(body.model, env.GEMINI_MODEL);

      if (!body.input) {
        return new Response(
          JSON.stringify({ ok: false, error: '요청 본문에 input 필드가 필요합니다.' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
          }
        );
      }

      // Interactions API 페이로드 구성 (temperature, top_p, top_k 제외 — 최신 규격 준수)
      const interactionPayload = {
        model,
        input: body.input,
        store: false,
      };

      if (body.system_instruction) {
        interactionPayload.system_instruction = body.system_instruction;
      }
      if (body.response_format) {
        interactionPayload.response_format = body.response_format;
      }
      if (body.generation_config) {
        interactionPayload.generation_config = body.generation_config;
      } else if (model === 'gemini-helium') {
        interactionPayload.generation_config = { thinking_level: 'low' };
      }

      const upstreamResponse = await fetch(GEMINI_INTERACTIONS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
          'Api-Revision': '2026-05-20',
        },
        body: JSON.stringify(interactionPayload),
      });

      const data = await upstreamResponse.json();

      if (!upstreamResponse.ok) {
        return new Response(
          JSON.stringify({
            ok: false,
            status: upstreamResponse.status,
            error: data?.error?.message || 'Gemini API 호출 중 오류가 발생했습니다.',
            details: data,
          }),
          {
            status: upstreamResponse.status,
            headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
          }
        );
      }

      const outputText = extractOutputText(data);

      return new Response(
        JSON.stringify({
          ok: true,
          id: data.id || null,
          model,
          output_text: outputText,
          usage: data.usage || null,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : '프록시 서버 내부 오류',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }
  },
};
