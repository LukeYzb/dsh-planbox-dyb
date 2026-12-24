// 片段：03-actions（由 scripts/build-client.mjs 拼接为 client.js，勿直接改产物）
		// 桥按 bridgeAt 去重：同一宿主重启请求只触发一次；bridgeAt 变化（新的重启请求）再触发。
		// 不用布尔标志：一次失败不能把整页的重启能力永久锁死；宿主清桥（bridgeReady=false）时复位。
		const BRIDGE_HANDLED_KEY = "dsh-planbox-dyb:bridgeHandledAt";
		function bridgeAlreadyHandled(bridgeAt) {
			return Number(globalThis[BRIDGE_HANDLED_KEY] ?? 0) === Number(bridgeAt) && Number(bridgeAt) > 0;
		}
		function markBridgeHandled(bridgeAt) {
			globalThis[BRIDGE_HANDLED_KEY] = Number(bridgeAt) || 0;
		}
		function clearBridgeHandled() {
			globalThis[BRIDGE_HANDLED_KEY] = 0;
		}
		function AutoResumeAction(props) {
			const t = React.useMemo(() => translator(props.t), [props.t]);
			// slot 宿主每次渲染可能传入新的 t 函数引用，导致下面的 load 随渲染漂移，
			// useEffect([load]) 反复清理重跑 → setLoading 触发重渲染 → 又得到新 t，形成
			// React #185（Maximum update depth exceeded）。用 ref 读最新翻译，让 load 身份稳定。
			const tRef = React.useRef(t);
			tRef.current = t;
			const [open, setOpen] = React.useState(panelState.open);
			const [items, setItems] = React.useState([]);
			const [autoFailures, setAutoFailures] = React.useState({});
			const [auto, setAuto] = React.useState({
				autoResume: false,
				supervisor: false,
				pendingRestart: false,
				restartBlocked: false,
				conflictPlugins: [],
				lastAuto: null,
				restartAt: 0,
			});
			const [loading, setLoading] = React.useState(false);
			const [busyAction, setBusyAction] = React.useState(null);
			const busy = busyAction !== null;
			const [error, setError] = React.useState(null);
			const [result, setResult] = React.useState(null);
			const [notice, setNotice] = React.useState(panelState.notice);
			const [missingIds, setMissingIds] = React.useState(() => new Set(panelState.missingIds));
			const [pinnedId, setPinnedId] = React.useState(panelState.pinnedId);
			const [undoCount, setUndoCount] = React.useState(0);
			// 「建议」：pendingFill 非空时弹确认框。
			const [pendingFill, setPendingFill] = React.useState(null);
			const [jumpingId, setJumpingState] = React.useState(panelState.jumpingId);
			const [, bumpRecent] = React.useState(0);
			const loadSeq = React.useRef(0);
			const busyRef = React.useRef(false);
			const loadingRef = React.useRef(false);
			const pendingLoadRef = React.useRef(null);
			const lastVisibleRefreshAt = React.useRef(0);

			React.useEffect(() => {
				panelState.open = open;
			}, [open]);

			React.useEffect(() => {
				panelState.pinnedId = pinnedId;
			}, [pinnedId]);

			React.useEffect(() => {
				panelState.notice = notice;
			}, [notice]);

			const itemsRef = React.useRef(items);
			itemsRef.current = items;

			const pruneMissing = React.useCallback(() => {
				const result = pruneMissingState(
					panelState.missingIds,
					panelState.missingAt,
					panelState.missingItemAt,
					itemsRef.current,
					Date.now(),
				);
				if (!result.changed) return;
				panelState.missingIds = result.ids;
				panelState.missingAt = result.at;
				panelState.missingItemAt = result.itemAt;
				writeStoredMissing(result.ids);
				setMissingIds(new Set(result.ids));
			}, []);

			React.useEffect(() => {
				panelState.missingIds = missingIds;
			}, [missingIds]);

			// 条目变化时清理，并每分钟按 TTL 主动过期一次（面板常开也能掉徽标）。
			React.useEffect(() => {
				pruneMissing();
				const timer = window.setInterval(pruneMissing, 60_000);
				return () => window.clearInterval(timer);
			}, [items, pruneMissing]);

			React.useEffect(() => {
				const syncJumping = () => setJumpingState(panelState.jumpingId);
				window.addEventListener("dsh-planbox-dyb:jumping", syncJumping);
				return () => window.removeEventListener("dsh-planbox-dyb:jumping", syncJumping);
			}, []);

			const markJumping = React.useCallback((id) => {
				panelState.jumpingId = id;
				setJumpingState(id);
				emitJumping();
			}, []);

			const markMissing = React.useCallback((id, persist = true) => {
				if (id === null || id === undefined) return;
				const current = itemsRef.current.find((item) => item.id === id);
				panelState.missingAt.set(id, Date.now());
				panelState.missingItemAt.set(id, Number(current?.updatedAt ?? 0));
				if (!panelState.missingIds.has(id)) {
					const next = new Set(panelState.missingIds);
					next.add(id);
					panelState.missingIds = next;
					if (persist) writeStoredMissing(next);
				} else if (persist) {
					writeStoredMissing(panelState.missingIds);
				}
				setMissingIds((previous) => (previous.has(id) ? previous : new Set(panelState.missingIds)));
			}, []);

			const clearMissing = React.useCallback((id) => {
				if (id === null || id === undefined || !panelState.missingIds.has(id)) return;
				const next = new Set(panelState.missingIds);
				next.delete(id);
				panelState.missingIds = next;
				panelState.missingAt.delete(id);
				writeStoredMissing(next);
				setMissingIds(new Set(next));
			}, []);

			const clearJumping = React.useCallback((id) => {
				finishJump(id);
			}, []);

			const closePanel = React.useCallback(() => {
				panelState.open = false;
				panelState.pinnedId = null;
				panelState.jumpingId = null;
				panelState.notice = null;
				setOpen(false);
				setPinnedId(null);
				setJumpingState(null);
				setNotice(null);
				// 追加确认框不属于面板层级：关面板时必须一起收掉，避免残留在遮罩上。
				setPendingFill(null);
			}, []);

			const muted = React.useRef(false);

			const load = React.useCallback(
				async (refresh) => {
					const wantRefresh = refresh === true;
					if (muted.current) return;
					if (busyRef.current || loadingRef.current) {
						// 忙碌或在途期间的刷新合并为一个待办：忙完/本次结束后补拉一次（busy 期间不丢 changed）。
						const previous = pendingLoadRef.current;
						pendingLoadRef.current = { refresh: previous?.refresh === true || wantRefresh };
						return;
					}
					pingBridge();
					loadingRef.current = true;
					const seq = loadSeq.current + 1;
					loadSeq.current = seq;
					// loading 只在首次加载（列表为空）或用户显式刷新时亮起，后台 changed 刷新不再抖动。
					if (itemsRef.current.length === 0 || wantRefresh) setLoading(true);
					try {
						const data = await request(`${API}/pending${wantRefresh ? "?refresh=1" : ""}`);
						if (seq === loadSeq.current && !muted.current) {
							setItems(Array.isArray(data.items) ? data.items : []);
							hostDesktopHint = data.desktop === true;
							setAuto({
								autoResume: data.autoResume === true,
								supervisor: data.supervisor === true,
								desktop: data.desktop === true,
								bridgeReady: data.bridgeReady === true,
								bridgeAt: Number(data.bridgeAt) || 0,
								pendingRestart: data.pendingRestart === true,
								restartBlocked: data.restartBlocked === true,
								conflictPlugins: Array.isArray(data.conflictPlugins) ? data.conflictPlugins : [],
								lastAuto: data.lastAuto ?? null,
								restartAt: Number(data.restartAt) || 0,
							});
							if (typeof data.bootId === "string" && data.bootId !== "") {
								if (initialBootId === "") initialBootId = data.bootId;
								else if (isStaleBoot(initialBootId, data.bootId)) retireStaleTab();
							}
							announceBoot(data.bootId);
							setAutoFailures(
								Object.fromEntries(
									(Array.isArray(data.autoFailures) ? data.autoFailures : []).map((entry) => [
										entry.id,
										String(entry.error ?? "unknown"),
									]),
								),
							);
							setUndoCount(Number(data.undoCount) || 0);
							setError(data.scanError ? tRef.current("scanFailed", { message: data.scanError }) : null);
						}
					} catch (cause) {
						if (seq === loadSeq.current && !muted.current) {
							setError(tRef.current("loadFailed", { message: String(cause?.message ?? cause) }));
						}
					} finally {
						loadingRef.current = false;
						if (!muted.current) setLoading(false);
					}
					const queued = pendingLoadRef.current;
					if (queued && !muted.current && !busyRef.current) {
						pendingLoadRef.current = null;
						void load(queued.refresh === true);
					}
				},
				[],
			);

			const flushPendingLoad = React.useCallback(() => {
				const queued = pendingLoadRef.current;
				if (!queued || muted.current || busyRef.current || loadingRef.current) return;
				pendingLoadRef.current = null;
				void load(queued.refresh === true);
			}, [load]);

			React.useEffect(() => {
				muted.current = false;
				void load(false);
				const onChanged = () => {
					void load(false);
				};
				window.addEventListener("dsh-planbox-dyb:changed", onChanged);
				// 不再常驻轮询：刷新只由事件驱动——
				// 宿主推送（/api/planbox/stream 的 changed 帧）、自身操作事件、标签页切回/重新聚焦。
				const onVisible = () => {
					if (document.visibilityState === "visible") {
						lastVisibleRefreshAt.current = Date.now();
						void load(false);
					}
				};
				document.addEventListener("visibilitychange", onVisible);
				const onFocus = () => {
					if (document.visibilityState !== "visible") return;
					// visibilitychange 刚触发过的同一时刻不重复拉取。
					if (Date.now() - lastVisibleRefreshAt.current < 500) return;
					void load(false);
				};
				window.addEventListener("focus", onFocus);
				return () => {
					muted.current = true;
					window.removeEventListener("dsh-planbox-dyb:changed", onChanged);
					document.removeEventListener("visibilitychange", onVisible);
					window.removeEventListener("focus", onFocus);
				};
			}, [load]);

			// 侧栏入口常驻，接住 Desktop 重启桥不再依赖 shell.overlay 是否挂载。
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

			React.useEffect(() => {
				if (pinnedId !== null && !items.some((item) => item.id === pinnedId)) {
					setPinnedId(null);
				}
			}, [items, pinnedId]);

			const restore = React.useCallback(
				async (ids) => {
					if (busy) return;
					const wanted = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
					if (wanted.length === 0) return;
					busyRef.current = true;
					loadSeq.current += 1;
					setBusyAction("resume");
					setResult(null);
					try {
						const data = await request(`${API}/resume`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: wanted }),
						});
						const failed = Array.isArray(data.results)
							? data.results.filter((item) => item && item.ok === false)
							: [];
						if (failed.length > 0) {
							setResult({
								bad: true,
								text: t("partial", {
									ok: data.resumed,
									failed: data.failed,
									first: failed[0]?.error ?? "",
								}),
							});
						}
						// 成功的记录宿主已删除/忽略，客户端同步移除。
						const failedIds = new Set(failed.map((item) => item.id));
						const done = new Set(wanted.filter((id) => !failedIds.has(id)));
						const hadAbnormal = (Array.isArray(data.results) ? data.results : []).some(
							(result) => result && result.ok !== false && result.source === "abnormal",
						);
						setNotice(hadAbnormal ? t("resumePendingNotice") : null);
						setItems((previous) => previous.filter((item) => !done.has(item.id)));
						setPinnedId((current) => (current !== null && done.has(current) ? null : current));
					} catch (cause) {
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						busyRef.current = false;
						setBusyAction(null);
						flushPendingLoad();
					}
				},
				[busy, flushPendingLoad, t],
			);

			/** 单条忽略：先本地移除，再后台确认；失败恢复原列表。 */
			const dismiss = React.useCallback(
				async (id) => {
					if (busy) return;
					const snapshot = items;
					busyRef.current = true;
					loadSeq.current += 1;
					setBusyAction("dismiss");
					setResult(null);
					setItems((previous) => previous.filter((item) => item.id !== id));
					setPinnedId((current) => (current === id ? null : current));
					try {
						const data = await request(`${API}/dismiss`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: [id] }),
						});
						setUndoCount(Number(data.undoCount) || 0);
					} catch (cause) {
						setItems(snapshot);
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						busyRef.current = false;
						setBusyAction(null);
						flushPendingLoad();
					}
				},
				[busy, flushPendingLoad, items, t],
			);

			/** 全部忽略：先清空列表，再一次性请求；失败恢复。 */
			const dismissAll = React.useCallback(
				async (ids) => {
					if (busy) return;
					const wanted = Array.isArray(ids) ? ids : [];
					if (wanted.length === 0) return;
					const snapshot = items;
					busyRef.current = true;
					loadSeq.current += 1;
					setBusyAction("dismiss");
					setResult(null);
					try {
						const data = await request(`${API}/dismiss`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: wanted }),
						});
						setItems([]);
						setPinnedId(null);
						setUndoCount(Number(data.undoCount) || 0);
					} catch (cause) {
						setItems(snapshot);
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						busyRef.current = false;
						setBusyAction(null);
						flushPendingLoad();
					}
				},
				[busy, flushPendingLoad, items, t],
			);

			const toggleAutoResume = React.useCallback(
				async (next) => {
				// 切换在途时让位：在途 load 的旧响应会把开关翻回原状态（用户看到「关了又开」），
					// 连点则会误弹「开启确认」框。
					if (busyRef.current) return;
					const previous = auto.autoResume;
					busyRef.current = true;
					loadSeq.current += 1;
					setBusyAction("config");
					setAuto((state) => ({ ...state, autoResume: next }));
					let saved = false;
					try {
						const data = await request(`${API}/config`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ autoResume: next, costAck: next === true }),
						});
						setAuto((state) => ({ ...state, autoResume: data?.config?.autoResume === true }));
						saved = true;
					} catch (cause) {
						setAuto((state) => ({ ...state, autoResume: previous }));
						setError(tRef.current("autoResumeFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						busyRef.current = false;
						setBusyAction(null);
						flushPendingLoad();
					}
					// 关闭后宿主会清掉倒计时；重新拉一次状态，避免面板继续显示旧倒计时。
					if (saved) await load(false);
				},
				[auto.autoResume, flushPendingLoad, load],
			);

			const restartNow = React.useCallback(async () => {
				const bridge = desktopRestartBridge();
				if (bridge !== null) {
					try {
						const accepted = await bridge();
						if (accepted === false) setError(t("autoRestartBridgeFailed"));
						return;
					} catch (cause) {
						setError(t("autoResumeFailed", { message: String(cause?.message ?? cause) }));
						return;
					}
				}
				try {
					await request(`${API}/restart`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "now" }) });
				} catch (cause) {
					setError(t("autoResumeFailed", { message: String(cause?.message ?? cause) }));
				}
			}, [t]);

			const restartCancel = React.useCallback(async () => {
				try {
					await request(`${API}/restart`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
					await load(false);
				} catch (cause) {
					setError(t("autoResumeFailed", { message: String(cause?.message ?? cause) }));
				}
			}, [load, t]);

			const ackAutoBanner = React.useCallback(async () => {
				try {
					await request(`${API}/auto-ack`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ auto: true }),
					});
					await load(false);
				} catch (cause) {
					setError(t("autoResumeFailed", { message: String(cause?.message ?? cause) }));
				}
			}, [load, t]);

			const ackAutoFailure = React.useCallback(
				async (id) => {
					try {
						await request(`${API}/auto-ack`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: [id] }),
						});
						await load(false);
					} catch (cause) {
						setError(t("autoResumeFailed", { message: String(cause?.message ?? cause) }));
					}
				},
				[load, t],
			);

			const undo = React.useCallback(
				async () => {
					if (busy || undoCount === 0) return;
					busyRef.current = true;
					loadSeq.current += 1;
					setBusyAction("undo");
					setResult(null);
					let restored = false;
					try {
						await request(`${API}/undo`, { method: "POST" });
						restored = true;
					} catch (cause) {
						setError(t("undoFailed", { message: String(cause?.message ?? cause) }));
					}
					busyRef.current = false;
					try {
						if (restored) await load(true);
					} finally {
						setBusyAction(null);
						flushPendingLoad();
					}
				},
				[busy, flushPendingLoad, load, t, undoCount],
			);

			const openSession = React.useCallback(
				async (sessionId, itemId, anchor) => {
					// 会话切换可能让组件重挂载，先把“面板开着 + 看的是哪条”同步写进模块状态。
					panelState.open = true;
					panelState.pinnedId = itemId ?? null;
					setPinnedId(itemId ?? null);
					setNotice(null);
					panelState.notice = null;
					if (itemId !== null && itemId !== undefined) markJumping(itemId);
					let targetTurn = Number(anchor?.turn ?? 0) || 0;
					let turnWasMissing = false;
					try {
						const query = new URLSearchParams({ sessionId });
						if (targetTurn > 0) query.set("turn", String(targetTurn));
						const located = await request(`${API}/locate?${query.toString()}`);
						if (located?.sessionExists === false) {
							markMissing(itemId);
							if (itemId !== null && itemId !== undefined) clearJumping(itemId);
							return;
						}
						// 会话恢复后先清掉旧的缺失标记；如果回合仍缺，下面会重新标记。
						if (located?.sessionExists === true) clearMissing(itemId);
						if (located?.turnCheckUnavailable === true) {
							// 预检不可用只提示，不据此判定缺失。
							const message = t("turnCheckUnavailable");
							panelState.notice = message;
							setNotice(message);
						} else if (targetTurn > 0 && located?.turnExists === null) {
							// 尾部窗口证明不了，交给下面按原回合尝试定位；不提前标缺失。
						} else if (targetTurn > 0 && located?.turnExists === false) {
							turnWasMissing = true;
							markMissing(itemId);
							targetTurn = Number(located?.latestTurn ?? 0) || 0;
						}
					} catch (cause) {
						/* 预检失败不代表缺失：继续按原回合打开 */
					}
					// 最近点开过的会话排到最前；切换可能导致组件重挂载，顺序也写进模块级缓存。
					markSessionOpened(sessionId);
					bumpRecent((value) => value + 1);
					let workspace = null;
					try {
						workspace = pluginCtx?.get?.("uiWorkspace") ?? null;
					} catch (cause) {
						workspace = null;
					}
					if (workspace !== null && typeof workspace.openSession === "function") {
						try {
							workspace.openSession(sessionId);
							revealTurn(targetTurn, sessionId, (found) => {
								if (found) {
									if (!turnWasMissing) clearMissing(itemId);
								} else if (targetTurn > 0 && turnWasMissing) {
									// 预检已确认缺失才落标记；定位超时可能只是加载慢。
									markMissing(itemId);
								}
								if (itemId !== null && itemId !== undefined) clearJumping(itemId);
							});
							return;
						} catch (cause) {
							/* 回退到 URL 跳转 */
						}
					}
					if (itemId !== null && itemId !== undefined) clearJumping(itemId);
					window.location.assign(`/?session=${encodeURIComponent(sessionId)}`);
				},
				[t, markJumping, markMissing, clearMissing, clearJumping],
			);
			const copySuggestion = React.useCallback(
				async (text) => {
					try {
						await navigator.clipboard.writeText(text);
						// 宿主没有输入框接口时走这里：必须给可见反馈，否则按钮看起来没反应。
						setNotice(t("fillCopied"));
					} catch (cause) {
						// 无 navigator.clipboard / 权限被拒时退回隐藏 textarea + execCommand。
						try {
							const area = document.createElement("textarea");
							area.value = text;
							area.style.position = "fixed";
							area.style.opacity = "0";
							document.body.appendChild(area);
							area.select();
							const copied = document.execCommand("copy");
							area.remove();
							if (copied) {
								setNotice(t("fillCopied"));
								return;
							}
						} catch {
							/* 继续显示错误 */
						}
						setError(t("fillFailed", { message: String(cause?.message ?? cause) }));
					}
				},
				[t, setNotice],
			);

			/**
			 * 把任务的建议内容填进输入框：
			 * 先切到目标会话，等 binding 就绪；空输入框直接填，已有内容则弹确认框，
			 * 确认后从下一行追加（whenDraftExists: 'append'）。
			 */
			const suggest = React.useCallback(
				async (item) => {
					const text = typeof item?.suggestion === "string" ? item.suggestion : "";
					if (text === "") return;

					const workspace = clientService("uiWorkspace");
					if (workspace && typeof workspace.openSession === "function") {
						try {
							markSessionOpened(item.sessionId);
							bumpRecent((value) => value + 1);
							workspace.openSession(item.sessionId);
						} catch (cause) {
							/* 切不过去也继续尝试填当前会话 */
						}
					}

					let binding = sessionBindingOf(item.sessionId);
					if (binding === null) binding = await waitForValue(() => sessionBindingOf(item.sessionId));
					const conversation = clientService("conversation");
					const input = conversation && conversation.input;
					if (
						binding === null ||
						!input ||
						typeof input.requestDraftInitialization !== "function"
					) {
						await copySuggestion(text);
						return;
					}

					try {
						const first = input.requestDraftInitialization(binding, {
							prompt: text,
							whenDraftExists: "keep",
						});
						if (first === "applied") {
							return;
						}
						if (first !== "preserved") throw new Error(String(first));
						setPendingFill({
							apply: () =>
								input.requestDraftInitialization(binding, {
									prompt: text,
									whenDraftExists: "append",
								}),
						});
					} catch (cause) {
						await copySuggestion(text);
					}
				},
				[copySuggestion, t],
			);

			const editNote = React.useCallback(
				async (item, note) => {
					const id = typeof item?.id === "string" ? item.id : "";
					if (id === "" || busyRef.current) return;
					const value = String(note ?? "").trim();
					try {
						await request(`${API}/note`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ id, note: value }),
						});
						setItems((previous) =>
							previous.map((entry) => (entry.id === id ? { ...entry, note: value } : entry)),
						);
						void load(false);
					} catch (cause) {
						setError(tRef.current("loadFailed", { message: String(cause?.message ?? cause) }));
					}
				},
				[load],
			);

			const confirmFill = React.useCallback(() => {
				const pending = pendingFill;
				setPendingFill(null);
				if (pending === null) return;
				try {
					const result = pending.apply();
					if (result !== "applied") {
						setError(t("fillFailed", { message: String(result) }));
					}
				} catch (cause) {
					setError(t("fillFailed", { message: String(cause?.message ?? cause) }));
				}
			}, [pendingFill, t]);

			const label = t("open");
			const badge = items.length;

			return h(
				React.Fragment,
				null,
				h(
					"button",
					{
						type: "button",
						className: "dpb-trigger",
						title: badge > 0 ? t("badge", { n: badge }) : label,
						"aria-label": badge > 0 ? t("badge", { n: badge }) : label,
						"aria-haspopup": "dialog",
						"aria-expanded": open,
						"data-active": open ? "true" : "false",
						onClick: () => {
							if (open) closePanel();
							else {
								setOpen(true);
								void load(true);
							}
						},
					},
					ICON,
					typeof props.wide === "boolean" && !props.wide
						? null
						: h("span", { className: "dpb-trigger-label" }, label),
					badge > 0 ? h("span", { className: "dpb-badge" }, badge > 99 ? "99+" : badge) : null,
				),
				pendingFill === null
					? null
					: ReactDOM.createPortal(
							h(
								"div",
								{
									className: "dpb-modal-backdrop",
									onClick: () => setPendingFill(null),
								},
								h(
									"div",
									{
										className: "dpb-modal",
										role: "dialog",
										"aria-modal": "true",
										onClick: (event) => event.stopPropagation(),
									},
									h("div", { className: "dpb-modal-title" }, t("fillAppendTitle")),
									h("div", { className: "dpb-modal-text" }, t("fillAppendText")),
									h(
										"div",
										{ className: "dpb-modal-actions" },
										h(
											"button",
											{
												type: "button",
												className: "dpb-modal-btn",
												onClick: () => setPendingFill(null),
											},
											t("fillCancel"),
										),
										h(
											"button",
											{
												type: "button",
												className: "dpb-modal-btn primary",
												onClick: confirmFill,
											},
											t("fillOk"),
										),
									),
								),
							),
							document.body,
						),
				open
					? ReactDOM.createPortal(
							h(Panel, {
								t,
								items,
								loading,
								busy,
								busyAction,
								error,
								result,
								notice,
								missingIds,
								pinnedId,
								jumpingId,
								undoCount,
								auto,
								autoFailures,
								onToggleAutoResume: toggleAutoResume,
								onAckAuto: ackAutoFailure,
								onAckAutoBanner: ackAutoBanner,
								onRestartNow: restartNow,
								onRestartCancel: restartCancel,
								onClose: closePanel,
								onRefresh: () => load(true),
								onOpen: openSession,
								onDismiss: dismiss,
								onSuggest: suggest,
								onEditNote: editNote,
								onResume: restore,
								onDismissAll: dismissAll,
								onUndo: undo,
							}),
							document.body,
						)
					: null,
			);
		}

		function TailAdd(props) {
			const t = React.useMemo(() => translator(props.t), [props.t]);
			const [state, setState] = React.useState("idle");
			const timer = React.useRef(0);
			const sessionId = props.sessionId;
			const turn = Number(props.turn?.turn ?? props.turn ?? 0) || 0;
			const seq = Number(props.seq ?? 0) || 0;

			React.useEffect(
				() => () => {
					window.clearTimeout(timer.current);
				},
				[],
			);

			if (typeof sessionId !== "string" || sessionId === "") return null;

			const add = async () => {
				if (state === "busy") return;
				setState("busy");
				try {
					await request(`${API}/defer`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							sessionId,
							...(turn > 0
								? { anchor: { turn, seq, at: Date.now(), kind: "user" } }
								: {}),
						}),
					});
					window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:changed"));
					// 成功要给可见反馈：先显示「已加入」，2.5 秒后回落（0.9.0 曾直接回 idle，用户以为没生效）。
					setState("done");
					window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:added"));
					window.clearTimeout(timer.current);
					timer.current = window.setTimeout(() => setState("idle"), 2500);
					return;
				} catch (cause) {
					setState("error");
				}
				window.clearTimeout(timer.current);
				timer.current = window.setTimeout(() => setState("idle"), 2500);
			};

			const label =
				state === "busy"
					? t("adding")
					: state === "error"
						? t("addFailed")
						: state === "done"
							? t("added")
							: t("addPending");

			return h(
				"div",
				{ className: "dpb-tail" },
				h(
					"button",
					{
						type: "button",
						className: "dpb-tail-btn",
						"data-state": state,
						"aria-label": t("addPending"),
						title: t("addPending"),
						disabled: state === "busy",
						onClick: add,
					},
					label,
				),
			);
		}

		/** 没有注入 t 时的兜底翻译：按页面语言选词典。 */
		function fallbackT() {
			let zh = true;
			try {
				const lang = document?.documentElement?.lang || navigator?.language || "zh";
				zh = /^zh/i.test(String(lang));
			} catch {
				/* 无 DOM 时按中文 */
			}
			const dict = zh ? FALLBACK : EN;
			return (key, vars) => {
				const template = dict[key] ?? FALLBACK[key] ?? key;
				if (vars === undefined) return template;
				return String(template).replace(/\{(\w+)\}/g, (match, name) =>
					vars[name] === undefined ? match : String(vars[name]),
				);
			};
		}

		/** 全屏顶部的重启倒计时横幅：面板没打开也能看见。 */
