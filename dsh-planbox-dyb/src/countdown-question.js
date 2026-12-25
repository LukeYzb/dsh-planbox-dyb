/**
 * 倒计时宿主提问桥。
 *
 * 背景：静默模式（chatNotice=false）的倒计时确认卡是本机 Web 客户端合成的
 * 待交互（uiSession.registerPendingInteraction / conversation.composer），
 * 只在打开的 DSH Web 页面里渲染，console-hm 等宿主侧通道看不到它。
 *
 * 本模块在宿主侧调用 DSH 的 userQuestions.ask，发出一个普通的
 * user-questions/request：console-hm 监听宿主事件，会把它推送/展示到手机端，
 * 手机答案经 waterfall 返回后，再映射为「立即重启 / 取消」动作。
 *
 * 调用**必须带 live agent**：
 * - 不带 agent 的根作用域提问在本机实测 console-hm 收不到（其监听器没被触发）；
 *   带 agent 才能通过作用域分发送达 console-hm（与工具提问一致）。
 * - 带 agent 时 DSH Web 客户端也会收到 user-questions/request 并创建原生提问卡
 *   （uiSession pending precedence 1，plan-review 为 2）；PlanBox 的客户端待交互
 *   优先级已提高到 3，桌面仍显示 composer 仿审批卡，原生提问卡被最高优先级选择隐藏。
 * - 额外携带 `sessionId`（console-hm 的 sessionIdOf 会优先读它），让手机端
 *   能把问题关联到会话标题；DSH 服务本身不校验这个字段。
 *
 * 倒计时本身仍由宿主计时，到点自动执行，不等待这个提问的答案；提问只提供
 * 远程通道的「确认机会」。倒计时取消、到点、执行、插件卸载都会 abort 它。
 */

export const COUNTDOWN_QUESTION_ID = 'planbox-countdown-restart';
export const COUNTDOWN_APPROVE_LABEL = '是';
export const COUNTDOWN_REJECT_LABEL = '否';

const APPROVE_WORDS = new Set([
  '是', '是的', '立即重启', '立刻重启', '重启', '现在重启', '同意', '允许一次', '允许', '可以', '好的', '好',
  'yes', 'y', 'restart', 'restart now', 'now', 'approve', 'allow', 'allowed-once', 'ok',
]);
const REJECT_WORDS = new Set([
  '否', '不', '不要', '取消', '取消这一次', '拒绝', '先不', '暂不', '不用', '别重启', '不要重启',
  'no', 'n', 'cancel', 'reject', 'rejected', 'deny', 'denied', 'stop',
]);

// 自定义回答安全优先：先识别全句中的否定（中英文），再只接受由明确肯定词组成的回答；
// 其余一律按取消处理，绝不因为自定义文本里含“now/restart/好”等片段就立即重启。
const CUSTOM_NEGATIVE_CN = /(?:不|别|勿|取消|拒绝|算了|不用|不必|没必要|没空|暂不|先不)/;
const CUSTOM_NEGATIVE_EN =
  /\b(?:no|nope|not|don't|dont|do not|doesn't|does not|never|stop|cancel|reject|rejected|deny|denied|decline|abort|cannot|can't|cant|won't)\b/i;
const CUSTOM_APPROVE =
  /^(?:(?:是的?|好的?|行|可以|同意|允许(?:一次)?|立即|立刻|马上|现在|重启|确定|确认|ok|okay|yes|y|restart|now|approve|allow|allowed-once|goahead|confirm))+$/i;

