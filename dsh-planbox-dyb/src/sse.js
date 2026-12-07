/**
 * SSE 推送：把宿主侧的倒计时/桥状态实时推给页面。
 * 页面用 EventSource 订阅，避免隐藏窗口时轮询定时器被 Chromium 节流。
 */

/**
 * 创建一个 SSE 中心。
 * @returns {{
 *   broadcast: (event: string, data: unknown) => void,
 *   response: (snapshot: () => object) => Response,
 *   closeAll: () => void,
 *   size: () => number,
 * }}
 */
export function createSseHub() {
  const clients = new Set();
  const encoder = new TextEncoder();

  const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

  const safeEnqueue = (controller, chunk) => {
    try {
      controller.enqueue(encoder.encode(chunk));
      return true;
    } catch {
      clients.delete(controller);
      return false;
    }
  };

  return {
    broadcast(event, data) {
      if (clients.size === 0) return;
      const payload = frame(event, data);
      for (const controller of [...clients]) safeEnqueue(controller, payload);
    },

    /**
     * 建立一条 SSE 连接。
     * @param {() => object} snapshot - 连接建立时立即发送的初始状态。
     * @returns {Response} text/event-stream 响应。
     */
    response(snapshot) {
      let heartbeat = null;
      let active = null;
      const stream = new ReadableStream({
        start(controller) {
          active = controller;
          clients.add(controller);
          safeEnqueue(controller, frame('state', snapshot()));
          // 25 秒心跳，避免代理/宿主把空闲连接断掉。
          heartbeat = setInterval(() => {
            if (!safeEnqueue(controller, ': ping\n\n') && heartbeat !== null) {
              clearInterval(heartbeat);
              heartbeat = null;
            }
          }, 25_000);
          heartbeat.unref?.();
        },
        cancel() {
          if (active !== null) clients.delete(active);
          if (heartbeat !== null) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
        },
      });
      return new Response(stream, {
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        },
      });
    },

    closeAll() {
      for (const controller of clients) {
        try {
          controller.close();
        } catch {
          /* 关闭失败忽略 */
        }
      }
      clients.clear();
    },

    size() {
      return clients.size;
    },
  };
}
