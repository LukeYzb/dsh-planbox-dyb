/**
 * dsh-planbox-dyb — 浏览器侧。
 *
 * 侧栏底部一个“计划任务”入口：列出已登记的计划任务和扫描到的“等重启后继续”会话。
 * 面板只做审核：建议 / 查看 / 忽略；底部的「恢复中断」只对异常中断项投递一句「继续」。
 * 面板浮在侧栏上方，点遮罩或 Esc 关闭。
 */
window.__ModuleLoader__.load({
	id: "dsh-planbox-dyb",
	factory(require) {
		const React = require("react");
		const ReactDOM = require("react-dom");
		const h = React.createElement;

		const NS = "planbox";
		const API = "/api/planbox";
		const POLL_MS = 60_000;
		const CLIENT_VERSION = "0.8.4-mac.2";

		const FALLBACK = {
			open: "计划任务",
			title: "计划任务",
			close: "关闭",
			refresh: "重新扫描",
			empty: "没有发现计划任务。在会话里说“重启后继续”，或点回答下方的「加入计划任务」登记。",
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
			view: "详情",
			resumeAll: "中断恢复",
			ignoreAll: "全部忽略",
			ignoreAllConfirm: "确定忽略全部 {n} 项？扫描/中断项会写入忽略记录。",
			ignoreAllOk: "确定",
			noInterrupted: "没有可恢复的异常中断项",
			turnLabel: "第 {n} 轮",
			jumping: "跳转中…",
			detailPrompt: "说明",
			detailSteps: "下一步",
			detailFiles: "文件",
			detailVerify: "验证",
			detailFailed: "上次失败",
			detailSnippet: "详情",
			turnWithSeq: "第 {n} 轮 · #{seq}",
			openedAt: "已打开第 {n} 轮对话",
			resuming: "正在继续…",
			processing: "正在处理…",
			dismiss: "忽略",
			selected: "共 {n} 项",
			done: "已继续 {ok} 个任务{extra}",
			partial: "已继续 {ok} 个，失败 {failed} 个：{first}",
			scanFailed: "扫描失败：{message}",
			loadFailed: "读取计划任务失败：{message}",
			badge: "{n} 个计划任务",
			addPending: "加入计划任务",
			adding: "正在加入…",
			added: "已加入计划任务",
			addFailed: "加入失败，重试",
			justNow: "刚刚",
			minutesAgo: "{n} 分钟前",
			hoursAgo: "{n} 小时前",
			daysAgo: "{n} 天前",
			suggest: "建议",
			fillAppendTitle: "输入框已有内容",
			fillAppendText: "是否从下一行开始填入建议？",
			fillOk: "确定",
			fillCancel: "取消",
			fillDone: "已填入建议",
			fillCopied: "无法直接填入，已复制到剪贴板",
			fillFailed: "填入失败：{message}",
		};

		const ZH = { ...FALLBACK };

		const EN = {
			open: "Plan tasks",
			title: "Plan tasks",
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
			view: "Details",
			resumeAll: "Restore interrupted",
			ignoreAll: "Ignore all",
			ignoreAllConfirm: "Ignore all {n}? Scanned and interrupted items will be hidden.",
			ignoreAllOk: "Confirm",
			noInterrupted: "No interrupted sessions to restore",
			turnLabel: "Turn {n}",
			jumping: "Jumping…",
			detailPrompt: "Prompt",
			detailSteps: "Next steps",
			detailFiles: "Files",
			detailVerify: "Verify",
			detailFailed: "Last failure",
			detailSnippet: "Details",
			turnWithSeq: "Turn {n} · #{seq}",
			openedAt: "Opened turn {n}",
			resuming: "Resuming…",
			processing: "Processing…",
			dismiss: "Dismiss",
			selected: "{n} item(s)",
			done: "Resumed {ok} task(s){extra}",
			partial: "Resumed {ok}, failed {failed}: {first}",
			scanFailed: "Scan failed: {message}",
			loadFailed: "Could not read pending tasks: {message}",
			badge: "{n} plan task(s)",
			addPending: "Add plan task",
			adding: "Adding…",
			added: "Added to pending",
			addFailed: "Add failed, retry",
			justNow: "just now",
			minutesAgo: "{n} min ago",
			hoursAgo: "{n} h ago",
			daysAgo: "{n} d ago",
			suggest: "Fill",
			fillAppendTitle: "Composer already has content",
			fillAppendText: "Append the suggestion below the existing text?",
			fillOk: "Append",
			fillCancel: "Cancel",
			fillDone: "Suggestion filled",
			fillCopied: "Copied to clipboard instead",
			fillFailed: "Fill failed: {message}",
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
			".dpb-trigger{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;min-width:30px;margin-left:auto;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:12px;cursor:pointer;transition:background .12s,color .12s;flex:none}",
			".dpb-trigger:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-trigger:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:1px}",
			'.dpb-trigger[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}',
			".dpb-trigger-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:96px}",
			".dpb-tail{display:flex;align-items:center;gap:10px;margin:6px 0 2px;font-size:12px;opacity:.85}",
			".dpb-tail-btn{font-size:12px;padding:2px 8px;border-radius:6px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font:inherit;cursor:pointer;transition:background .12s}",
			".dpb-tail-btn:hover:not(:disabled){background:rgba(128,128,128,.12)}",
			".dpb-tail-btn:disabled{opacity:.6;cursor:default}",
			".dpb-tail-btn[data-state=\"done\"]{color:#8fd18f;border-color:rgba(143,209,143,.5)}",
			".dpb-tail-btn[data-state=\"error\"]{color:#ff9a9d;border-color:rgba(255,154,157,.5)}",
			".dpb-badge{position:absolute;top:-4px;right:-4px;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:#e5484d;color:#fff;font-size:10px;line-height:15px;text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1,#1e1e1f)}",
			".dpb-backdrop{position:fixed;inset:0;background:transparent;z-index:79}",
			".dpb-toast{position:fixed;left:12px;bottom:100px;z-index:81;padding:7px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,#1e1e1f);border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.12));box-shadow:0 8px 24px rgba(0,0,0,.35);font-size:12px;color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-toast.ok{color:#8fd18f}",
			".dpb-toast.bad{color:#ff9a9d}",
			".dpb-modal-backdrop{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)}",
			".dpb-modal{width:min(360px,calc(100vw - 40px));padding:16px 18px 12px;border-radius:12px;background:var(--dsw-alias-bg-layer-1,#1e1e1f);border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.14));box-shadow:0 18px 46px rgba(0,0,0,.5);color:var(--dsw-alias-label-primary,#e8eaed);font-size:13px;box-sizing:border-box}",
			".dpb-modal-title{font-weight:600;margin-bottom:6px}",
			".dpb-modal-text{font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary,#b6bac0);margin-bottom:14px}",
			".dpb-modal-actions{display:flex;justify-content:flex-end;gap:8px}",
			".dpb-modal-btn{height:28px;padding:0 14px;border:1px solid rgba(128,128,128,.4);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}",
			".dpb-modal-btn:hover{background:rgba(128,128,128,.14)}",
			".dpb-modal-btn.primary{border-color:transparent;background:var(--dsw-alias-state-business-primary,#4c8dff);color:#fff;font-weight:600}",
			".dpb-modal-btn.primary:hover{filter:brightness(1.08)}",
			".dpb-panel{position:fixed;left:12px;bottom:calc(62px + env(safe-area-inset-bottom,0px));z-index:80;display:flex;flex-direction:column;width:min(420px,calc(100vw - 24px));max-height:min(70vh,560px);max-height:min(70dvh,560px);box-sizing:border-box;background:var(--dsw-alias-bg-layer-1,#1e1e1f);border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.12));border-radius:var(--dsw-radius-lg,14px);box-shadow:var(--dsw-elevation-panel,0 16px 40px rgba(0,0,0,.4));color:var(--dsw-alias-label-primary,#e8eaed);font-size:13px;font-family:inherit;overflow:hidden}",
			".dpb-panel *{box-sizing:border-box}",
			"@media (prefers-reduced-motion:no-preference){.dpb-panel{animation:dpb-in .14s ease-out}}",
			"@keyframes dpb-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
			".dpb-head{display:flex;align-items:center;gap:8px;padding:10px 10px 9px 12px;border-bottom:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.1));flex:none}",
			".dpb-head-icon{display:inline-flex;align-items:center;color:var(--dsw-alias-label-tertiary,#8b8f95);flex:none}",
			".dpb-head-title{font-weight:600;font-size:13px;flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-count{flex:none;min-width:20px;height:18px;padding:0 5px;border-radius:9px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac0);font-size:11px;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}",
			".dpb-iconbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:pointer}",
			".dpb-iconbtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-iconbtn:disabled{opacity:.4;cursor:default}",
			".dpb-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:6px}",
			".dpb-hint{padding:22px 12px;font-size:12px;line-height:19px;color:var(--dsw-alias-label-tertiary,#8b8f95);text-align:center}",
			".dpb-error{margin:6px 6px 0;padding:7px 9px;border-radius:8px;background:rgba(229,72,77,.14);color:#ff9a9d;font-size:12px;line-height:18px;word-break:break-word}",
			".dpb-row{display:flex;align-items:flex-start;gap:8px;padding:8px;border-radius:9px;cursor:pointer}",
			".dpb-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.05))}",
			"@media (pointer:coarse){.dpb-trigger{height:34px;min-width:34px;padding:0 10px}.dpb-mini{height:30px;padding:0 10px;font-size:12px}.dpb-tail-btn{padding:5px 12px;font-size:12.5px}}",
			".dpb-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:-2px}",
			".dpb-row[data-pinned=\"true\"]{background:rgba(76,141,255,.10);box-shadow:inset 0 0 0 1px rgba(76,141,255,.35)}",
			".dpb-row-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}",
			".dpb-row-head{display:flex;align-items:center;gap:6px;min-width:0}",
			".dpb-title{font-weight:600;font-size:12.5px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}",
			".dpb-tag{flex:none;padding:0 5px;border-radius:5px;font-size:10px;line-height:15px}",
			".dpb-tag.queue{background:rgba(76,141,255,.18);color:#9dbcff}",
			".dpb-tag.abnormal{background:rgba(229,72,77,.16);color:#ff9a9d}",
			".dpb-tag.scan{background:rgba(255,196,0,.16);color:#e7c063}",
			".dpb-section{padding:9px 9px 3px;font-size:10.5px;line-height:15px;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary,#8b8f95)}",
			".dpb-section-pinned{color:var(--dsw-alias-state-business-primary,#4c8dff);font-weight:600}",
			".dpb-section-abnormal{color:#ff9a9d}",
			".dpb-next{font-size:11px;line-height:16px;color:#9dbcff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-snippet{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bac0);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}",
			".dpb-meta{display:flex;align-items:center;gap:5px;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8b8f95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-dot{opacity:.6}",
			".dpb-group{padding:10px 9px 3px;font-size:11px;line-height:16px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#b6bac0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-jumping{margin-left:6px;font-size:10px;color:var(--dsw-alias-state-business-primary,#4c8dff)}",
			".dpb-detail{margin-top:6px;padding:7px 8px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.05));display:flex;flex-direction:column;gap:5px}",
			".dpb-detail-line{display:flex;gap:6px;font-size:11.5px;line-height:17px}",
			".dpb-detail-label{flex:none;color:var(--dsw-alias-label-tertiary,#8b8f95)}",
			".dpb-detail-value{flex:1 1 auto;min-width:0;color:var(--dsw-alias-label-secondary,#b6bac0);white-space:pre-wrap;overflow-wrap:anywhere}",
			".dpb-anchor{margin-left:6px;padding:0 5px;border-radius:5px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac0);font-size:10px;line-height:15px}",
			".dpb-row-actions{flex:none;display:flex;align-items:center;gap:2px}",
			".dpb-mini{padding:0 7px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:11px;cursor:pointer}",
			".dpb-mini:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.09));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-mini:disabled{opacity:.45;cursor:default}",
			".dpb-foot{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-top:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.1));background:var(--dsw-specific-menu,rgba(255,255,255,.02))}",
			".dpb-summary{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-foot-actions{display:flex;align-items:center;gap:6px;flex:none}",
			".dpb-secondary{flex:none;height:28px;padding:0 12px;border:1px solid rgba(128,128,128,.4);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}",
			".dpb-secondary:hover:not(:disabled){background:rgba(128,128,128,.14)}",
			".dpb-secondary:disabled{opacity:.5;cursor:default}",
			".dpb-confirm{flex:none;display:flex;align-items:center;gap:8px;padding:8px 10px;border-top:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.1));background:rgba(229,72,77,.12);font-size:11.5px}",
			".dpb-confirm-text{flex:1 1 auto;min-width:0;color:#ff9a9d}",
			".dpb-mini.danger{color:#ff9a9d}",
			".dpb-primary{flex:none;height:28px;padding:0 14px;border:0;border-radius:8px;background:var(--dsw-alias-state-business-primary,#4c8dff);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}",
			".dpb-primary:hover:not(:disabled){filter:brightness(1.08)}",
			".dpb-primary:disabled{opacity:.5;cursor:default}",
			".dpb-result{padding:6px 12px;border-bottom:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.08));font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bac0);word-break:break-word}",
			".dpb-result.ok{color:#8fd18f}",
			".dpb-result.bad{color:#ff9a9d}",
		].join("\n");

		function installStyles() {
			const previous = document.querySelector('style[data-plugin="dsh-planbox-dyb"]');
			if (previous !== null) previous.remove();
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-planbox-dyb";
			tag.textContent = STYLE_TEXT;
			document.head.appendChild(tag);
			return () => {
				if (tag.parentNode !== null) tag.parentNode.removeChild(tag);
			};
		}

		// 最近从计划任务点开过的会话，面板据此优先排序。
		const recentSessions = [];

		function rememberSession(sessionId) {
			const index = recentSessions.indexOf(sessionId);
			if (index !== -1) recentSessions.splice(index, 1);
			recentSessions.unshift(sessionId);
		}

		function turnLabels(turn) {
			return [
				`跳转到第 ${turn} 轮`,
				`加载并跳转到第 ${turn} 轮`,
				`Jump to turn ${turn}`,
				`Load and jump to turn ${turn}`,
			];
		}

		function findTurnButton(turn) {
			if (typeof document === "undefined") return null;
			for (const label of turnLabels(turn)) {
				const element = document.querySelector(`button[aria-label="${label}"]`);
				if (element !== null) return element;
			}
			return null;
		}

		/** 兜底：从目标回合尾部回溯到本回合第一个节点并滚动过去。 */
		function scrollToTurnStart(turn) {
			if (typeof document === "undefined") return false;
			const tails = [...document.querySelectorAll("[data-turn-tail]")];
			const tail = tails.find((element) => element.getAttribute("data-turn-tail") === String(turn));
			if (tail === undefined) return false;
			let first = tail;
			while (
				first.previousElementSibling !== null &&
				!first.previousElementSibling.hasAttribute("data-turn-tail")
			) {
				first = first.previousElementSibling;
			}
			first.scrollIntoView({ block: "start", behavior: "smooth" });
			return true;
		}

		/** 定位到某一回合：优先点 DSH 自带的轮次导航按钮，最多重试约 2.4 秒。 */
		async function jumpToTurn(turn, done) {
			const deadline = Date.now() + 2400;
			try {
				while (Date.now() < deadline) {
					const button = findTurnButton(turn);
					if (button !== null) {
						button.click();
						return;
					}
					const nav = document.querySelector('nav[aria-label="轮次导航"]')
						?? document.querySelector('nav[aria-label="Turn navigation"]');
					if (nav !== null) {
						nav.scrollTop = nav.scrollHeight;
						nav.scrollTop = 0;
					}
					if (scrollToTurnStart(turn)) return;
					await new Promise((resolve) => window.setTimeout(resolve, 120));
				}
				scrollToTurnStart(turn);
			} catch (cause) {
				/* 定位失败不影响跳转 */
			} finally {
				if (typeof done === "function") done();
			}
		}

		let pluginCtx = null;

		/** 从插件上下文取一个客户端服务；取不到返回 null（不抛）。 */
		function clientService(name) {
			if (pluginCtx === null) return null;
			try {
				const found = typeof pluginCtx.get === "function" ? pluginCtx.get(name) : undefined;
				return found ?? pluginCtx[name] ?? null;
			} catch (cause) {
				return null;
			}
		}

		function sessionBindingOf(sessionId) {
			const sessions = clientService("sessions");
			if (!sessions || typeof sessions.binding !== "function") return null;
			try {
				return sessions.binding(sessionId) ?? null;
			} catch (cause) {
				return null;
			}
		}

		/** 会话切换后 binding 才会出现，轮询等一小会儿。 */
		function waitForValue(check, timeoutMs = 1500) {
			return new Promise((resolve) => {
				const started = Date.now();
				const tick = () => {
					let value = null;
					try {
						value = check();
					} catch (cause) {
						value = null;
					}
					if (value !== null && value !== undefined) resolve(value);
					else if (Date.now() - started > timeoutMs) resolve(null);
					else window.setTimeout(tick, 50);
				};
				tick();
			});
		}
		// 会话切换可能导致组件的宿主重新挂载；把面板开关和置顶项记在模块级，避免“查看”后面板消失。
		const panelState = { open: false, pinnedId: null };

		function tagFor(item) {
			if (item.source === "abnormal") return { key: "abnormalTag", className: "abnormal" };
			if (item.source === "queue" && item.origin !== "model") {
				return { key: "queueTag", className: "queue" };
			}
			return { key: "scanTag", className: "scan" };
		}

		/** 条目的对话锚点文案：「第 N 轮 · #seq」。 */
		function anchorLabel(item, t) {
			const anchor = item && item.anchor;
			if (!anchor || !anchor.turn) return "";
			return anchor.seq
				? t("turnWithSeq", { n: anchor.turn, seq: anchor.seq })
				: t("turnLabel", { n: anchor.turn });
		}

		/** 结构化快照的第一条下一步 + 完整悬停内容。 */
		function nextStep(item) {
			const snapshot = item && item.snapshot;
			if (!snapshot || !Array.isArray(snapshot.nextSteps) || snapshot.nextSteps.length === 0) {
				return null;
			}
			const more = snapshot.nextSteps.length - 1;
			const files =
				Array.isArray(snapshot.filesTouched) && snapshot.filesTouched.length > 0
					? `\n文件：${snapshot.filesTouched.join('、')}`
					: '';
			const verify = snapshot.verifyCommand ? `\n验证：${snapshot.verifyCommand}` : '';
			const failed = snapshot.lastFailedCommand ? `\n上次失败：${snapshot.lastFailedCommand}` : '';
			return {
				text: `下一步：${snapshot.nextSteps[0]}${more > 0 ? `（+${more}）` : ''}`,
				full: snapshot.nextSteps.map((step, index) => `${index + 1}. ${step}`).join('\n') + files + verify + failed,
			};
		}

		/** 会话分组：最近点开过的会话优先，其余按最近任务更新时间。 */
		function groupBySession(items, recentSessions) {
			const groups = new Map();
			for (const item of items) {
				const key = item.sessionId;
				if (!groups.has(key)) groups.set(key, { sessionId: key, title: item.title, items: [] });
				groups.get(key).items.push(item);
			}
			const list = [...groups.values()];
			for (const group of list) {
				group.items.sort(
					(left, right) =>
						Number(left.turn ?? 0) - Number(right.turn ?? 0) ||
						Number(left.updatedAt ?? 0) - Number(right.updatedAt ?? 0),
				);
			}
			const recentIndex = (sessionId) => {
				const index = recentSessions.indexOf(sessionId);
				return index === -1 ? Number.MAX_SAFE_INTEGER : index;
			};
			list.sort((left, right) => {
				const byRecent = recentIndex(left.sessionId) - recentIndex(right.sessionId);
				if (byRecent !== 0) return byRecent;
				const leftAt = Math.max(...left.items.map((item) => Number(item.updatedAt ?? 0)));
				const rightAt = Math.max(...right.items.map((item) => Number(item.updatedAt ?? 0)));
				return rightAt - leftAt;
			});
			return list;
		}

		/** 行内展开的完整信息。 */
		function detailLines(item, t) {
			const snapshot = item.snapshot ?? null;
			const lines = [];
			if (typeof item.prompt === "string" && item.prompt !== "") {
				lines.push({ key: "prompt", label: t("detailPrompt"), value: item.prompt });
			}
			if (snapshot && Array.isArray(snapshot.nextSteps) && snapshot.nextSteps.length > 0) {
				lines.push({
					key: "steps",
					label: t("detailSteps"),
					value: snapshot.nextSteps.map((step, index) => `${index + 1}. ${step}`).join("\n"),
				});
			}
			if (snapshot && Array.isArray(snapshot.filesTouched) && snapshot.filesTouched.length > 0) {
				lines.push({ key: "files", label: t("detailFiles"), value: snapshot.filesTouched.join("、") });
			}
			if (snapshot && snapshot.verifyCommand) {
				lines.push({ key: "verify", label: t("detailVerify"), value: snapshot.verifyCommand });
			}
			if (snapshot && snapshot.lastFailedCommand) {
				lines.push({ key: "failed", label: t("detailFailed"), value: snapshot.lastFailedCommand });
			}
			if (lines.length === 0) {
				lines.push({ key: "snippet", label: t("detailSnippet"), value: item.snippet ?? "" });
			}
			return lines;
		}

		function Row(props) {
			const { item, t, busy, expanded, jumping, onOpen, onDismiss, onSuggest, onToggleDetail } = props;
			const queue = item.source === "queue";
			const tag = tagFor(item);
			const detail = queue ? item.snippet || item.prompt : item.snippet;
			const open = () => onOpen(item.sessionId, item.id);
			const next = nextStep(item);
			const toggleDetail = (event) => {
				if (event) event.stopPropagation();
				if (typeof onToggleDetail === "function") onToggleDetail(item.id);
			};
			return h(
				"div",
				{
					className: "dpb-row",
					"data-expanded": expanded ? "true" : undefined,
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
					{ className: "dpb-row-main" },
					h(
						"div",
						{ className: "dpb-row-head" },
						h("span", { className: "dpb-title" }, item.title),
						h("span", { className: "dpb-tag " + tag.className }, t(tag.key)),
						jumping ? h("span", { className: "dpb-jumping" }, t("jumping")) : null,
					),
					detail ? h("div", { className: "dpb-snippet" }, detail) : null,
					next ? h("div", { className: "dpb-next", title: next.full }, next.text) : null,
					h(
						"div",
						{ className: "dpb-meta" },
						h("span", null, ago(t, item.updatedAt)),
						anchorLabel(item, t) !== ""
							? h("span", { className: "dpb-anchor" }, anchorLabel(item, t))
							: null,
						item.running ? h("span", { className: "dpb-dot" }, "·") : null,
						item.running ? h("span", null, t("running")) : null,
					),
					expanded
						? h(
								"div",
								{ className: "dpb-detail", onClick: (event) => event.stopPropagation() },
								detailLines(item, t).map((line) =>
									h(
										"div",
										{ className: "dpb-detail-line", key: line.key },
										h("span", { className: "dpb-detail-label" }, line.label),
										h("span", { className: "dpb-detail-value" }, line.value),
									),
								),
							)
						: null,
				),
				h(
					"div",
					{ className: "dpb-row-actions" },
					h(
						"button",
						{
							type: "button",
							className: "dpb-mini",
							disabled: busy,
							title: t("suggest"),
							"aria-label": t("suggest"),
							onClick: (event) => {
								event.stopPropagation();
								if (typeof onSuggest === "function") onSuggest(item);
							},
						},
						t("suggest"),
					),
					h(
						"button",
						{
							type: "button",
							className: "dpb-mini",
							"aria-expanded": expanded ? "true" : "false",
							title: t("view"),
							"aria-label": t("view"),
							onClick: toggleDetail,
						},
						t("view"),
					),
					h(
						"button",
						{
							type: "button",
							className: "dpb-mini",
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

		/** 「中断恢复」只处理异常中断项。 */
		function restorableItems(items) {
			return items.filter((item) => item.source === "abnormal");
		}

		function Panel(props) {
			const {
				t,
				items,
				loading,
				busy,
				busyAction,
				error,
				result,
				recentSessions,
				jumpingId,
				expandedId,
				onClose,
				onRefresh,
				onResume,
				onOpen,
				onDismiss,
				onSuggest,
				onDismissAll,
				onToggleDetail,
			} = props;
			const [confirmDismiss, setConfirmDismiss] = React.useState(false);
			// 「中断恢复」只处理异常中断项，其余任务由用户自己审核。
			const interrupted = restorableItems(items);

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
				body = h("div", { className: "dpb-hint" }, t("hint"));
			} else if (items.length === 0) {
				body = h("div", { className: "dpb-hint" }, t("empty"));
			} else {
				// 按会话分组：同一会话内手动、发现、中断混排，按回合由旧到新。
				const groups = groupBySession(items, recentSessions ?? []);
				const nodes = [];
				for (const group of groups) {
					nodes.push(
						h("div", { className: "dpb-group", key: "group-" + group.sessionId }, group.title),
					);
					for (const item of group.items) {
						nodes.push(
							h(Row, {
								key: item.id,
								item,
								t,
								busy,
								expanded: expandedId === item.id,
								jumping: jumpingId === item.id,
								onOpen,
								onDismiss,
								onSuggest,
								onToggleDetail,
							}),
						);
					}
				}
				body = nodes;
			}

			return h(
				React.Fragment,
				null,
				h("div", { className: "dpb-backdrop", onClick: onClose }),
				h(
					"div",
					{
						className: "dpb-panel",
						role: "dialog",
						onClick: () => {
							if (confirmDismiss) setConfirmDismiss(false);
						},
						"aria-modal": "false",
						"aria-label": t("title"),
					},
					h(
						"div",
						{ className: "dpb-head" },
						h("span", { className: "dpb-head-icon" }, ICON),
						h("span", { className: "dpb-head-title" }, t("title")),
						h("span", { className: "dpb-count" }, items.length),
						h(
							"button",
							{
								type: "button",
								className: "dpb-iconbtn",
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
								className: "dpb-iconbtn",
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
								{ className: "dpb-result " + (result.bad ? "bad" : "ok") },
								result.text,
							),
					error === null ? null : h("div", { className: "dpb-error" }, error),
					h("div", { className: "dpb-body" }, body),
					confirmDismiss
						? h(
								"div",
								{ className: "dpb-confirm" },
								h("span", { className: "dpb-confirm-text" }, t("ignoreAllConfirm", { n: items.length })),
								h(
									"button",
									{
										type: "button",
										className: "dpb-mini",
										onClick: () => setConfirmDismiss(false),
									},
									t("fillCancel"),
								),
								h(
									"button",
									{
										type: "button",
										className: "dpb-mini danger",
										onClick: () => {
											setConfirmDismiss(false);
											onDismissAll(items.map((item) => item.id));
										},
									},
									t("ignoreAllOk"),
								),
							)
						: null,
					h(
						"div",
						{ className: "dpb-foot" },
						h("span", { className: "dpb-summary" }, t("selected", { n: items.length })),
						h(
							"div",
							{ className: "dpb-foot-actions" },
							h(
								"button",
								{
									type: "button",
									className: "dpb-secondary",
									disabled: busy || items.length === 0,
									onClick: () => setConfirmDismiss(true),
								},
								t("ignoreAll"),
							),
							h(
								"button",
								{
									type: "button",
									className: "dpb-primary",
									disabled: busy || interrupted.length === 0,
									title: interrupted.length === 0 ? t("noInterrupted") : undefined,
									onClick: () => onResume(interrupted.map((item) => item.id)),
								},
								busy
									? t(busyAction === "dismiss" ? "processing" : "resuming")
									: `${t("resumeAll")}${interrupted.length === 0 ? "" : `（${interrupted.length}）`}`,
							),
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
			const [expandedId, setExpandedId] = React.useState(null);
			const [jumpingId, setJumpingId] = React.useState(null);
			// 「建议」：pendingFill 非空时弹确认框。
			const [pendingFill, setPendingFill] = React.useState(null);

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

			const loadSeq = React.useRef(0);

			/**
			 * 拉取列表。`silent` 时不动 loading 骨架，用于后台刷新。
			 * 过期响应按代际丢弃，避免旧结果回填列表和数字。
			 */
			const load = React.useCallback(
				async (refresh, silent) => {
					if (muted.current) return;
					const seq = loadSeq.current + 1;
					loadSeq.current = seq;
					if (!silent) setLoading(true);
					try {
						const data = await request(`${API}/pending${refresh ? "?refresh=1" : ""}`);
						if (seq !== loadSeq.current) return;
						setItems(Array.isArray(data.items) ? data.items : []);
						setError(data.scanError ? t("scanFailed", { message: data.scanError }) : null);
					} catch (cause) {
						if (seq !== loadSeq.current) return;
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						if (!silent && seq === loadSeq.current) setLoading(false);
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
				window.addEventListener("dsh-planbox-dyb:changed", onChanged);
				const timer = window.setInterval(() => {
					if (!open) void load(false);
				}, POLL_MS);
				return () => {
					muted.current = true;
					window.clearInterval(timer);
					window.removeEventListener("dsh-planbox-dyb:changed", onChanged);
				};
			}, [load, open]);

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
						// 成功的记录宿主已删除/忽略，客户端同步移除。
						const failedIds = new Set(failed.map((item) => item.id));
						const done = new Set(wanted.filter((id) => !failedIds.has(id)));
						setItems((previous) => previous.filter((item) => !done.has(item.id)));
						setPinnedId((current) => (current !== null && done.has(current) ? null : current));
					} catch (cause) {
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						setBusyAction(null);
					}
				},
				[busy, t],
			);

			/** 单条忽略：先本地移除，再后台确认；失败恢复原列表。 */
			const dismiss = React.useCallback(
				async (id) => {
					if (busy) return;
					const snapshot = items;
					setBusyAction("dismiss");
					setResult(null);
					setItems((previous) => previous.filter((item) => item.id !== id));
					setPinnedId((current) => (current === id ? null : current));
					try {
						await request(`${API}/dismiss`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: [id] }),
						});
					} catch (cause) {
						setItems(snapshot);
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						setBusyAction(null);
					}
				},
				[busy, items, t],
			);

			/** 全部忽略：先清空列表，再一次性请求；失败恢复。 */
			const dismissAll = React.useCallback(
				async (ids) => {
					if (busy) return;
					const wanted = Array.isArray(ids) ? ids : [];
					if (wanted.length === 0) return;
					const snapshot = items;
					setBusyAction("dismiss");
					setResult(null);
					setItems([]);
					setPinnedId(null);
					try {
						await request(`${API}/dismiss`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ ids: wanted }),
						});
					} catch (cause) {
						setItems(snapshot);
						setError(t("loadFailed", { message: String(cause?.message ?? cause) }));
					} finally {
						setBusyAction(null);
					}
				},
				[busy, items, t],
			);

			const openSession = React.useCallback(
				(sessionId, itemId) => {
					const target = items.find((entry) => entry.id === itemId) ?? null;
					const turn = Number(target?.anchor?.turn ?? 0);
					// 会话切换可能让组件重挂载，先把“面板开着 + 看的是哪条”同步写进模块状态。
					panelState.open = true;
					panelState.pinnedId = itemId ?? null;
					setPinnedId(itemId ?? null);
					rememberSession(sessionId);

					let workspace = null;
					try {
						workspace = pluginCtx?.get?.("uiWorkspace") ?? null;
					} catch (cause) {
						workspace = null;
					}
					if (workspace !== null && typeof workspace.openSession === "function") {
						try {
							workspace.openSession(sessionId);
						} catch (cause) {
							window.location.assign(`/?session=${encodeURIComponent(sessionId)}`);
							return;
						}
					} else {
						window.location.assign(`/?session=${encodeURIComponent(sessionId)}`);
						return;
					}
					if (turn > 0) {
						setJumpingId(itemId ?? null);
						void jumpToTurn(turn, () => setJumpingId(null));
					}
				},
				[items],
			);

			const copySuggestion = React.useCallback(
				async (text) => {
					try {
						await navigator.clipboard.writeText(text);
					} catch (cause) {
						setError(t("fillFailed", { message: String(cause?.message ?? cause) }));
					}
				},
				[t],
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
						if (first === "applied") return;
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

			const confirmFill = React.useCallback(() => {
				const pending = pendingFill;
				setPendingFill(null);
				if (pending === null) return;
				try {
					pending.apply();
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
						"aria-label": label,
						"aria-haspopup": "dialog",
						"aria-expanded": open,
						"data-active": open ? "true" : "false",
						onClick: () => {
							if (open) closePanel();
							else {
								setOpen(true);
								void load(false);
								window.setTimeout(() => {
									void load(false, true);
								}, 1200);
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
								pinnedId,
								onClose: closePanel,
								onRefresh: () => load(true),
								onOpen: openSession,
								onDismiss: dismiss,
								recentSessions,
								jumpingId,
								expandedId,
								onToggleDetail: (id) => setExpandedId((current) => (current === id ? null : id)),
								onSuggest: suggest,
								onResume: restore,
								onDismissAll: dismissAll,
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
						body: JSON.stringify({
							sessionId,
							turn: typeof props.turn === "number" ? props.turn : undefined,
							seq: typeof props.seq === "number" ? props.seq : undefined,
						}),
					});
					setState("done");
					window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:changed"));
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
				{ className: "dpb-tail" },
				h(
					"button",
					{
						type: "button",
						className: "dpb-tail-btn",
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
			console.info(`[planbox-dyb] client v${CLIENT_VERSION}`);

			// 先注册侧栏入口：即使后面的 turnTail 注册失败，它也不会一起消失。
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
		}

		return {
			inject: ["slots", "locale"],
			apply,
			__test: {
				AutoResumeAction,
				anchorLabel,
				Row,
				Panel,
				groupBySession,
				detailLines,
				turnLabels,
				tagFor,
				restorableItems,
				nextStep,
			},
		};
	},
});
