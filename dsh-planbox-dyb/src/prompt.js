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

/** 宿主会话写入句柄被上一轮占用：同一会话的短暂竞争，可以退避重试。 */
export function isActiveWriteLock(error) {
  return /already owned by an active write handle/i.test(String(error?.message ?? error));
}

/**
 * 续跑提示专用发送：DSH 重启后旧写入句柄可能还没释放，直接报
 * “already owned by an active write handle”。这不是任务失败，短暂退避后重试。
 */
export async function sendPromptWithActiveRetry(controller, request, options = {}) {
  const delays = Array.isArray(options.retryDelaysMs)
    ? options.retryDelaysMs
    : [0, 1_500, 4_000];
  let lastError;
  for (const delay of delays) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      return await sendPrompt(controller, request, options);
    } catch (error) {
      lastError = error;
      if (!isActiveWriteLock(error)) throw error;
    }
  }
  throw lastError;
}
