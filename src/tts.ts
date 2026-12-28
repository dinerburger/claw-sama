/**
 * TTS providers for Claw Sama (Edge TTS + Qwen DashScope + local Fish Audio via audio.cpp).
 */
import path from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { EdgeTTS } from "node-edge-tts";

export const FISH_TTS_DEFAULT_URL = "http://127.0.0.1:18080";

export async function edgeTts(opts: { text: string; voice?: string }): Promise<{ success: boolean; audioPath?: string; error?: string }> {
  try {
    const tempDir = mkdtempSync(path.join(tmpdir(), "claw-tts-"));
    const audioPath = path.join(tempDir, `voice-${Date.now()}.mp3`);
    const tts = new EdgeTTS({ voice: opts.voice || "zh-CN-XiaoxiaoNeural" });
    await tts.ttsPromise(opts.text, audioPath);
    return { success: true, audioPath };
  } catch (err) {
    return { success: false, error: String(err) };
  }
}

const QWEN_TTS_URL_CN = "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
const QWEN_TTS_URL_INTL = "https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";

export async function qwenTts(params: {
  text: string;
  apiKey: string;
  voice?: string;
  model?: string;
  extDir: string;
  language?: "zh" | "en";
}): Promise<{ success: boolean; audioPath?: string; error?: string }> {
  const voice = params.voice || "Cherry";
  const model = params.model || "qwen3-tts-flash";
  const lang = params.language || "zh";

  // Choose endpoint and language_type based on language setting
  const endpoint = lang === "zh" ? QWEN_TTS_URL_CN : QWEN_TTS_URL_INTL;
  const languageType = lang === "zh" ? "Chinese" : "English";

  try {
    const abortCtrl = new AbortController();
    const timeout = setTimeout(() => abortCtrl.abort(), 30_000);

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: {
          text: params.text,
          voice,
          language_type: languageType,
        },
      }),
      signal: abortCtrl.signal,
    });

    clearTimeout(timeout);

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { success: false, error: `[tts:${model}/${voice}] http ${resp.status}: ${errText}` };
    }

    const result = await resp.json();
    const audioUrl: string | undefined = result?.output?.audio?.url;
    if (!audioUrl) {
      return { success: false, error: `[tts:${model}/${voice}] no audio url in response` };
    }

    const audioResp = await fetch(audioUrl);
    if (!audioResp.ok) {
      return { success: false, error: `[tts:${model}/${voice}] download failed: ${audioResp.status}` };
    }
    const audioData = Buffer.from(await audioResp.arrayBuffer());

    const tmpDir = mkdtempSync(path.join(params.extDir, ".tmp-tts-"));
    const audioPath = path.join(tmpDir, `qwen-tts-${Date.now()}.wav`);
    writeFileSync(audioPath, audioData);
    return { success: true, audioPath };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return { success: false, error: `[tts:${model}/${voice}] timeout (30s)` };
    }
    return { success: false, error: `[tts:${model}/${voice}] ${err}` };
  }
}

/**
 * Local Fish Audio S2-Pro (or Drama 3) via an audio.cpp server.
 *
 * Emotion is controlled with inline bracket cues in the text itself,
 * e.g. "[happy] Hi! [whispering] keep it down" — see FISH-AUDIO-EMOTION.md.
 * Voice selection is by server-side preset name (server.json `voice_presets`);
 * omitting `voice` lets the server apply its `default_voice_preset`.
 */
export async function fishTts(opts: {
  text: string;
  url?: string;
  model?: string;
  voice?: string;
  temperature?: number;
}): Promise<{ success: boolean; audioPath?: string; error?: string }> {
  const model = opts.model || "Fish-S2";
  const base = (opts.url || FISH_TTS_DEFAULT_URL).replace(/\/+$/, "");
  try {
    const abortCtrl = new AbortController();
    const timeout = setTimeout(() => abortCtrl.abort(), 60_000);

    const body: Record<string, unknown> = { model, input: opts.text };
    if (opts.voice) body.voice = opts.voice;
    if (opts.temperature !== undefined) body.options = { temperature: opts.temperature };

    const resp = await fetch(`${base}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: abortCtrl.signal,
    });

    clearTimeout(timeout);

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { success: false, error: `[tts:fish/${model}] http ${resp.status}: ${errText.slice(0, 200)}` };
    }

    const audioData = Buffer.from(await resp.arrayBuffer());
    if (audioData.length === 0) {
      return { success: false, error: `[tts:fish/${model}] empty audio response` };
    }

    const tempDir = mkdtempSync(path.join(tmpdir(), "claw-tts-"));
    const audioPath = path.join(tempDir, `voice-${Date.now()}.wav`);
    writeFileSync(audioPath, audioData);
    return { success: true, audioPath };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return { success: false, error: `[tts:fish/${model}] timeout (60s)` };
    }
    return { success: false, error: `[tts:fish/${model}] ${err}` };
  }
}

// Audio file registry
const audioFiles = new Map<string, string>();
let audioIdCounter = 0;

export function registerAudioFile(filePath: string): string {
  const id = `${Date.now()}-${++audioIdCounter}`;
  audioFiles.set(id, filePath);
  setTimeout(() => audioFiles.delete(id), 5 * 60 * 1000);
  return id;
}

export function getAudioFile(id: string): string | undefined {
  return audioFiles.get(id);
}