function customDecision(text) {
  const raw = String(text ?? '').trim().toLowerCase();
  if (raw === '') return '';
  if (CUSTOM_NEGATIVE_CN.test(raw) || CUSTOM_NEGATIVE_EN.test(raw)) return 'cancel';
  const compact = raw
    .replace(/[\s,.;:!?，。；：！？、"'“”‘’()（）]+/gu, '')
    .replace(/[吧啊呀呢了嘛哦]+$/u, '');
  return CUSTOM_APPROVE.test(compact) ? 'now' : 'cancel';
}

/**
 * 把 AskUserQuestionAnswer 映射为倒计时决定。
 * @param {unknown} answer - userQuestions.ask 的返回值。
 * @returns {'now' | 'cancel' | ''} 空字符串表示没有可识别的回答。
 */
export function countdownDecisionFromAnswer(answer) {
  const items = Array.isArray(answer?.answers) ? answer.answers : [];
  if (items.length === 0) return '';
  const item =
    items.find((entry) => entry && entry.id === COUNTDOWN_QUESTION_ID) ??
    items.find((entry) => entry && typeof entry === 'object') ??
    null;
  if (!item) return '';
  const selected = Array.isArray(item.selected)
    ? item.selected
        .filter((value) => typeof value === 'string')
        .map((value) => value.trim())
        .filter((value) => value !== '')
    : [];
  const custom = typeof item.custom === 'string' ? item.custom.trim() : '';
  const lower = selected.map((value) => value.toLowerCase());
  const approve = lower.some((value) => APPROVE_WORDS.has(value));
  const reject = lower.some((value) => REJECT_WORDS.has(value));
  if (approve && !reject) return 'now';
  if (reject && !approve) return 'cancel';
  if (custom !== '') return customDecision(custom);
  // 手机端提交了选择但标签不在已知集合里：朝向“安全撤销”处理，避免在用户
  // 明确操作过之后仍然悄悄自动重启。完全没有回答时返回空串（不动作）。
  if (selected.length > 0) return 'cancel';
  return '';
}

/**
 * 构造发给宿主提问通道的问题。
 * @param {{ seconds?: number, count?: number }} [options]
 */
export function buildCountdownQuestion(options = {}) {
  const seconds = Math.max(1, Math.ceil(Number(options.seconds) || 0));
  const count = Math.max(0, Math.trunc(Number(options.count) || 0));
  const zh = `将在 ${seconds} 秒后自动重启 DSH（${count} 条待续任务）。现在立即重启吗？`;
  const en = `DSH will restart automatically in ${seconds}s (${count} pending). Restart now?`;
  const detailZh = '是：立即重启并续跑；否：取消这一次（回复任意消息也可撤销）。';
  const detailEn = 'Yes: restart now and resume; No: cancel this time.';
  return {
    id: COUNTDOWN_QUESTION_ID,
    header: 'PlanBox 自动继续 / Auto-continue',
    question: `${zh}\n${en}`,
    detail: `${detailZh}\n${detailEn}`,
    options: [
      {
        label: COUNTDOWN_APPROVE_LABEL,
        description: '立即重启并续跑 / Restart now and resume',
      },
      {
        label: COUNTDOWN_REJECT_LABEL,
        description: '取消这一次重启 / Cancel this restart',
      },
    ],
    multiSelect: false,
  };
}

/**
 * 创建提问桥实例（可多实例用于测试）。
 * @param {{ now?: () => number }} [deps]
 */
export function createCountdownQuestionBridge(deps = {}) {
  const clock = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const retryMs = Math.max(0, Number(deps.retryMs ?? 5_000) || 0);
  let active = null;
  let attemptedDeadline = 0;
  let retryTimer = null;
  let retryAttempt = 0;
  let retryAttemptDeadline = 0;

  const clearRetryTimer = () => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };

  // 空回答 / NO_PROVIDER 不等于用户拒绝：只重试同一次提问，不重置倒计时。
  // 每次重试由调用方（同一 bridge 的 tick）决定是否仍在倒计时窗口内。
  const scheduleRetry = (options) => {
    if (retryMs <= 0 || retryTimer !== null) return;
    const deadline = Number(options?.deadline ?? 0) || 0;
    if (deadline <= 0) return;
    const remaining = deadline - (Number(clock()) || 0);
    if (remaining <= 0) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (retryAttemptDeadline !== deadline || bridge.active) return;
      if ((Number(clock()) || 0) >= deadline) return;
      attemptedDeadline = 0;
      retryAttempt += 1;
      bridge.start({ ...options, now: Number(clock()) || 0 });
    }, Math.max(1, Math.min(retryMs, remaining)));
    retryTimer.unref?.();
  };

  const bridge = {
    get active() {
      return active !== null;
    },

    get deadline() {
      return active?.deadline ?? 0;
    },

    /**
     * 为一次倒计时发出宿主提问。正在等待同一 deadline 时不会重复发；
     * 空回答 / NO_PROVIDER 后由 bridge 按 retryMs 重试同一次提问，直到倒计时截止。
     * 明确回答「是/否」或 stop/reset 会结束重试。
     * @param {object} options
     * @returns {boolean} 是否真正发出（或已在等待同一 deadline）。
     */
    start(options = {}) {
      const deadline = Number(options.deadline ?? 0) || 0;
      if (deadline <= 0) return false;
      if (retryAttemptDeadline !== deadline) {
        clearRetryTimer();
        retryAttemptDeadline = deadline;
        retryAttempt = 0;
      }
      if (active !== null) {
        if (active.deadline === deadline) return true;
        bridge.stop('replaced');
      }
      if (attemptedDeadline === deadline) return false;
      const ctx = options.ctx;
      let service = null;
      try {
        service = ctx?.get?.('userQuestions') ?? ctx?.userQuestions ?? null;
      } catch {
        service = null;
      }
      if (!service || typeof service.ask !== 'function') return false;
      attemptedDeadline = deadline;
      const now = Number(options.now ?? clock()) || 0;
      const remainingMs = Math.max(0, deadline - now);
      const count = Array.isArray(options.items)
        ? options.items.length
        : Math.max(0, Number(options.count) || 0);
      const sessionId = (() => {
        if (typeof options.sessionId === 'string' && options.sessionId !== '') return options.sessionId;
        for (const item of Array.isArray(options.items) ? options.items : []) {
          if (typeof item?.sessionId === 'string' && item.sessionId !== '') return item.sessionId;
        }
        return '';
      })();
      const entry = {
        deadline,
        controller: new AbortController(),
      };
      active = entry;
      const request = {
        questions: [buildCountdownQuestion({ seconds: Math.max(1, Math.ceil(remainingMs / 1000)), count })],
        signal: entry.controller.signal,
        ...(options.agent ? { agent: options.agent } : {}),
        // 非 DSH 类型字段；console-hm 的 questionFrame/sessionIdOf 会读取它来关联会话。
        ...(sessionId !== '' ? { sessionId } : {}),
      };
      let pending;
      try {
        pending = service.ask(request);
      } catch (error) {
        if (active === entry) active = null;
        try {
          options.onError?.(error);
        } catch {
          /* 回调失败不影响倒计时 */
        }
        scheduleRetry(options);
        return false;
      }
      if (retryAttempt > 0) {
        try {
          options.onRetryAttempt?.({
            attempt: retryAttempt,
            deadline,
            remainingMs,
          });
        } catch {
          /* 回调失败不影响倒计时 */
        }
      }
      let retriedRoot = false;
      const finishAnswer = (answer) => {
        if (active !== entry) return;
        active = null;
        const decision = countdownDecisionFromAnswer(answer);
        try {
          if (decision === 'now') options.onNow?.();
          else if (decision === 'cancel') options.onCancel?.();
          else options.onIgnored?.(answer);
        } catch (error) {
          try {
            options.onError?.(error);
          } catch {
            /* 回调失败不影响倒计时 */
          }
        }
        if (decision !== 'now' && decision !== 'cancel') scheduleRetry(options);
      };
      const failRequest = (error) => {
        if (active !== entry) return;
        // 带 agent 的请求走 agent scope；当前 DSH 上 console-hm 的 root 监听可能接不到，
        // 以 NO_PROVIDER 拒绝。此时用同一份问题在 root scope 重试一次，给根级监听一个机会。
        if (!retriedRoot && error?.code === 'NO_PROVIDER' && request.agent !== undefined) {
          retriedRoot = true;
          const rootRequest = { ...request };
          delete rootRequest.agent;
          let retryPending;
          try {
            retryPending = service.ask(rootRequest);
          } catch (retryError) {
            active = null;
            try {
              options.onError?.(retryError);
            } catch {
              /* 回调失败不影响倒计时 */
            }
            return;
          }
          try {
            options.onRetry?.(error, rootRequest);
          } catch {
            /* 回调失败不影响倒计时 */
          }
          Promise.resolve(retryPending).then(finishAnswer, failRequest);
          return;
        }
        active = null;
        try {
          options.onError?.(error);
        } catch {
          /* 回调失败不影响倒计时 */
        }
        scheduleRetry(options);
      };
      Promise.resolve(pending).then(finishAnswer, failRequest);
      return true;
    },

    /**
     * 撤销当前挂着的提问（倒计时被取消、到点执行、插件卸载等）。
     * @param {string} [reason]
     * @returns {boolean} 是否确实撤销了一个活动提问。
     */
    stop(reason = '') {
      clearRetryTimer();
      if (active === null) return false;
      const entry = active;
      active = null;
      try {
        entry.controller.abort(new Error(`planbox-countdown-question-stopped${reason ? `:${reason}` : ''}`));
      } catch {
        /* AbortController.abort 不会因监听器抛错而中止清理 */
      }
      return true;
    },

    /** 测试 / 调试用：撤销活动提问并清掉“同一 deadline 只尝试一次”的记录。 */
    reset() {
      bridge.stop('reset');
      attemptedDeadline = 0;
      retryAttempt = 0;
      retryAttemptDeadline = 0;
    },
  };
  return bridge;
}

/** 插件运行时共享的单例（同一进程只有一个 PlanBox 宿主实例）。 */
export const countdownQuestionBridge = createCountdownQuestionBridge();
