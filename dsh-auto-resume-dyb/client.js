/**
 * dsh-auto-resume-dyb — 浏览器侧。
 *
 * 侧栏底部一个“待续”入口：列出已登记的待续任务和扫描到的“等重启后继续”会话，
 * 点“全部继续”让宿主逐个唤醒会话并投递续跑提示。面板浮在侧栏上方，点遮罩或 Esc 关闭。
 */
window.__ModuleLoader__.load({
	id: "dsh-auto-resume-dyb",
	factory(require) {
		const React = require("react");
		const ReactDOM = require("react-dom");
		const h = React.createElement;

		const NS = "auto-resume";
		const API = "/api/auto-resume";
		const POLL_MS = 60_000;
		const CLIENT_VERSION = "0.2.0";

		const FALLBACK = {
			open: "待续任务",
			title: "待续任务",
			close: "关闭",
			refresh: "重新扫描",
			empty: "没有发现待续任务。在会话里说“重启后继续”，或点回答下方的「加入待续任务」登记。",
			hint: "扫描会话中…",
			queueTag: "已登记",
			scanTag: "扫描到",
			abnormalTag: "异常中断",
			registeredSection: "已登记（{n}）",
			abnormalSection: "异常中断（{n}）",
			pinnedSection: "正在查看",
			scannedSection: "扫描到（{n}）",
			running: "运行中",
			resume: "继续",
			view: "查看",
			resumeAll: "全部继续",
			resuming: "正在继续…",
			processing: "正在处理…",
			dismiss: "忽略",
			selected: "共 {n} 项",
			done: "已继续 {ok} 个任务{extra}",
			partial: "已继续 {ok} 个，失败 {failed} 个：{first}",
			scanFailed: "扫描失败：{message}",
			loadFailed: "读取待续任务失败：{message}",
			badge: "{n} 个待续任务",
			addPending: "加入待续任务",
			adding: "正在加入…",
			added: "已加入待续任务",
			addFailed: "加入失败，重试",
			justNow: "刚刚",
			minutesAgo: "{n} 分钟前",
			hoursAgo: "{n} 小时前",
			daysAgo: "{n} 天前",
			stateResuming: "继续中",
			stateDone: "已完成",
			stateFailed: "失败",
			doneSection: "已完成（{n}）",
			noticeText: "有 {n} 个待续任务",
			noticeView: "查看",
			noticeResume: "全部继续",
			noticeDismiss: "今天不再提醒",
		};

		const ZH = { ...FALLBACK };

		const EN = {
			open: "Pending tasks",
			title: "Pending tasks",
			close: "Close",
			refresh: "Rescan",
			empty:
				"No pending tasks found. Say “continue after restart” in a session, or use “Add to pending” under a reply.",
			hint: "Scanning sessions…",
			queueTag: "Registered",
			scanTag: "Found",
			abnormalTag: "Abnormally interrupted",
			registeredSection: "Registered ({n})",
			abnormalSection: "Abnormally interrupted ({n})",
			pinnedSection: "Viewing",
			scannedSection: "Scanned ({n})",
			running: "Running",
			resume: "Resume",
			view: "View",
			resumeAll: "Resume all",
			resuming: "Resuming…",
			processing: "Processing…",
			dismiss: "Dismiss",
			selected: "{n} item(s)",
			done: "Resumed {ok} task(s){extra}",
			partial: "Resumed {ok}, failed {failed}: {first}",
			scanFailed: "Scan failed: {message}",
			loadFailed: "Could not read pending tasks: {message}",
			badge: "{n} pending task(s)",
			addPending: "Add to pending",
			adding: "Adding…",
			added: "Added to pending",
			addFailed: "Add failed, retry",
			justNow: "just now",
			minutesAgo: "{n} min ago",
			hoursAgo: "{n} h ago",
			daysAgo: "{n} d ago",
			stateResuming: "Running",
			stateDone: "Done",
			stateFailed: "Failed",
			doneSection: "Completed ({n})",
			noticeText: "{n} pending task(s)",
			noticeView: "View",
			noticeResume: "Resume all",
			noticeDismiss: "Don't remind today",
		};

		function fill(template, params) {
			return String(template).replace(/\{(\w+)\}/g, (whole, key) =>
				params[key] === undefined ? whole : String(params[key]),
			);
		}

		function translator(bind) {
			return function t(key, params) {
				let value;
				if (typeof bind === "function") {
					const bound = bind(key);
					if (typeof bound === "string" && bound !== "" && bound !== key) value = bound;
				}
				if (value === undefined) value = FALLBACK[key] === undefined ? key : FALLBACK[key];
				return params === undefined ? value : fill(value, params);
			};
		}

		async function request(path, init) {
			const response = await fetch(path, {
				credentials: "same-origin",
				cache: "no-store",
				...init,
			});
			const data = await response.json().catch(() => ({}));
			if (!response.ok || data?.ok === false) {
				throw new Error(data?.message || `HTTP ${response.status}`);
			}
			return data;
		}

		function ago(t, timestamp) {
			const value = Number(timestamp);
			if (!Number.isFinite(value) || value <= 0) return "";
			const seconds = Math.max(0, Math.round((Date.now() - value) / 1000));
			if (seconds < 60) return t("justNow");
			const minutes = Math.round(seconds / 60);
			if (minutes < 60) return t("minutesAgo", { n: minutes });
			const hours = Math.round(minutes / 60);
			if (hours < 24) return t("hoursAgo", { n: hours });
			return t("daysAgo", { n: Math.round(hours / 24) });
		}

		const ICON = h(
			"svg",
			{ viewBox: "0 0 16 16", width: 16, height: 16, fill: "none", "aria-hidden": true },
			h("circle", { cx: 8, cy: 8, r: 6.1, stroke: "currentColor", strokeWidth: 1.4 }),
			h("path", {
				d: "M8 4.6V8l2.4 1.5",
				stroke: "currentColor",
				strokeWidth: 1.4,
				strokeLinecap: "round",
				strokeLinejoin: "round",
			}),
		);

		const REFRESH_ICON = h(
			"svg",
			{ viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": true },
			h("path", {
				d: "M13 8a5 5 0 1 1-1.7-3.8M13 2.8V5.4h-2.6",
				stroke: "currentColor",
				strokeWidth: 1.4,
				strokeLinecap: "round",
				strokeLinejoin: "round",
			}),
		);

		const CLOSE_ICON = h(
			"svg",
			{ viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": true },
			h("path", {
				d: "M4 4l8 8M12 4l-8 8",
				stroke: "currentColor",
				strokeWidth: 1.5,
				strokeLinecap: "round",
			}),
		);

		const STYLE_TEXT = [
			".dar-trigger{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;min-width:30px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:12px;cursor:pointer;transition:background .12s,color .12s;flex:none}",
			".dar-trigger:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dar-trigger:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:1px}",
			'.dar-trigger[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}',
			".dar-trigger-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:96px}",
			".dar-tail{display:flex;align-items:center;gap:10px;margin:6px 0 2px;font-size:12px;opacity:.85}",
			".dar-tail-btn{font-size:12px;padding:2px 8px;border-radius:6px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font:inherit;cursor:pointer;transition:background .12s}",
			".dar-tail-btn:hover:not(:disabled){background:rgba(128,128,128,.12)}",
			".dar-tail-btn:disabled{opacity:.6;cursor:default}",
			".dar-tail-btn[data-state=\"done\"]{color:#8fd18f;border-color:rgba(143,209,143,.5)}",
			".dar-tail-btn[data-state=\"error\"]{color:#ff9a9d;border-color:rgba(255,154,157,.5)}",
			".dar-badge{position:absolute;top:-4px;right:-4px;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:#e5484d;color:#fff;font-size:10px;line-height:15px;text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1,#1e1e1f)}",
			".dar-backdrop{position:fixed;inset:0;background:transparent;z-index:79}",
			".dar-banner{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:78;display:flex;align-items:center;gap:8px;max-width:min(640px,calc(100vw - 32px));padding:7px 8px 7px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-1,#1e1e1f);border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.14));box-shadow:var(--dsw-elevation-panel,0 10px 30px rgba(0,0,0,.35));color:var(--dsw-alias-label-primary,#e8eaed);font-size:12.5px;font-family:inherit;box-sizing:border-box}",
			".dar-banner *{box-sizing:border-box}",
			".dar-banner-icon{display:inline-flex;align-items:center;color:var(--dsw-alias-state-business-primary,#4c8dff);flex:none}",
			".dar-banner-text{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dar-banner-btn{flex:none;height:24px;padding:0 9px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#b6bac0);font:inherit;font-size:12px;cursor:pointer}",
			".dar-banner-btn:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dar-banner-primary{flex:none;height:24px;padding:0 11px;border:0;border-radius:6px;background:var(--dsw-alias-state-business-primary,#4c8dff);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}",
			".dar-banner-primary:hover:not(:disabled){filter:brightness(1.08)}",
			".dar-banner-primary:disabled{opacity:.55;cursor:default}",
			".dar-banner-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,#8b8f95);cursor:pointer}",
			".dar-banner-close:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dar-panel{position:fixed;left:12px;bottom:62px;z-index:80;display:flex;flex-direction:column;width:min(420px,calc(100vw - 24px));max-height:min(70vh,560px);box-sizing:border-box;background:var(--dsw-alias-bg-layer-1,#1e1e1f);border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.12));border-radius:var(--dsw-radius-lg,14px);box-shadow:var(--dsw-elevation-panel,0 16px 40px rgba(0,0,0,.4));color:var(--dsw-alias-label-primary,#e8eaed);font-size:13px;font-family:inherit;overflow:hidden}",
			".dar-panel *{box-sizing:border-box}",
			"@media (prefers-reduced-motion:no-preference){.dar-panel{animation:dar-in .14s ease-out}}",
			"@keyframes dar-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
			".dar-head{display:flex;align-items:center;gap:8px;padding:10px 10px 9px 12px;border-bottom:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.1));flex:none}",
			".dar-head-icon{display:inline-flex;align-items:center;color:var(--dsw-alias-label-tertiary,#8b8f95);flex:none}",
			".dar-head-title{font-weight:600;font-size:13px;flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dar-count{flex:none;min-width:20px;height:18px;padding:0 5px;border-radius:9px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac0);font-size:11px;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}",
			".dar-iconbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:pointer}",
			".dar-iconbtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dar-iconbtn:disabled{opacity:.4;cursor:default}",
			".dar-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:6px}",
			".dar-hint{padding:22px 12px;font-size:12px;line-height:19px;color:var(--dsw-alias-label-tertiary,#8b8f95);text-align:center}",
			".dar-error{margin:6px 6px 0;padding:7px 9px;border-radius:8px;background:rgba(229,72,77,.14);color:#ff9a9d;font-size:12px;line-height:18px;word-break:break-word}",
			".dar-row{display:flex;align-items:flex-start;gap:8px;padding:8px;border-radius:9px;cursor:pointer}",
			".dar-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.05))}",
			".dar-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:-2px}",
			".dar-row[data-pinned=\"true\"]{background:rgba(76,141,255,.10);box-shadow:inset 0 0 0 1px rgba(76,141,255,.35)}",
			".dar-row-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}",
			".dar-row-head{display:flex;align-items:center;gap:6px;min-width:0}",
			".dar-title{font-weight:600;font-size:12.5px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}",
			".dar-tag{flex:none;padding:0 5px;border-radius:5px;font-size:10px;line-height:15px}",
			".dar-tag.queue{background:rgba(76,141,255,.18);color:#9dbcff}",
			".dar-tag.abnormal{background:rgba(229,72,77,.16);color:#ff9a9d}",
			".dar-tag.scan{background:rgba(255,196,0,.16);color:#e7c063}",
			".dar-state{flex:none;padding:0 5px;border-radius:5px;font-size:10px;line-height:15px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac0)}",
			".dar-state-resuming{background:rgba(76,141,255,.18);color:#9dbcff}",
			".dar-state-done{background:rgba(63,185,80,.16);color:#8fd18f}",
			".dar-state-failed{background:rgba(229,72,77,.16);color:#ff9a9d}",
			".dar-row[data-done=\"true\"]{opacity:.72}",
			".dar-section-done{color:#8fd18f}",
			".dar-section{padding:9px 9px 3px;font-size:10.5px;line-height:15px;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary,#8b8f95)}",
			".dar-section-pinned{color:var(--dsw-alias-state-business-primary,#4c8dff);font-weight:600}",
			".dar-section-abnormal{color:#ff9a9d}",
			".dar-snippet{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bac0);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}",
			".dar-meta{display:flex;align-items:center;gap:5px;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8b8f95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dar-dot{opacity:.6}",
			".dar-row-actions{flex:none;display:flex;align-items:center;gap:2px}",
			".dar-mini{padding:0 7px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:11px;cursor:pointer}",
			".dar-mini:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.09));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dar-mini:disabled{opacity:.45;cursor:default}",
			".dar-foot{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-top:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.1));background:var(--dsw-specific-menu,rgba(255,255,255,.02))}",
			".dar-summary{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dar-primary{flex:none;height:28px;padding:0 14px;border:0;border-radius:8px;background:var(--dsw-alias-state-business-primary,#4c8dff);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}",
			".dar-primary:hover:not(:disabled){filter:brightness(1.08)}",
			".dar-primary:disabled{opacity:.5;cursor:default}",
			".dar-result{padding:6px 12px;border-bottom:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.08));font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bac0);word-break:break-word}",
			".dar-result.ok{color:#8fd18f}",
			".dar-result.bad{color:#ff9a9d}",
		].join("\n");

		function installStyles() {
			const previous = document.querySelector('style[data-plugin="dsh-auto-resume-dyb"]');
			if (previous !== null) previous.remove();
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-auto-resume-dyb";
			tag.textContent = STYLE_TEXT;
			document.head.appendChild(tag);
			return () => {
				if (tag.parentNode !== null) tag.parentNode.removeChild(tag);
			};
		}

		const NOTICE_KEY = "dsh-auto-resume-dyb:notice-date";

		function todayKey() {
			const now = new Date();
			const pad = (value) => String(value).padStart(2, "0");
			return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
		}

		function noticeSnoozedToday() {
			try {
				return window.localStorage.getItem(NOTICE_KEY) === todayKey();
			} catch (cause) {
				return false;
			}
		}

		function snoozeNoticeToday() {
			try {
				window.localStorage.setItem(NOTICE_KEY, todayKey());
			} catch (cause) {
				/* 隐私模式/禁用存储时忽略 */
			}
		}

		let pluginCtx = null;
		// 会话切换可能导致组件的宿主重新挂载；把面板开关和置顶项记在模块级，避免“查看”后面板消失。
		const panelState = { open: false, pinnedId: null };

		function tagFor(item) {
			if (item.source === "abnormal") return { key: "abnormalTag", className: "abnormal" };
			if (item.source === "queue" && item.origin !== "model") {
				return { key: "queueTag", className: "queue" };
			}
			return { key: "scanTag", className: "scan" };
		}

		function Row(props) {
			const { item, t, busy, pinned, onOpen, onDismiss } = props;
			const queue = item.source === "queue";
			const tag = tagFor(item);
			const detail = queue ? item.snippet || item.prompt : item.snippet;
			const full = queue ? item.prompt : item.snippet;
			// 整行可点：和「查看」同一条路径（跳转 + 置顶），行内按钮自己 stopPropagation。
			const open = () => onOpen(item.sessionId, item.id);
			return h(
				"div",
				{
					className: "dar-row",
					"data-pinned": pinned ? "true" : undefined,
					"data-done": isDone(item) ? "true" : undefined,
					role: "button",
					tabIndex: 0,
					"aria-label": t("view"),
					onClick: open,
					onKeyDown: (event) => {
						if (event.key !== "Enter" && event.key !== " ") return;
						event.preventDefault();
						open();
					},
				},
				h(
					"div",
					{ className: "dar-row-main" },
					h(
						"div",
						{ className: "dar-row-head" },
						h("span", { className: "dar-title", title: item.title }, item.title),
						h("span", { className: "dar-tag " + tag.className }, t(tag.key)),
						item.source === "queue" && item.state && item.state !== "pending"
							? h(
									"span",
									{ className: "dar-state dar-state-" + item.state },
									t("state" + item.state.charAt(0).toUpperCase() + item.state.slice(1)),
								)
							: null,
					),
					detail
						? h("div", { className: "dar-snippet", title: full || detail }, detail)
						: null,
					h(
						"div",
						{ className: "dar-meta" },
						h("span", null, ago(t, item.updatedAt)),
						item.running ? h("span", { className: "dar-dot" }, "·") : null,
						item.running ? h("span", null, t("running")) : null,
					),
				),
				h(
					"div",
					{ className: "dar-row-actions" },
					h(
						"button",
						{
							type: "button",
							className: "dar-mini",
							title: t("view"),
							"aria-label": t("view"),
							onClick: (event) => {
								event.stopPropagation();
								onOpen(item.sessionId, item.id);
							},
						},
						t("view"),
					),
					h(
						"button",
						{
							type: "button",
							className: "dar-mini",
							disabled: busy,
							title: t("dismiss"),
							"aria-label": t("dismiss"),
							onClick: (event) => {
								event.stopPropagation();
								onDismiss(item.id);
							},
						},
						t("dismiss"),
					),
				),
			);
		}

		function isDone(item) {
			return item.source === "queue" && item.state === "done";
		}

		function groupPending(items) {
			const done = items.filter(isDone);
			const active = items.filter((item) => !isDone(item));
			return {
				registered: active.filter((item) => item.source === "queue" && item.origin !== "model"),
				abnormal: active.filter((item) => item.source === "abnormal"),
				scanned: active.filter((item) =>
					item.source === "queue" ? item.origin === "model" : item.source !== "abnormal",
				),
				done,
			};
		}

		/** 把正在查看的任务单独置顶，其余仍按已登记/异常中断/扫描到分区。 */
		function orderPending(items, pinnedId) {
			const pinned = items.find((item) => item.id === pinnedId) ?? null;
			const rest = pinned === null ? items : items.filter((item) => item.id !== pinnedId);
			return { pinned, ...groupPending(rest) };
		}

		function Panel(props) {
			const { t, items, loading, busy, busyAction, error, result, pinnedId, onClose, onRefresh, onResume, onOpen, onDismiss } = props;

			React.useEffect(() => {
				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					event.stopPropagation();
					onClose();
				};
				window.addEventListener("keydown", onKeyDown, true);
				return () => window.removeEventListener("keydown", onKeyDown, true);
			}, [onClose]);

			let body;
			if (loading && items.length === 0) {
				body = h("div", { className: "dar-hint" }, t("hint"));
			} else if (items.length === 0) {
				body = h("div", { className: "dar-hint" }, t("empty"));
			} else {
				const { pinned, registered, abnormal, scanned, done } = orderPending(items, pinnedId);
				const nodes = [];
				if (pinned !== null) {
					nodes.push(
						h(
							"div",
							{ className: "dar-section dar-section-pinned", key: "section-pinned" },
							t("pinnedSection"),
						),
					);
					nodes.push(
						h(Row, { key: pinned.id, item: pinned, t, busy, pinned: true, onOpen, onDismiss }),
					);
				}
				if (registered.length > 0) {
					nodes.push(
						h(
							"div",
							{ className: "dar-section", key: "section-registered" },
							t("registeredSection", { n: registered.length }),
						),
					);
					for (const item of registered) {
						nodes.push(
							h(Row, { key: item.id, item, t, busy, onOpen, onDismiss }),
						);
					}
				}
				if (abnormal.length > 0) {
					nodes.push(
						h(
							"div",
							{ className: "dar-section dar-section-abnormal", key: "section-abnormal" },
							t("abnormalSection", { n: abnormal.length }),
						),
					);
					for (const item of abnormal) {
						nodes.push(
							h(Row, { key: item.id, item, t, busy, onOpen, onDismiss }),
						);
					}
				}
				if (scanned.length > 0) {
					nodes.push(
						h(
							"div",
							{ className: "dar-section", key: "section-scanned" },
							t("scannedSection", { n: scanned.length }),
						),
					);
					for (const item of scanned) {
						nodes.push(
							h(Row, { key: item.id, item, t, busy, onOpen, onDismiss }),
						);
					}
				}
				if (done.length > 0) {
					nodes.push(
						h(
							"div",
							{ className: "dar-section dar-section-done", key: "section-done" },
							t("doneSection", { n: done.length }),
						),
					);
					for (const item of done) {
						nodes.push(h(Row, { key: item.id, item, t, busy, onOpen, onDismiss }));
					}
				}
				body = nodes;
			}

			return h(
				React.Fragment,
				null,
				h("div", { className: "dar-backdrop", onClick: onClose }),
				h(
					"div",
					{
						className: "dar-panel",
						role: "dialog",
						"aria-modal": "false",
						"aria-label": t("title"),
					},
					h(
						"div",
						{ className: "dar-head" },
						h("span", { className: "dar-head-icon" }, ICON),
						h("span", { className: "dar-head-title" }, t("title")),
						h("span", { className: "dar-count" }, items.length),
						h(
							"button",
							{
								type: "button",
								className: "dar-iconbtn",
								title: t("refresh"),
								"aria-label": t("refresh"),
								disabled: loading || busy,
								onClick: onRefresh,
							},
							REFRESH_ICON,
						),
						h(
							"button",
							{
								type: "button",
								className: "dar-iconbtn",
								title: t("close"),
								"aria-label": t("close"),
								onClick: onClose,
							},
							CLOSE_ICON,
						),
					),
					result === null
						? null
						: h(
								"div",
								{ className: "dar-result " + (result.bad ? "bad" : "ok") },
								result.text,
							),
					error === null ? null : h("div", { className: "dar-error" }, error),
					h("div", { className: "dar-body" }, body),
					h(
						"div",
						{ className: "dar-foot" },
						h("span", { className: "dar-summary" }, t("selected", { n: items.length })),
						h(
							"button",
							{
								type: "button",
								className: "dar-primary",
								disabled: busy || loading || items.length === 0,
								onClick: () => onResume(null),
							},
							busy
								? t(busyAction === "dismiss" ? "processing" : "resuming")
								: t("resumeAll"),
						),
					),
				),
			);
		}

		function AutoResumeAction(props) {
			const t = React.useMemo(() => translator(props.t), [props.t]);
			const [open, setOpen] = React.useState(panelState.open);
			const [items, setItems] = React.useState([]);
			const [loading, setLoading] = React.useState(false);
			const [busyAction, setBusyAction] = React.useState(null);
			const busy = busyAction !== null;
			const [error, setError] = React.useState(null);
			const [result, setResult] = React.useState(null);
			const [pinnedId, setPinnedId] = React.useState(panelState.pinnedId);
			// 启动横幅：有货才出现；关掉或点「今天不再提醒」后本次不再打扰。
			const [noticeClosed, setNoticeClosed] = React.useState(false);
			const showNotice =
				items.length > 0 && !open && !noticeClosed && !noticeSnoozedToday();

			React.useEffect(() => {
				panelState.open = open;
			}, [open]);

			React.useEffect(() => {
				panelState.pinnedId = pinnedId;
			}, [pinnedId]);

			const closePanel = React.useCallback(() => {
				panelState.open = false;
				panelState.pinnedId = null;
				setOpen(false);
				setPinnedId(null);
			}, []);

			const muted = React.useRef(false);

			const load = React.useCallback(
				async (refresh) => {
					if (muted.current) return;
					setLoading(true);
					try {
						const data = await request(`${API}/pending${refresh ? "?refresh=1" : ""}`);
						setItems(Array.isArray(data.items) ? data.items : []);
						setError(data.scanError ? t("scanFailed", { message: data.scanError }) : null);
					} catch (cause) {
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						setLoading(false);
					}
				},
				[t],
			);

			React.useEffect(() => {
				muted.current = false;
				void load(false);
				const onChanged = () => {
					void load(false);
				};
				window.addEventListener("dsh-auto-resume-dyb:changed", onChanged);
				const timer = window.setInterval(() => {
					if (!open) void load(false);
				}, POLL_MS);
				return () => {
					muted.current = true;
					window.clearInterval(timer);
					window.removeEventListener("dsh-auto-resume-dyb:changed", onChanged);
				};
			}, [load, open]);

			React.useEffect(() => {
				if (pinnedId !== null && !items.some((item) => item.id === pinnedId)) {
					setPinnedId(null);
				}
			}, [items, pinnedId]);

			const resume = React.useCallback(
				async (id) => {
					if (busy) return;
					setBusyAction("resume");
					setResult(null);
					try {
						const data = await request(`${API}/resume`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify(id === null ? {} : { ids: [id] }),
						});
						const failed = Array.isArray(data.results)
							? data.results.filter((item) => item && item.ok === false)
							: [];
						if (failed.length === 0) {
							setResult({ bad: false, text: t("done", { ok: data.resumed, extra: "" }) });
						} else {
							setResult({
								bad: true,
								text: t("partial", {
									ok: data.resumed,
									failed: data.failed,
									first: failed[0]?.error ?? "",
								}),
							});
						}
						const failedIds = new Set(failed.map((item) => item.id));
						if (Array.isArray(data.items)) setItems(data.items);
						else if (id === null) setItems((previous) => previous.filter((item) => failedIds.has(item.id)));
						else if (!failedIds.has(id)) {
							setItems((previous) => previous.filter((item) => item.id !== id));
						}
					} catch (cause) {
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						setBusyAction(null);
					}
				},
				[busy, t],
			);

			const dismiss = React.useCallback(
				async (id) => {
					if (busy) return;
					setBusyAction("dismiss");
					setResult(null);
					try {
						const data = await request(`${API}/dismiss`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: [id] }),
						});
						if (Array.isArray(data.items)) setItems(data.items);
						else setItems((previous) => previous.filter((item) => item.id !== id));
						setPinnedId((current) => (current === id ? null : current));
					} catch (cause) {
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						setBusyAction(null);
					}
				},
				[busy, t],
			);

			const openSession = React.useCallback((sessionId, itemId) => {
				// 会话切换可能让组件重挂载，先把“面板开着 + 看的是哪条”同步写进模块状态。
				panelState.open = true;
				panelState.pinnedId = itemId ?? null;
				setPinnedId(itemId ?? null);
				let workspace = null;
				try {
					workspace = pluginCtx?.get?.("uiWorkspace") ?? null;
				} catch (cause) {
					workspace = null;
				}
				if (workspace !== null && typeof workspace.openSession === "function") {
					try {
						workspace.openSession(sessionId);
						return;
					} catch (cause) {
						/* 回退到 URL 跳转 */
					}
				}
				window.location.assign(`/?session=${encodeURIComponent(sessionId)}`);
			}, []);

			const label = t("open");
			const badge = items.length;

			return h(
				React.Fragment,
				null,
				h(
					"button",
					{
						type: "button",
						className: "dar-trigger",
						title: badge > 0 ? t("badge", { n: badge }) : label,
						"aria-label": label,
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
						: h("span", { className: "dar-trigger-label" }, label),
					badge > 0 ? h("span", { className: "dar-badge" }, badge > 99 ? "99+" : badge) : null,
				),
				showNotice
					? ReactDOM.createPortal(
							h(
								"div",
								{ className: "dar-banner", role: "status" },
								h("span", { className: "dar-banner-icon" }, ICON),
								h(
									"span",
									{ className: "dar-banner-text" },
									t("noticeText", { n: items.length }),
								),
								h(
									"button",
									{
										type: "button",
										className: "dar-banner-btn",
										onClick: () => {
											setNoticeClosed(true);
											setOpen(true);
											void load(true);
										},
									},
									t("noticeView"),
								),
								h(
									"button",
									{
										type: "button",
										className: "dar-banner-primary",
										disabled: busy,
										onClick: () => {
											setNoticeClosed(true);
											void resume(null);
										},
									},
									busy ? t("resuming") : t("noticeResume"),
								),
								h(
									"button",
									{
										type: "button",
										className: "dar-banner-close",
										title: t("noticeDismiss"),
										"aria-label": t("noticeDismiss"),
										onClick: () => {
											snoozeNoticeToday();
											setNoticeClosed(true);
										},
									},
									CLOSE_ICON,
								),
							),
							document.body,
						)
					: null,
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
								pinnedId,
								onClose: closePanel,
								onRefresh: () => load(true),
								onResume: resume,
								onOpen: openSession,
								onDismiss: dismiss,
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
						body: JSON.stringify({ sessionId }),
					});
					setState("done");
					window.dispatchEvent(new CustomEvent("dsh-auto-resume-dyb:changed"));
				} catch (cause) {
					setState("error");
				}
				window.clearTimeout(timer.current);
				timer.current = window.setTimeout(() => setState("idle"), 2500);
			};

			const label =
				state === "busy"
					? t("adding")
					: state === "done"
						? t("added")
						: state === "error"
							? t("addFailed")
							: t("addPending");

			return h(
				"div",
				{ className: "dar-tail" },
				h(
					"button",
					{
						type: "button",
						className: "dar-tail-btn",
						"data-state": state,
						disabled: state === "busy",
						onClick: add,
					},
					label,
				),
			);
		}

		function apply(ctx) {
			pluginCtx = ctx;
			console.info(`[auto-resume-dyb] client v${CLIENT_VERSION}`);

			// 先注册侧栏入口：即使后面的 turnTail 注册失败，它也不会一起消失。
			ctx.slots.inject("sidebar.footer.action", () =>
				ctx.slots.register(
					{
						name: "sidebar.footer.action",
						id: "auto-resume",
						order: 20,
						locale: NS,
					},
					AutoResumeAction,
				),
			);

			try {
				ctx.effect(() => installStyles(), "auto-resume: styles");
			} catch (error) {
				console.warn("[auto-resume-dyb] styles failed:", error);
			}

			if (ctx.locale !== undefined && typeof ctx.locale.register === "function") {
				ctx.effect(() => {
					const disposeZh = ctx.locale.register(NS, "zh", ZH);
					const disposeEn = ctx.locale.register(NS, "en", EN);
					return () => {
						disposeZh();
						disposeEn();
					};
				}, "auto-resume: dictionaries");
			}

			try {
				ctx.slots.inject("conversation.chat.turnTail", () =>
					ctx.slots.register(
						{
							name: "conversation.chat.turnTail",
							id: "auto-resume-tail",
							order: -10,
							locale: NS,
							inject: (sessionId) => ({ sessionId }),
						},
						TailAdd,
					),
				);
			} catch (error) {
				console.warn("[auto-resume-dyb] turnTail slot failed:", error);
			}
		}

		return {
			inject: ["slots", "locale"],
			apply,
			__test: {
				Row,
				Panel,
				groupPending,
				orderPending,
				tagFor,
				isDone,
				todayKey,
				noticeSnoozedToday,
				snoozeNoticeToday,
			},
		};
	},
});
