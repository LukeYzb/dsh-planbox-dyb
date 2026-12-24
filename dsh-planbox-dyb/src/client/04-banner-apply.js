// 片段：04-banner-apply（由 scripts/build-client.mjs 拼接为 client.js，勿直接改产物）
		function desktopRestartBridge() {
			try {
				const bridge = globalThis?.dshDesktop?.restartHarness;
				return typeof bridge === "function" ? bridge : null;
			} catch {
				return null;
			}
		}

		let lastBridgePingAt = 0;
		function pingBridge() {
			const now = Date.now();
			if (now - lastBridgePingAt < 15_000) return;
			lastBridgePingAt = now;
			void request(`${API}/bridge-ping`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					visible: document.visibilityState === "visible",
					hasBridge: typeof globalThis?.dshDesktop?.restartHarness === "function",
				}),
			}).catch(() => {});
		}

		// 静默模式倒计时卡：通过 ui-session 的 pending interaction 挂在输入区（替换输入框），
		// 与 DSH 审批卡同一位置、同一结构；点否/是走 /api/planbox/restart。
		let countdownPendingRegister = null;
		const countdownPendingRemovers = new Map();

		async function postRestartAction(action) {
			await request(`${API}/restart`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ action }),
			});
			try {
				window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:changed"));
			} catch {
				/* 忽略 */
			}
		}

		function clearCountdownPending() {
			for (const [key, remove] of [...countdownPendingRemovers.entries()]) {
				try {
					remove();
				} catch {
					/* 忽略 */
				}
				countdownPendingRemovers.delete(key);
			}
		}

		function syncCountdownPending(data) {
			const active =
				data !== null && data !== undefined && data.chatNotice === false && Number(data.restartAt ?? 0) > 0;
			const deadline = active ? Number(data.restartAt ?? 0) || 0 : 0;
			const sessions = active && Array.isArray(data.restartSessions) ? data.restartSessions : [];
			const wanted = new Map();
			if (countdownPendingRegister !== null && sessions.length > 0) {
				for (const sessionId of sessions) {
					if (typeof sessionId !== "string" || sessionId === "") continue;
					const key = `planbox-restart:${sessionId}:${deadline}`;
					wanted.set(key, { key, sessionId, deadline, count: Number(data.restartCount) || 0 });
				}
			}
			for (const [key, remove] of [...countdownPendingRemovers.entries()]) {
				if (wanted.has(key)) continue;
				try {
					remove();
				} catch {
					/* 忽略 */
				}
				countdownPendingRemovers.delete(key);
			}
			for (const [key, spec] of wanted.entries()) {
				if (countdownPendingRemovers.has(key)) continue;
				const pending = {
					// notify-me 的 Windows 快捷裁决只认 DSH 原生审批：kind 必须是 'approval'，
					// 并且对象要有 answer('allowed-once' | 'rejected') 和可读的 title 字段。
					// 页内/本插件用 planboxKind 区分，避免被当成真正的权限审批。
					kind: "approval",
					planboxKind: "restart",
					key,
					sessionId: spec.sessionId,
					// 用 getter 而不是注册时定格的字符串：宿主推迟到点展示/快捷键读取时会拿到最新标题，
					// 过了 deadline 则切到“倒计时已到点”的延迟文案。
					get title() {
						const now = Date.now();
						const delayed = now >= spec.deadline;
						const seconds = Math.max(1, Math.ceil((spec.deadline - now) / 1000));
						return fallbackT()(delayed ? "countdownDelayedTitle" : "countdownApprovalTitle", {
							seconds,
							count: spec.count,
						});
					},
					deadline: spec.deadline,
					count: spec.count,
					cancel: () => postRestartAction("cancel"),
					confirm: () => postRestartAction("now"),
					answer: (outcome) => {
						if (outcome === "allowed-once") return postRestartAction("now");
						if (outcome === "rejected") return postRestartAction("cancel");
						return Promise.resolve();
					},
				};
				try {
					const remove = countdownPendingRegister(pending, async () => {});
					countdownPendingRemovers.set(key, remove);
				} catch {
					/* 重复 key 等异常忽略，下一次同步再试 */
				}
			}
		}

		function CountdownApprovalCard(props) {
			const t = typeof props?.t === "function" ? props.t : fallbackT();
			const pending = props?.matched ?? null;
			const [now, setNow] = React.useState(Date.now());
			const [busy, setBusy] = React.useState(null);
			const [actionError, setActionError] = React.useState(null);
			React.useEffect(() => {
				setNow(Date.now());
				setBusy(null);
				setActionError(null);
				// 倒计时只用于显示；到点由宿主执行，卡片随 pending interaction 卸载。
				const timer = window.setInterval(() => setNow(Date.now()), 1_000);
				return () => window.clearInterval(timer);
			}, [pending?.key]);
			if (pending === null || typeof pending !== "object") return null;
			const deadline = Number(pending.deadline ?? 0);
			const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
			const delayed = deadline > 0 && deadline <= now;
			const run = async (kind, action) => {
				if (busy !== null || typeof action !== "function") return;
				setBusy(kind);
				setActionError(null);
				try {
					await action();
				} catch (cause) {
					setActionError(String(cause?.message ?? cause));
					setBusy(null);
				}
			};
			return h(
				"div",
				{ className: "dpb-approval-wrap", "data-planbox-approval": "true" },
				h(
					"div",
					{ className: "dpb-approval-card", role: "group", "aria-live": "assertive" },
					h(
						"div",
						{ className: "dpb-approval-strip" },
						h("span", { className: "dpb-approval-dot", "aria-hidden": "true" }),
						t("countdownApprovalHeader"),
					),
					h(
						"div",
						{ className: "dpb-approval-body" },
						h(
							"div",
							{ className: "dpb-approval-title" },
							t(delayed ? "countdownDelayedTitle" : "countdownApprovalTitle", {
								seconds,
								count: Number(pending.count) || 0,
							}),
						),
					),
					actionError === null
						? null
						: h(
								"div",
								{ className: "dpb-approval-error" },
								t("countdownActionFailed", { message: actionError }),
							),
					h(
						"div",
						{ className: "dpb-approval-actions" },
						h(
							"button",
							{
								type: "button",
								className: "dpb-approval-btn dpb-approval-reject",
								disabled: busy !== null,
								onClick: () => void run("cancel", pending.cancel),
							},
							busy === "cancel" ? t("countdownCanceling") : t("countdownNo"),
						),
						h(
							"button",
							{
								type: "button",
								className: "dpb-approval-btn dpb-approval-allow",
								disabled: busy !== null,
								onClick: () => void run("now", pending.confirm),
							},
							busy === "now" ? t("countdownRestarting") : t("countdownYes"),
						),
					),
				),
			);
		}

		// 倒计时到点但宿主仍在等当前回合结束时，返回 0：不再用定时器反复请求 /state，
		// 改为等宿主推送 changed 或页面重新可见时刷新。
		function restartBannerDelay(at, now = Date.now()) {
			const deadline = Number(at) || 0;
			if (!(deadline > now)) return 0;
			return Math.max(500, deadline - now + 800);
		}

		// 请求序号；慢的旧 /state 响应不得覆盖较新的结果（例如取消后又被旧响应复活卡片）。
		function createLatestGate() {
			let current = 0;
			return {
				begin: () => {
					current += 1;
					return current;
				},
				isLatest: (token) => token === current,
			};
		}

		function RestartBanner(props) {
			const t = typeof props?.t === "function" ? props.t : fallbackT();
			const [auto, setAuto] = React.useState(null);

			React.useEffect(() => {
				let alive = true;
				let timer = null;
				let retryTimer = null;
				let retryDelay = 1_000;
				let at = 0;
				const gate = createLatestGate();
				const schedule = () => {
					if (!alive || timer !== null || at <= 0) return;
					const delay = restartBannerDelay(at);
					if (delay <= 0) return;
					// 只在倒计时临近时唤醒一次，不做常驻轮询。
					timer = window.setTimeout(() => {
						timer = null;
						void load();
					}, delay);
				};
				const scheduleRetry = () => {
					if (!alive || retryTimer !== null) return;
					retryTimer = window.setTimeout(() => {
						retryTimer = null;
						void load();
					}, retryDelay);
					retryDelay = Math.min(retryDelay * 2, 30_000);
				};
				const load = async () => {
					const token = gate.begin();
					pingBridge();
					try {
						const data = await request(`${API}/state`);
						if (!alive || !gate.isLatest(token)) return;
						if (typeof data?.bootId === "string") announceBoot(data.bootId);
						at = Number(data.restartAt) || 0;
						hostDesktopHint = data.desktop === true;
						setAuto({
							autoResume: data.autoResume === true,
							desktop: data.desktop === true,
							restartAt: at,
							chatNotice: data.chatNotice !== false,
							restartCount: Number(data.restartCount) || 0,
							restartSessions: Array.isArray(data.restartSessions) ? data.restartSessions : [],
							pendingRestart: data.pendingRestart === true,
							bridgeReady: data.bridgeReady === true,
							bridgeAt: Number(data.bridgeAt) || 0,
						});
						syncCountdownPending({
							chatNotice: data.chatNotice !== false,
							restartAt: at,
							restartCount: Number(data.restartCount) || 0,
							restartSessions: Array.isArray(data.restartSessions) ? data.restartSessions : [],
						});
						retryDelay = 1_000;
					} catch {
						/* 宿主不可达：退避重试（1s→2s→…→30s），不再按已过期 at 每 500ms 重排 */
						if (!alive || !gate.isLatest(token)) return;
						scheduleRetry();
						return;
					}
					schedule();
				};
				void load();
				const onChanged = () => void load();
				let lastVisibleLoadAt = 0;
				const onVisible = () => {
					if (document.visibilityState !== "visible") return;
					const now = Date.now();
					if (now - lastVisibleLoadAt < 500) return;
					lastVisibleLoadAt = now;
					void load();
				};
				window.addEventListener("dsh-planbox-dyb:changed", onChanged);
				document.addEventListener("visibilitychange", onVisible);
				window.addEventListener("focus", onVisible);
				return () => {
					alive = false;
					if (timer !== null) window.clearTimeout(timer);
					if (retryTimer !== null) window.clearTimeout(retryTimer);
					window.removeEventListener("dsh-planbox-dyb:changed", onChanged);
					document.removeEventListener("visibilitychange", onVisible);
					window.removeEventListener("focus", onVisible);
				};
			}, []);

			// 宿主要求重启（desktopBridge 已写入）时，由页面把桥调起来——面板关着也生效。
			React.useEffect(() => {
				if (auto?.bridgeReady !== true || auto?.desktop !== true) {
					clearBridgeHandled();
					return undefined;
				}
				const bridgeAt = Number(auto?.bridgeAt ?? 0) || 0;
				if (bridgeAt <= 0 || bridgeAlreadyHandled(bridgeAt)) return undefined;
				const restart = desktopRestartBridge();
				if (restart === null) return undefined;
				markBridgeHandled(bridgeAt);
				try {
					restart();
					// 立即回写 ack：宿主据此取消看门狗，不再把“页面定时器被节流”误判成失败。
					void request(`${API}/bridge-ack`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ bridgeAt }),
					}).catch(() => {});
				} catch {
					clearBridgeHandled();
				}
				return undefined;
			}, [auto?.bridgeReady, auto?.desktop, auto?.bridgeAt]);

			// 静默模式（chatNotice=false）：倒计时用本页卡片展示，样式对齐 DSH 的「等待审批」卡，
			// 直接给「是 / 否」两个判断。默认模式仍由宿主发会话提示，不在这里重复渲染。
			const [now, setNow] = React.useState(Date.now());
			const [busy, setBusy] = React.useState(null);
			const [actionError, setActionError] = React.useState(null);
			const composerCardAvailable =
				countdownPendingRegister !== null &&
				Array.isArray(auto?.restartSessions) &&
				auto.restartSessions.length > 0;
			// 优先用输入区 takeover（和审批卡同位置，盖住输入框）；没有 ui-session 时退回页面浮层。
			const silentCountdown =
				auto?.chatNotice === false && Number(auto?.restartAt ?? 0) > 0 && !composerCardAvailable;
			React.useEffect(() => {
				if (!silentCountdown) {
					setBusy(null);
					setActionError(null);
					return undefined;
				}
				setNow(Date.now());
				// 只在倒计时存在时开本地 1 秒时钟，倒计时结束/取消即停。
				const timer = window.setInterval(() => setNow(Date.now()), 1_000);
				return () => window.clearInterval(timer);
			}, [silentCountdown, auto?.restartAt]);
			const cancelCountdown = async () => {
				if (busy !== null) return;
				setBusy("cancel");
				setActionError(null);
				try {
					await request(`${API}/restart`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ action: "cancel" }),
					});
					setAuto((current) => (current ? { ...current, restartAt: 0 } : current));
					try {
						window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:changed"));
					} catch {
						/* 忽略 */
					}
				} catch (cause) {
					setActionError(String(cause?.message ?? cause));
				} finally {
					setBusy(null);
				}
			};
			const restartNow = async () => {
				if (busy !== null) return;
				setBusy("now");
				setActionError(null);
				try {
					await request(`${API}/restart`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ action: "now" }),
					});
					try {
						window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:changed"));
					} catch {
						/* 忽略 */
					}
				} catch (cause) {
					setActionError(String(cause?.message ?? cause));
					setBusy(null);
				}
			};
			if (silentCountdown) {
				const restartAt = Number(auto?.restartAt ?? 0);
				const seconds = Math.max(0, Math.ceil((restartAt - now) / 1000));
				const delayed = restartAt > 0 && restartAt <= now;
				return ReactDOM.createPortal(
					h(
						"div",
						{ className: "dpb-approval-overlay", "data-planbox-approval": "true" },
						h(
							"div",
							{ className: "dpb-approval-card", role: "group", "aria-live": "assertive" },
							h(
								"div",
								{ className: "dpb-approval-strip" },
								h("span", { className: "dpb-approval-dot", "aria-hidden": "true" }),
								t("countdownApprovalHeader"),
							),
							h(
								"div",
								{ className: "dpb-approval-body" },
								h(
									"div",
									{ className: "dpb-approval-title" },
									t(delayed ? "countdownDelayedTitle" : "countdownApprovalTitle", {
										seconds,
										count: Number(auto?.restartCount) || 0,
									}),
								),
							),
							actionError === null
								? null
								: h(
										"div",
										{ className: "dpb-approval-error" },
										t("countdownActionFailed", { message: actionError }),
									),
							h(
								"div",
								{ className: "dpb-approval-actions" },
								h(
									"button",
									{
										type: "button",
										className: "dpb-approval-btn dpb-approval-reject",
										disabled: busy !== null,
										onClick: () => void cancelCountdown(),
									},
									busy === "cancel" ? t("countdownCanceling") : t("countdownNo"),
								),
								h(
									"button",
									{
										type: "button",
										className: "dpb-approval-btn dpb-approval-allow",
										disabled: busy !== null,
										onClick: () => void restartNow(),
									},
									busy === "now" ? t("countdownRestarting") : t("countdownYes"),
								),
							),
						),
					),
					document.body,
				);
			}

			// 返回一个隐藏节点而不是 null：部分宿主对返回 null 的 overlay 不会挂载，
			// React effect 就不会运行，desktopBridge 永远接不住。
			return h("div", {
				className: "dpb-bridge-sentinel",
				"aria-hidden": "true",
				style: { display: "none" },
			});
		}

		const CLIENT_RUNTIME_KEY = Symbol.for("dsh-planbox-dyb:client-runtime");
		const STREAM_KEY = Symbol.for("dsh-planbox-dyb:change-stream");

		// 页面级推送连接必须是 window 单例：重复 apply 只能保留一份，旧的一份先停掉。
		/**
		 * 界面脚本报错上报：把 window 的 error / unhandledrejection 写进宿主 plugin.log。
		 * 排查「回合结束但界面没更新」时，能立刻分清是插件脚本出错还是宿主自己的问题。
		 * 同类 10 秒最多一条，避免刷爆日志。
		 */
		function installErrorReporter() {
			if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
			const KEY = Symbol.for("dsh-planbox-dyb:error-reporter");
			const previous = globalThis[KEY];
			if (typeof previous === "function") {
				try {
					previous();
				} catch {
					/* 旧实例清理失败不阻塞新实例 */
				}
			}
			const sentAt = { error: 0, rejection: 0 };
			const report = (kind, message, stack) => {
				const now = Date.now();
				if (now - (sentAt[kind] ?? 0) < 10_000) return;
				sentAt[kind] = now;
				void request(`${API}/client-error`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						kind,
						message: String(message ?? "").slice(0, 800),
						stack: String(stack ?? "").slice(0, 8000),
					}),
				}).catch(() => {});
			};
			const onError = (event) => {
				report(
					"error",
					event?.message ?? event?.error?.message ?? "unknown",
					event?.error?.stack ?? `${event?.filename ?? ""}:${event?.lineno ?? ""}:${event?.colno ?? ""}`,
				);
			};
			const onRejection = (event) => {
				report(
					"rejection",
					event?.reason?.message ?? String(event?.reason ?? "unknown"),
					event?.reason?.stack ?? "",
				);
			};
			window.addEventListener("error", onError);
			window.addEventListener("unhandledrejection", onRejection);
			// session-controller 的订阅失败是 console.error 吞掉的，不会触发 window error；
			// 捕获这类失败（尤其 React #185）只为留下诊断日志，不自动刷新/重启页面
			// （0.9.2 起明确不自动 reload：页面自动刷新会打断用户，且 reload 后节流会重置）。
			const originalConsoleError = console.error.bind(console);
			const onConsoleError = (...args) => {
				try {
					const text = args
						.map((arg) => (typeof arg === "string" ? arg : arg instanceof Error ? arg.message : ""))
						.join(" ");
					// 加上 [session-status]：阅读确认失败（Reading acknowledgement could not be confirmed、
					// Reading state is unavailable 等）同样只在 console.error 里，不触发 window error。
					// 绿点（completed-unread）不消失也可能来自这一类，而不是 React #185。
					if (/subscriber failed|Minified React error #185|Maximum update depth exceeded|\[session-status\]|Reading acknowledgement|Reading state is unavailable/i.test(text)) {
						const detail = args.find((arg) => arg instanceof Error);
						report("error", text, detail?.stack ?? "");
					}
				} catch {
					/* 记录失败不影响原始 console.error */
				}
				originalConsoleError(...args);
			};
			console.error = onConsoleError;
			// 宿主的 HTTP 500 在控制台只是一条浏览器自己的「Failed to load resource」，
			// 不触发 window error、也不经过 console.error；包裹 fetch / XHR 记下失败的 URL 与状态码，
			// 用来分辨是 /api/planbox/*（本插件）还是官方的会话/阅读接口。
			// 只上报 method/状态码/去掉查询串的路径：失败响应体可能含会话或其它插件的敏感内容，不落盘。
			const reportHttpFailure = (method, url, status) => {
				try {
					const target = String(url ?? "").split(/[?#]/)[0];
					if (/\/api\/planbox\/client-error(?:[?#]|$)/.test(target)) return;
					const now = Date.now();
					if (now - (sentAt.http ?? 0) < 10_000) return;
					sentAt.http = now;
					void request(`${API}/client-error`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							kind: "http",
							message: `HTTP ${status} ${method ?? "GET"} ${target}`.slice(0, 800),
							stack: "",
						}),
					}).catch(() => {});
				} catch {
					/* 记录失败不影响原始请求 */
				}
			};
			const originalFetch = typeof window.fetch === "function" ? window.fetch : undefined;
			if (originalFetch !== undefined) {
				window.fetch = (...args) => {
					const result = originalFetch(...args);
					try {
						const first = args[0];
						const method = args[1]?.method ?? first?.method ?? "GET";
						const url = typeof first === "string" ? first : first?.url ?? String(first);
						Promise.resolve(result).then(
							(response) => {
								if (!response || response.ok) return;
								reportHttpFailure(method, url, response.status);
							},
							() => {},
						);
					} catch {
						/* 观察失败不影响请求 */
					}
					return result;
				};
			}
			const XHR = typeof XMLHttpRequest === "function" ? XMLHttpRequest : undefined;
			const originalXhrOpen = XHR?.prototype?.open;
			const originalXhrSend = XHR?.prototype?.send;
			if (typeof originalXhrOpen === "function" && typeof originalXhrSend === "function") {
				XHR.prototype.open = function (method, url, ...rest) {
					this.__planboxRequest = { method, url };
					return originalXhrOpen.call(this, method, url, ...rest);
				};
				XHR.prototype.send = function (...args) {
					this.addEventListener("loadend", () => {
						try {
							if (this.status >= 400) {
								const req = this.__planboxRequest;
								reportHttpFailure(req?.method, req?.url ?? this.responseURL, this.status);
							}
						} catch {
							/* 观察失败不影响请求 */
						}
					});
					return originalXhrSend.apply(this, args);
				};
			}
			// 官方阅读确认/「正在看」判定都以「可见且聚焦」为前提
			// （session-status 的 acknowledge 与 UiSessionStatus 的 viewing 都要求 document.hasFocus()）。
			// 记下焦点/可见性变化，绿点卡住时对照时间线就能看出页面当时是否失焦
			// （例如 DevTools 拿到焦点、切到别的窗口）。
			let lastFocusLogAt = 0;
			const logFocus = (reason) => {
				try {
					const now = Date.now();
					if (now - lastFocusLogAt < 300) return;
					lastFocusLogAt = now;
					void request(`${API}/client-error`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							kind: "focus",
							message: `${reason} focused=${document.hasFocus()} visible=${document.visibilityState}`,
							stack: "",
						}),
					}).catch(() => {});
				} catch {
					/* 记录失败不影响焦点处理 */
				}
			};
			const onFocus = () => logFocus("focus");
			const onBlur = () => logFocus("blur");
			const onVisibility = () => logFocus("visibility");
			window.addEventListener("focus", onFocus);
			window.addEventListener("blur", onBlur);
			document.addEventListener("visibilitychange", onVisibility);
			const cleanup = () => {
				console.error = originalConsoleError;
				if (originalFetch !== undefined) window.fetch = originalFetch;
				if (typeof originalXhrOpen === "function" && typeof originalXhrSend === "function") {
					XHR.prototype.open = originalXhrOpen;
					XHR.prototype.send = originalXhrSend;
				}
				window.removeEventListener("focus", onFocus);
				window.removeEventListener("blur", onBlur);
				document.removeEventListener("visibilitychange", onVisibility);
				window.removeEventListener("error", onError);
				window.removeEventListener("unhandledrejection", onRejection);
				if (globalThis[KEY] === cleanup) globalThis[KEY] = undefined;
			};
			globalThis[KEY] = cleanup;
			return cleanup;
		}

		/**
		 * 解析推送流：SSE 风格的 `data: {...}\n\n` 帧，`: ping` 心跳行被忽略。
		 * 纯函数，坏帧/半帧不抛错；返回已解析帧与未完成的尾部。
		 */
		function parseStreamChunk(buffer, chunk) {
			let text = String(buffer ?? "") + String(chunk ?? "");
			const frames = [];
			for (;;) {
				const index = text.indexOf("\n\n");
				if (index < 0) break;
				const block = text.slice(0, index);
				text = text.slice(index + 2);
				let data = "";
				for (const line of block.split("\n")) {
					if (line.startsWith("data:")) data += line.slice(5).trim();
				}
				if (data === "") continue;
				try {
					const frame = JSON.parse(data);
					if (frame !== null && typeof frame === "object" && typeof frame.type === "string") frames.push(frame);
				} catch {
					/* 坏帧忽略，后续帧照常处理 */
				}
			}
			return { frames, rest: text };
		}

		function stopPlanboxStream() {
			const host = typeof window !== "undefined" ? window : globalThis;
			const current = host[STREAM_KEY];
			if (typeof current !== "function") return;
			host[STREAM_KEY] = null;
			try {
				current();
			} catch {
				/* 清理失败不阻塞新实例 */
			}
		}

		/**
		 * 常驻推送连接：/api/planbox/stream 在宿主任务/自动状态/配置变化时推 changed 帧，
		 * 取代原来的 0.5 秒 / 5 秒轮询。断线按退避重连；不是轮询（没有定时发起的请求）。
		 * 收到 ready / changed 都派发 `dsh-planbox-dyb:changed`，由组件各自刷新一次。
		 * 可注入 fetch/定时器，便于行为测试。
		 */
		function startPlanboxStream(options = {}) {
			stopPlanboxStream();
			const host = options.host ?? (typeof window !== "undefined" ? window : globalThis);
			const doc = options.document ?? (typeof document !== "undefined" ? document : undefined);
			const Custom = options.CustomEvent ?? (typeof CustomEvent === "function" ? CustomEvent : undefined);
			const fetchImpl =
				options.fetch ??
				(typeof host.fetch === "function"
					? host.fetch.bind(host)
					: typeof globalThis.fetch === "function"
						? globalThis.fetch.bind(globalThis)
						: undefined);
			if (typeof fetchImpl !== "function") return () => {};
			let stopped = false;
			let abort = null;
			let retryTimer = null;
			let retryDelay = options.retryDelayMs ?? 500;
			const maxDelay = options.maxRetryDelayMs ?? 15_000;
			let watchdogTimer = null;
			const heartbeatTimeoutMs =
				options.heartbeatTimeoutMs === undefined ? 45_000 : Number(options.heartbeatTimeoutMs);
			const scheduleTimer =
				options.setTimeout ??
				(typeof host.setTimeout === "function" ? (fn, ms) => host.setTimeout(fn, ms) : undefined);
			const clearTimer =
				options.clearTimeout ??
				(typeof host.clearTimeout === "function" ? (id) => host.clearTimeout(id) : undefined);
			const watchdogSetTimer =
				options.watchdogSetTimeout ??
				(typeof host.setTimeout === "function" ? (fn, ms) => host.setTimeout(fn, ms) : undefined);
			const watchdogClearTimer =
				options.watchdogClearTimeout ??
				(typeof host.clearTimeout === "function" ? (id) => host.clearTimeout(id) : undefined);
			const clearWatchdog = () => {
				if (watchdogTimer !== null) {
					if (typeof watchdogClearTimer === "function") watchdogClearTimer(watchdogTimer);
					watchdogTimer = null;
				}
			};
			// 心跳看门狗：超过阈值没收到任何字节（服务端 15s 一次 : ping）就主动断开重连，
			// 避免半开连接下页面永远不再刷新（以前只能整页刷新）。
			const armWatchdog = () => {
				clearWatchdog();
				if (
					stopped ||
					typeof watchdogSetTimer !== "function" ||
					!Number.isFinite(heartbeatTimeoutMs) ||
					heartbeatTimeoutMs <= 0
				) {
					return;
				}
				watchdogTimer = watchdogSetTimer(() => {
					watchdogTimer = null;
					if (stopped) return;
					try {
						abort?.abort?.();
					} catch {
						/* 忽略 */
					}
				}, heartbeatTimeoutMs);
				watchdogTimer?.unref?.();
			};
			const refresh = (reason) => {
				try {
					if (typeof Custom === "function") {
						host.dispatchEvent(new Custom("dsh-planbox-dyb:changed", { detail: { reason } }));
					}
				} catch {
					/* 没有 dispatchEvent 的环境忽略 */
				}
			};
			const retry = () => {
				if (stopped || retryTimer !== null || typeof scheduleTimer !== "function") return;
				const wait = retryDelay;
				retryDelay = Math.min(Math.round(retryDelay * 1.8), maxDelay);
				retryTimer = scheduleTimer(() => {
					retryTimer = null;
					void connect();
				}, wait);
				retryTimer?.unref?.();
			};
			const connect = async () => {
				if (stopped) return;
				abort = typeof AbortController === "function" ? new AbortController() : null;
				let openedAt = 0;
				let sawReady = false;
				armWatchdog();
				try {
					const response = await fetchImpl(`${API}/stream`, {
						credentials: "same-origin",
						cache: "no-store",
						headers: { accept: "text/event-stream" },
						signal: abort?.signal,
					});
					if (!response?.ok || !response.body) throw new Error(`stream ${response?.status ?? "?"}`);
					openedAt = Date.now();
					const reader = response.body.getReader();
					const decoder = new TextDecoder();
					let buffer = "";
					for (;;) {
						const { value, done } = await reader.read();
						if (done || stopped) break;
						armWatchdog();
						const parsed = parseStreamChunk(buffer, decoder.decode(value, { stream: true }));
						buffer = parsed.rest;
						for (const frame of parsed.frames) {
							if (frame.type === "ready") {
								sawReady = true;
								refresh(frame.type);
							} else if (frame.type === "changed") {
								refresh(frame.type);
							}
						}
					}
				} catch {
					/* 断线/失败统一走下面的退避重连 */
				} finally {
					clearWatchdog();
					try {
						abort?.abort?.();
					} catch {
						/* 忽略 */
					}
					abort = null;
					// 只有稳定连过一会儿（收到 ready 且存活 ≥5 秒）才把退避归零；
					// 连上就被踢/快速断开时继续递增，避免变成 500ms 一次的“轮询式重连”。
					if (sawReady && openedAt > 0 && Date.now() - openedAt >= 5_000) {
						retryDelay = options.retryDelayMs ?? 500;
					}
				}
				retry();
			};
			const retryNow = () => {
				if (stopped || retryTimer === null) return;
				if (typeof clearTimer === "function") clearTimer(retryTimer);
				retryTimer = null;
				retryDelay = options.retryDelayMs ?? 500;
				void connect();
			};
			const listeners = [];
			const listen = (target, type) => {
				if (typeof target?.addEventListener !== "function") return;
				target.addEventListener(type, retryNow);
				listeners.push([target, type]);
			};
			listen(host, "online");
			listen(host, "focus");
			listen(doc, "visibilitychange");
			const stop = () => {
				stopped = true;
				clearWatchdog();
				if (retryTimer !== null) {
					if (typeof clearTimer === "function") clearTimer(retryTimer);
					retryTimer = null;
				}
				try {
					abort?.abort?.();
				} catch {
					/* 忽略 */
				}
				abort = null;
				for (const [target, type] of listeners) {
					try {
						target.removeEventListener(type, retryNow);
					} catch {
						/* 忽略 */
					}
				}
				if (host[STREAM_KEY] === stop) host[STREAM_KEY] = null;
			};
			host[STREAM_KEY] = stop;
			void connect();
			return stop;
		}

		function apply(ctx) {
			pluginCtx = ctx;
			console.info(`[planbox-dyb] client v${CLIENT_VERSION}`);
			try {
				globalThis[CLIENT_RUNTIME_KEY]?.dispose?.();
			} catch {
				/* 旧实例清理失败不阻塞新实例 */
			}

			const disposeReporter = installErrorReporter();
			let disposeStream = null;
			let ownStop = null;
			if (typeof ctx.effect === "function") {
				// 每个 apply 只停自己这一轮流：旧 cleanup 晚到时不能把新实例的流停掉。
				disposeStream = ctx.effect(() => {
					ownStop = startPlanboxStream();
					return () => {
						const stop = ownStop;
						ownStop = null;
						if (typeof stop === "function") stop();
					};
				}, "planbox: change stream");
			} else {
				ownStop = startPlanboxStream();
			}

			globalThis[CLIENT_RUNTIME_KEY] = {
				dispose: () => {
					if (typeof disposeStream === "function") {
						const dispose = disposeStream;
						disposeStream = null;
						try {
							dispose();
						} catch {
							/* 宿主清理失败不阻塞新实例 */
						}
					}
					if (typeof ownStop === "function") {
						const stop = ownStop;
						ownStop = null;
						try {
							stop();
						} catch {
							/* 宿主清理失败不阻塞新实例 */
						}
					}
					if (typeof disposeReporter === "function") {
						try {
							disposeReporter();
						} catch {
							/* 宿主清理失败不阻塞新实例 */
						}
					}
					clearCountdownPending();
					countdownPendingRegister = null;
				},
			};

			// 先注册侧栏入口：即使后面的 turnTail 注册失败，它也不会一起消失。
			try {
				const uiSession = clientService("uiSession");
				if (uiSession !== null && typeof uiSession.registerPendingInteraction === "function") {
					// 宿主提问桥会让 DSH 原生提问卡也进入 uiSession（priority 1，plan-review 2）；
					// PlanBox 卡设为 3，桌面继续显示仿审批卡，不被原生提问卡顶掉。
					countdownPendingRegister = uiSession.registerPendingInteraction((pending) =>
						pending !== null && typeof pending === "object" && pending.planboxKind === "restart" ? 3 : 0,
					);
				}
			} catch (error) {
				console.warn("[planbox-dyb] uiSession pending interaction unavailable:", error);
			}
			// 判断卡挂在输入区（替换输入框），与 DSH 审批卡同一个 composer takeover。
			try {
				ctx.slots.inject("conversation.composer", () =>
					ctx.slots.register(
						{
							name: "conversation.composer",
							priority: 1,
							locale: NS,
							select: ({ pendingInteraction }) =>
								pendingInteraction !== null &&
								typeof pendingInteraction === "object" &&
								pendingInteraction.planboxKind === "restart"
									? pendingInteraction
									: null,
						},
						CountdownApprovalCard,
					),
				);
			} catch (error) {
				console.warn("[planbox-dyb] composer takeover slot failed:", error);
			}

			ctx.slots.inject("sidebar.footer.action", () =>
				ctx.slots.register(
					{
						name: "sidebar.footer.action",
						id: "planbox",
						order: 20,
						locale: NS,
					},
					AutoResumeAction,
				),
			);

			try {
				ctx.effect(() => installStyles(), "planbox: styles");
			} catch (error) {
				console.warn("[planbox-dyb] styles failed:", error);
			}

			if (ctx.locale !== undefined && typeof ctx.locale.register === "function") {
				ctx.effect(() => {
					const disposeZh = ctx.locale.register(NS, "zh", ZH);
					const disposeEn = ctx.locale.register(NS, "en", EN);
					return () => {
						disposeZh();
						disposeEn();
					};
				}, "planbox: dictionaries");
			}

			try {
				ctx.slots.inject("conversation.chat.turnTail", () =>
					ctx.slots.register(
						{
							name: "conversation.chat.turnTail",
							id: "planbox-tail",
							order: -10,
							locale: NS,
							inject: (sessionId) => ({ sessionId }),
						},
						TailAdd,
					),
				);
			} catch (error) {
				console.warn("[planbox-dyb] turnTail slot failed:", error);
			}

			// 全屏顶部的倒计时横幅：面板没开也要挡住视线。
			try {
				ctx.slots.inject("shell.overlay", () =>
					ctx.slots.register(
						{
							name: "shell.overlay",
							id: "planbox-restart-banner",
							order: -50,
							locale: NS,
						},
						RestartBanner,
					),
				);
			} catch (error) {
				console.warn("[planbox-dyb] restart banner slot failed:", error);
			}
		}

		return {
			inject: ["slots", "locale"],
			apply,
			__test: {
				AutoResumeAction,
				restartBannerDelay,
				createLatestGate,
				parseStreamChunk,
				startPlanboxStream,
				stopPlanboxStream,
				Row,
				Panel,
				groupSessions,
				orderPending,
				tagFor,
				restorableItems,
				anchorText,
				revealTurn,
				resolveConversationRoot,
				shouldCloseStaleTab,
				EN,
				scrollTurnStart,
				nudgeTurnRail,
				nextStep,
				splitKeywordLines,
				joinKeywordLines,
				readStoredMissing,
				writeStoredMissing,
				locales: { zh: FALLBACK, en: EN },
				pruneMissingState,
				isStaleBoot,
				bootStartedAt,
				resumeButtonLabel,
				bridgeGate: { bridgeAlreadyHandled, markBridgeHandled, clearBridgeHandled },
			},
		};
	},
});
