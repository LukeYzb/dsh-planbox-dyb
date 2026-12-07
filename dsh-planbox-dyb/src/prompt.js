/**
 * 会话消息发送：统一带 AbortSignal，失败统一记录。
 */

export function withTimeout(signal, milliseconds) {
  const timeout = AbortSignal.timeout(milliseconds);
  if (!signal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  return signal;
}

export async function sendPrompt(controller, request, options = {}) {
  if (typeof controller?.prompt !== 'function') {
    throw new Error('sessionController.prompt 不可用');
  }
  const timeoutMs = Number(options.timeoutMs ?? 15_000);
  try {
    return await controller.prompt(request, withTimeout(options.signal, timeoutMs));
  } catch (error) {
    console.warn(
      `[planbox-dyb] prompt 发送失败（${options.label ?? 'unknown'} / ${request?.sessionId ?? ''}）：`,
      String(error?.message ?? error),
    );
    throw error;
  }
}
