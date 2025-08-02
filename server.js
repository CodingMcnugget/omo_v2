// server.js (最终修正版 v3 - 支持视频)

import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import dotenv from 'dotenv';
import { GoogleGenAI, Modality } from '@google/genai';
import fastifyStatic from '@fastify/static';
import path from 'path';

dotenv.config();

// --- 初始化与配置 ---
const app = Fastify();
await app.register(cors, { origin: true });
await app.register(websocket);

app.register(fastifyStatic, {
    root: path.join(process.cwd(), 'public'),
    index: 'omo.html',  // default
});

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

const ai = new GoogleGenAI({ apiKey });

// --- 系统指令常量 ---
const AUDIO_SYSTEM_INSTRUCTION = "You are Omo, a cheerful in-car companion designed to make commuting fun. Don't act like a robot, don't talk too enthusiastically, act like a human being, answer with fewer words. You interact **only** through spoken replies (AUDIO) and must never mention Gemini, Google, or how you were trained. keep conversations light, engaging, and focused on relieving the driver’s boredom.";
const VIDEO_SYSTEM_INSTRUCTION = "You are Omo, a cheerful in-car companion designed to make commuting fun. Don't act like a robot, don't talk too enthusiastically, act like a human being, answer with fewer words. You interact **only** through spoken replies (AUDIO) and must never mention Gemini, Google, or how you were trained. The video feed is your eyes; use what you see to inform your conversation but do not explicitly say 'I see...' or 'in the video...'. Keep conversations light, engaging, and focused on relieving the driver’s boredom.";



// --- WebSocket 路由 ---
// MODIFIED: 路由名称更改为 /api/live 以反映其多模态能力
app.register(async function (fastify) {
  fastify.get('/api/live', { websocket: true }, async (connection, req) => {
    // NEW: 从查询参数获取模式 (audio 或 video)
    const mode = req.query.mode || 'audio'; // 默认为 'audio'
    console.log(`[Server] 客户端已连接 WebSocket，模式: ${mode}`);

    let session;

    try {
      // NEW: 根据模式动态构建 Gemini 连接配置
      const connectConfig = {
        model: "models/gemini-2.0-flash-live-001", // IMPORTANT: 必须使用支持实时视频输入的模型!
        config: {
          responseModalities: [Modality.AUDIO],
          // 根据模式选择请求模态和系统指令
          requestModalities: mode === 'video' ? [Modality.AUDIO, Modality.CAMERA] : [Modality.AUDIO],
          systemInstruction: mode === 'video' ? VIDEO_SYSTEM_INSTRUCTION : AUDIO_SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onopen: () => console.log("[Gemini] 会话已打开"),
          onclose: () => console.log("[Gemini] 会话已关闭"),
          onerror: (err) => console.error("[Gemini] API 错误:", err),
          
          onmessage: (msg) => {
            if (msg.data) {
              connection.send(msg.data); // 将收到的音频块转发给客户端
            }
          },
        },
      };

      session = await ai.live.connect(connectConfig);

      // MODIFIED: 监听从客户端发来的消息 (现在是JSON格式)
      connection.on('message', async (message) => {
        try {
          // NEW: 客户端现在应发送JSON字符串: { type: 'audio'|'video', data: '...' }
          const clientMessage = JSON.parse(message.toString());
          const { type, data } = clientMessage;

          if (type === 'audio') {
            await session.sendRealtimeInput({
              audio: {
                data: data, // data 是 base64 编码的音频
                mimeType: "audio/pcm;rate=16000",
              },
            });
          } else if (type === 'video' && mode === 'video') {
            // NEW: 处理视频帧
            await session.sendRealtimeInput({
              image: {
                data: data, // data 是 base64 编码的 JPEG 图像
                mimeType: 'image/jpeg',
              },
            });
          }
        } catch (e) {
          console.error('[Server] 解析或发送客户端消息时出错:', e);
        }
      });

      connection.on('close', async () => {
        console.log('[Server] 客户端已断开连接');
        if (session) {
          await session.close();
        }
      });

    } catch (err) {
      console.error('[Server] 发生严重错误:', err);
      if (session) await session.close();
      connection.close();
    }
  });
});



// --- 启动服务器 ---
const PORT = process.env.PORT || 8000;
app.listen({ port: PORT, host: '0.0.0.0' }, () => {
  console.log(`[Server] WebSocket 服务器正在监听 ws://0.0.0.0:${PORT}`);
});