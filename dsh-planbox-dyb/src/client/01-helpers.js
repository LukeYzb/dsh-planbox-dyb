// 片段：01-helpers（由 scripts/build-client.mjs 拼接为 client.js，勿直接改产物）
/**
 * dsh-planbox-dyb — 浏览器侧。
 *
 * 侧栏底部一个“计划任务”入口：列出已登记的计划任务和扫描到的“等重启后继续”会话。
 * 面板只做审核：建议 / 查看 / 忽略；底部的「中断恢复」只对异常中断项投递一句「修复中断异常然后继续」（附英文）。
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
		const CLIENT_VERSION = "0.9.7";

		const FALLBACK = {
			open: "计划箱",
			title: "计划箱",
			close: "关闭",
			refresh: "重新扫描",
			settings: "设置",
			settingsTitle: "关键词设置",
			keywords: "纳入词",
			excludeKeywords: "排除词",
			keywordsHint: "每行一个正则；命中任一即登记「发现」；留空 = 不启用。",
			chatNoticeLabel: "在对话里发送倒计时/重启中提示",
			chatNoticeHint: "关闭后不发会话消息（省模型回合）；倒计时开始时改为弹出判断卡片（否 / 是）。",
			excludeHint: "每行一个正则；命中任一则不登记；留空 = 不排除；无效正则会提示。",
			settingsLoadFailed: "读取关键词失败：{message}",
			settingsSaveFailed: "保存关键词失败：{message}",
			invalidRegex: "正则无效：{pattern}",
			unsafeRegex: "这条正则会引发灾难性回溯，已拒绝：{pattern}",
			autoResume: "自动继续",
			autoRestartLabel: "自动重启",
			autoRestartDecrease: "减少自动重启次数",
			autoRestartIncrease: "增加自动重启次数",
			autoResumeHint: "打开后：真人回合结束后，若有「发现」任务则自动重启并续跑（手动/中断项不触发）",
			autoResumeConfirmTitle: "开启自动继续？",
			autoResumeConfirm:
				"开启后会唤醒会话，可能产生模型调用和费用；真人回合结束后，若有「发现」任务则自动重启并续跑（手动登记与「中断」项不触发）。",
			autoResumeConfirmOk: "开启",
			autoResumeConfirmCancel: "取消",
			autoRestarting: "已请求重启，正在重启…",
			countdownApprovalHeader: "等待审批",
			countdownApprovalTitle: "将在 {seconds} 秒后自动重启 DSH（{count} 条待续任务）。现在立即重启吗？",
			countdownDelayedTitle: "倒计时已到点，会在当前回合结束后自动重启 DSH（{count} 条待续任务）。现在立即重启吗？",
			countdownYes: "是",
			countdownNo: "否",
			countdownCanceling: "取消中…",
			countdownRestarting: "重启中…",
			countdownActionFailed: "操作失败：{message}",
			autoRestartBridgeFailed: "Desktop 拒绝了这次重启，请手动退出并重新打开 DSH。",
			autoResumeFailed: "切换自动继续失败：{message}",
			autoConflict: "检测到其他续跑插件（{plugins}），自动继续已停用，避免重复续跑",
			autoFailureHint: "自动续跑失败：{message}。请手动处理，确认后不再自动重试。",
			autoRestartDone: "上次自动重启：{time}，已完成，续跑 {resumed} 条",
			autoRestartFailed: "上次自动重启：{time}，异常：{message}",
			autoFailureAck: "确认",
			save: "保存",
			saved: "已保存",
			resetKeywords: "恢复默认",
			back: "返回",
			empty: "没有发现计划任务。在会话里说“重启后继续”，或点回答下方的「加入计划箱」登记。",
			hint: "扫描会话中…",
			queueTag: "手动",
			scanTag: "发现",
			abnormalTag: "中断",
			registeredSection: "手动（{n}）",
			abnormalSection: "中断（{n}）",
			pinnedSection: "当前详情",
			scannedSection: "发现（{n}）",
			sessionCount: "{n} 条",
			running: "运行中",
			anchorTurn: "第 {turn} 轮",
			anchorTurnSeq: "第 {turn} 轮 · #{seq}",
			resumeAllCount: "中断恢复（{count}）",
			resumeConfirmTitle: "恢复全部中断任务？",
			resumeConfirmText: "将向 {n} 个中断会话投递“修复中断异常然后继续 / Fix the interruption and continue.”，可能产生模型调用费用。",
			resumeConfirmCancel: "取消",
			resumeConfirmOk: "全部恢复",
			resumePendingNotice: "恢复消息已发送，正在等待本轮结果；异常中断项未正常完成时会重新出现。",
			fillCopied: "已复制续跑建议，粘贴到输入框即可",
			defaultPrefix: "默认：{value}",
			defaultKeywords: "留空 = 不启用「发现」",
			defaultExclude: "留空 = 不排除",
			snapshotNextStep: "下一步：{step}{more}",
			snapshotMore: "（+{count}）",
			snapshotFiles: "文件：{list}",
			snapshotVerify: "验证：{command}",
			snapshotFailed: "上次失败：{command}",
			detailFiles: "涉及文件：\n{list}",
			anchorSeq: "消息 #{seq}",
			jumping: "跳转中",
			missing: "缺失",
			turnCheckUnavailable: "无法预检回合，按原锚点打开",
			resume: "继续",
			view: "详情",
			detailEmpty: "无更多详情",
			noteLabel: "任务备注（点击可编辑，失焦保存）",
			notePlaceholder: "点击填写备注…",
			resumeAll: "中断恢复",
			undo: "撤回忽略",
			undoing: "撤回中",
			undoFailed: "撤回失败：{message}",
			nothingToUndo: "没有可撤回的忽略操作",
			ignoreAll: "全部忽略",
			ignoreAllConfirm: "确定忽略全部 {n} 项？扫描/中断项会写入忽略记录。",
			ignoreAllOk: "确定",
			noInterrupted: "没有可恢复的异常中断项",
			resuming: "正在继续…",
			processing: "正在处理…",
			dismiss: "忽略",
			selected: "共 {n} 项",
			done: "已继续 {ok} 个任务{extra}",
			partial: "已继续 {ok} 个，失败 {failed} 个：{first}",
			scanFailed: "扫描失败：{message}",
			loadFailed: "读取计划任务失败：{message}",
			badge: "{n} 个计划任务",
			addPending: "加入计划箱",
			adding: "正在加入…",
			added: "已加入计划箱",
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
			fillFailed: "填入失败：{message}",
		};

		const ZH = { ...FALLBACK };

		const EN = {
			open: "PlanBox",
			title: "PlanBox",
			close: "Close",
			refresh: "Rescan",
			settings: "Settings",
			settingsTitle: "Keyword settings",
			keywords: "Include words",
			excludeKeywords: "Exclude words",
			keywordsHint: "One regular expression per line; any match adds a “Found” task; empty = disabled.",
			chatNoticeLabel: "Send countdown / restarting notices in chat",
			chatNoticeHint: "Off: no chat messages (saves model turns); a judgment card appears when the countdown starts (No / Yes).",
			excludeHint: "One regular expression per line; any match suppresses the task; empty = exclude nothing.",
			settingsLoadFailed: "Could not load keywords: {message}",
			settingsSaveFailed: "Could not save keywords: {message}",
			invalidRegex: "Invalid regular expression: {pattern}",
			unsafeRegex: "This regex can cause catastrophic backtracking: {pattern}",
			autoResume: "Auto-continue",
			autoRestartLabel: "Auto-restart",
			autoRestartDecrease: "Decrease auto-restart limit",
			autoRestartIncrease: "Increase auto-restart limit",
			autoResumeHint: "When on: after a real turn ends, found tasks trigger a DSH restart and resume (manual and interrupted items do not).",
			autoResumeConfirmTitle: "Turn on auto-continue?",
			autoResumeConfirm:
				"This wakes sessions and may incur model calls and cost. After a real turn ends, found tasks trigger a DSH restart and resume (manual and interrupted items do not trigger it).",
			autoResumeConfirmOk: "Turn on",
			autoResumeConfirmCancel: "Cancel",
			autoRestarting: "Restart requested; restarting…",
			countdownApprovalHeader: "Waiting for approval",
			countdownApprovalTitle: "DSH will restart automatically in {seconds}s ({count} pending). Restart now?",
			countdownDelayedTitle: "The countdown has ended; DSH will restart automatically after the current turn ({count} pending). Restart now?",
			countdownYes: "Yes",
			countdownNo: "No",
			countdownCanceling: "Canceling…",
			countdownRestarting: "Restarting…",
			countdownActionFailed: "Action failed: {message}",
			autoRestartBridgeFailed: "Desktop declined the restart; quit and reopen DSH manually.",
			autoResumeFailed: "Could not toggle auto-continue: {message}",
			autoConflict: "Another resume plugin is installed ({plugins}); auto-continue stays off to avoid duplicate resumes.",
			autoFailureHint: "Auto-resume failed: {message}. Please handle it manually; after you confirm, it will not retry automatically.",
			autoRestartDone: "Last auto-restart: {time}, completed, resumed {resumed} task(s)",
			autoRestartFailed: "Last auto-restart: {time}, failed: {message}",
			autoFailureAck: "Confirm",
			save: "Save",
			saved: "Saved",
			resetKeywords: "Reset defaults",
			back: "Back",
			empty:
				"No pending tasks found. Say “continue after restart” in a session, or use “Add to PlanBox” under a reply.",
			hint: "Scanning sessions…",
			queueTag: "Manual",
			scanTag: "Found",
			abnormalTag: "Interrupted",
			registeredSection: "Manual ({n})",
			abnormalSection: "Interrupted ({n})",
			pinnedSection: "Viewing",
			scannedSection: "Found ({n})",
			sessionCount: "{n} items",
			running: "Running",
			anchorTurn: "Turn {turn}",
			anchorTurnSeq: "Turn {turn} · #{seq}",
			resumeAllCount: "Restore interrupted ({count})",
			resumeConfirmTitle: "Resume interrupted tasks?",
			resumeConfirmText: "This will send “Fix the interruption and continue.” to {n} interrupted sessions and may incur model calls and cost.",
			resumeConfirmCancel: "Cancel",
			resumeConfirmOk: "Resume all",
			resumePendingNotice: "Recovery message sent; waiting for this turn's result. Interrupted items reappear if the turn does not finish normally.",
			fillCopied: "Suggestion copied — paste it into the composer",
			defaultPrefix: "Defaults: {value}",
			defaultKeywords: "Empty = no “Found” tasks",
			defaultExclude: "Empty = exclude nothing",
			snapshotNextStep: "Next step: {step}{more}",
			snapshotMore: " (+{count})",
			snapshotFiles: "Files: {list}",
			snapshotVerify: "Verify: {command}",
			snapshotFailed: "Last failure: {command}",
			detailFiles: "Files touched:\n{list}",
			anchorSeq: "Message #{seq}",
			jumping: "Jumping",
			missing: "Missing",
			turnCheckUnavailable: "Could not preflight the turn; opening the original anchor",
			resume: "Resume",
			view: "Details",
			detailEmpty: "No more details",
			noteLabel: "Task note (click to edit, saves on blur)",
			notePlaceholder: "Click to add a note…",
			resumeAll: "Restore interrupted",
			undo: "Undo ignore",
			undoing: "Undoing",
			undoFailed: "Undo failed: {message}",
			nothingToUndo: "No ignore operation to undo",
			ignoreAll: "Ignore all",
			ignoreAllConfirm: "Ignore all {n}? Scanned and interrupted items will be hidden.",
			ignoreAllOk: "Confirm",
			noInterrupted: "No interrupted sessions to restore",
			resuming: "Resuming…",
			processing: "Processing…",
			dismiss: "Dismiss",
			selected: "{n} item(s)",
			done: "Resumed {ok} task(s){extra}",
			partial: "Resumed {ok}, failed {failed}: {first}",
			scanFailed: "Scan failed: {message}",
			loadFailed: "Could not read pending tasks: {message}",
			badge: "{n} plan task(s)",
			addPending: "Add to PlanBox",
			adding: "Adding…",
			added: "Added to PlanBox",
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

		function splitKeywordLines(value) {
			return String(value ?? "")
				.split(/\r?\n/)
				.map((entry) => entry.trim())
				.filter((entry) => entry !== "");
		}

		/**
		 * 客户端预检：与宿主 isSafeRegexSource 同口径，提前挡住会灾难性回溯的写法。
		 * 安全边界仍在宿主，这里只负责早失败与本地化提示。
		 * @param {string} source - 正则源码。
		 * @returns {boolean} 是否安全。
		 */
		function isSafeRegexSource(source) {
			if (typeof source !== "string") return false;
			const value = source.trim();
			if (value === "" || value.length > 120) return false;
			if (/\\[1-9]/.test(value)) return false;
			if (/(.)[*+]\1[*+]/.test(value)) return false;
			const stack = [];
			let escaped = false;
			let inClass = false;
			for (let index = 0; index < value.length; index += 1) {
				const char = value[index];
				if (escaped) { escaped = false; continue; }
				if (char === "\\") { escaped = true; continue; }
				if (inClass) { if (char === "]") inClass = false; continue; }
				if (char === "[") { inClass = true; continue; }
				if (char === "(") {
					if (value[index + 1] === "?") index += 2;
					stack.push({ quantified: false, alt: false });
					continue;
				}
				if (char === ")") {
					const group = stack.pop() ?? { quantified: false, alt: false };
					const quantified = /^(?:[+*?]|\{\d+(?:,\d*)?\})/.test(value.slice(index + 1));
					if (quantified && (group.quantified || group.alt)) return false;
					if (stack.length > 0 && (group.quantified || quantified)) {
						stack[stack.length - 1].quantified = true;
					}
					continue;
				}
				if (char === "|") {
					if (stack.length > 0) stack[stack.length - 1].alt = true;
					continue;
				}
				if (char === "+" || char === "*" || char === "?") {
					if (stack.length > 0) stack[stack.length - 1].quantified = true;
					continue;
				}
				if (char === "{" && /^\{\d+(?:,\d*)?\}/.test(value.slice(index))) {
					if (stack.length > 0) stack[stack.length - 1].quantified = true;
					index = value.indexOf("}", index);
				}
			}
			return true;
		}

		function joinKeywordLines(value) {
			return (Array.isArray(value) ? value : [])
				// 旧数据里可能有真实换行（旧版默认词的 \n 写坏了）：还原成 \n 两字符，避免被文本框拆成两行。
				.map((entry) => String(entry ?? "").trim().replace(/\r?\n/g, "\\n"))
				.filter((entry) => entry !== "")
				.join("\n");
		}

		function resumeButtonLabel(t, busy, busyAction, count) {
			if (busy && busyAction === "resume") return t("resuming");
			// 计数用词表键，英文界面不再出现全角括号。
			return count > 0 ? t("resumeAllCount", { count }) : t("resumeAll");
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

		const GEAR_ICON = h(
			"svg",
			{ viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": true },
			h("circle", { cx: 8, cy: 8, r: 2.1, stroke: "currentColor", strokeWidth: 1.3 }),
			h("path", {
				d: "M6.8 1.9h2.4l.4 1.5 1.3.8 1.5-.4.9 2.1-1.1 1.1v1.4l1.1 1.1-.9 2.1-1.5-.4-1.3.8-.4 1.5H6.8l-.4-1.5-1.3-.8-1.5.4-.9-2.1L3.8 8V6.6L2.7 5.5l.9-2.1 1.5.4 1.3-.8.4-1.1z",
				stroke: "currentColor",
				strokeWidth: 1.1,
				strokeLinejoin: "round",
			}),
		);

		const STYLE_TEXT = [
			"body{--dpb-error:#b42318;--dpb-error-bg:rgba(180,35,24,.10);--dpb-warn:#8a5a00;--dpb-warn-bg:rgba(245,166,35,.14);--dpb-ok:#067647;--dpb-ok-bg:rgba(6,118,71,.10);--dpb-link:#1a4fd6;--dpb-tag-queue:#1a4fd6;--dpb-tag-queue-bg:rgba(26,79,214,.12);--dpb-tag-abnormal:#b42318;--dpb-tag-abnormal-bg:rgba(180,35,24,.10);--dpb-tag-scan:#8a5a00;--dpb-tag-scan-bg:rgba(138,90,0,.12);--dpb-badge:#c62828}",
			"body[data-ds-dark-theme]{--dpb-error:#ff9a9d;--dpb-error-bg:rgba(229,72,77,.14);--dpb-warn:#e8c67a;--dpb-warn-bg:rgba(245,166,35,.12);--dpb-ok:#8fd18f;--dpb-ok-bg:rgba(80,200,120,.12);--dpb-link:#9dbcff;--dpb-tag-queue:#9dbcff;--dpb-tag-queue-bg:rgba(76,141,255,.18);--dpb-tag-abnormal:#ff9a9d;--dpb-tag-abnormal-bg:rgba(229,72,77,.16);--dpb-tag-scan:#e7c063;--dpb-tag-scan-bg:rgba(255,196,0,.16);--dpb-badge:#c62828}",
			".dpb-trigger{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;min-width:30px;margin-left:auto;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:12px;cursor:pointer;transition:background .12s,color .12s;flex:none}",
			".dpb-trigger:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-trigger:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:1px}",
			'.dpb-trigger[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}',
			".dpb-trigger-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:96px}",
			".dpb-tail{display:flex;align-items:center;gap:10px;margin:6px 0 2px;font-size:12px;opacity:.85}",
			".dpb-tail-btn{font-size:12px;padding:2px 8px;border-radius:6px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font:inherit;cursor:pointer;transition:background .12s}",
			".dpb-tail-btn:hover:not(:disabled){background:rgba(128,128,128,.12)}",
			".dpb-tail-btn:disabled{opacity:.6;cursor:default}",
			".dpb-tail-btn[data-state=\"done\"]{color:var(--dpb-ok);border-color:rgba(143,209,143,.5)}",
			".dpb-tail-btn[data-state=\"error\"]{color:var(--dpb-error);border-color:rgba(255,154,157,.5)}",
			".dpb-badge{position:absolute;top:-4px;right:-4px;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:var(--dpb-badge);color:#fff;font-size:10px;line-height:15px;text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1,#1e1e1f)}",
			".dpb-backdrop{position:fixed;inset:0;background:transparent;z-index:79}",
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
			".dpb-iconbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-iconbtn:disabled{opacity:.4;cursor:default}",
			'.dpb-iconbtn[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}',
			".dpb-settings{display:flex;flex-direction:column;gap:12px;padding:6px 4px 8px}",
			".dpb-field{display:flex;flex-direction:column;gap:5px}",
			".dpb-field-label{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-field textarea{width:100%;box-sizing:border-box;padding:8px 9px;border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.16));border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.04));color:var(--dsw-alias-label-primary,#e8eaed);font:inherit;font-size:12px;line-height:18px;resize:vertical;min-height:64px}",
			".dpb-field input[type=\"text\"]{width:100%;box-sizing:border-box;padding:8px 9px;border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.16));border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.04));color:var(--dsw-alias-label-primary,#e8eaed);font:inherit;font-size:12px;line-height:18px}",
			".dpb-field input[type=\"text\"]:focus{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:0;border-color:transparent}",
			".dpb-field-hint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8b8f95)}",
			".dpb-settings-actions{display:flex;align-items:center;gap:8px;padding-top:2px}",
			".dpb-settings-actions .dpb-spacer{flex:1}",
			".dpb-save{min-width:64px}",
			".dpb-settings-ok{min-width:38px;color:var(--dpb-ok);font-size:11px;line-height:16px;white-space:nowrap}",
			".dpb-settings .dpb-error{margin:0}",
			".dpb-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:6px}",
			".dpb-hint{padding:22px 12px;font-size:12px;line-height:19px;color:var(--dsw-alias-label-tertiary,#8b8f95);text-align:center}",
			".dpb-error{margin:6px 6px 0;padding:7px 9px;border-radius:8px;background:var(--dpb-error-bg);color:var(--dpb-error);font-size:12px;line-height:18px;word-break:break-word}",
			".dpb-notice{margin:6px 6px 0;padding:7px 9px;border-radius:8px;background:var(--dpb-warn-bg);color:var(--dpb-warn);font-size:12px;line-height:18px}",
			".dpb-row{display:flex;align-items:flex-start;gap:8px;padding:8px;border-radius:9px;cursor:pointer}",
			".dpb-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.05))}",
			"@media (pointer:coarse){.dpb-trigger{height:34px;min-width:34px;padding:0 10px}.dpb-mini{height:30px;padding:0 10px;font-size:12px}.dpb-tail-btn{padding:5px 12px;font-size:12.5px}}",
			".dpb-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4c8dff);outline-offset:-2px}",
			".dpb-row[data-pinned=\"true\"]{background:rgba(76,141,255,.10);box-shadow:inset 0 0 0 1px rgba(76,141,255,.35)}",
			".dpb-row-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}",
			".dpb-row-head{display:flex;align-items:center;gap:6px;min-width:0}",
			".dpb-title{font-weight:600;font-size:12.5px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}",
			".dpb-tag{flex:none;padding:0 5px;border-radius:5px;font-size:10px;line-height:15px}",
			".dpb-tag.queue{background:var(--dpb-tag-queue-bg);color:var(--dpb-tag-queue)}",
			".dpb-tag.abnormal{background:var(--dpb-tag-abnormal-bg);color:var(--dpb-tag-abnormal)}",
			".dpb-tag.scan{background:var(--dpb-tag-scan-bg);color:var(--dpb-tag-scan)}",
			".dpb-jumping{flex:none;display:inline-flex;align-items:center;gap:3px;font-size:10px;line-height:15px;color:var(--dsw-alias-state-business-primary,#4c8dff)}",
			".dpb-missing{flex:none;padding:1px 5px;border-radius:4px;background:var(--dpb-tag-abnormal-bg);color:var(--dpb-tag-abnormal);font-size:10px;line-height:15px}",
			".dpb-dots{display:inline-flex;gap:1px}",
			".dpb-dots i{width:2px;height:2px;border-radius:50%;background:currentColor;animation:dpb-jumping-dot 1.1s infinite ease-in-out}",
			".dpb-dots i:nth-child(2){animation-delay:.18s}",
			".dpb-dots i:nth-child(3){animation-delay:.36s}",
			"@keyframes dpb-jumping-dot{0%,80%,100%{opacity:.2}40%{opacity:1}}",
			".dpb-section{padding:9px 9px 3px;font-size:10.5px;line-height:15px;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary,#8b8f95)}",
			".dpb-session{margin:0 0 6px;padding:0 4px 4px;border-left:2px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.08))}",
			".dpb-session-head{display:flex;align-items:center;gap:6px;padding:5px 5px 3px;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary,#b6bac0)}",
			".dpb-session-title{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}",
			".dpb-session-count{flex:none;color:var(--dsw-alias-label-tertiary,#8b8f95);font-variant-numeric:tabular-nums}",
			".dpb-section-pinned{color:var(--dsw-alias-state-business-primary,#4c8dff);font-weight:600}",
			".dpb-section-abnormal{color:var(--dpb-error)}",
			".dpb-next{font-size:11px;line-height:16px;color:var(--dpb-link);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-snippet{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bac0);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}",
			".dpb-note-input{width:100%;box-sizing:border-box;resize:none;overflow-y:auto;field-sizing:content;min-height:27px;max-height:61px;font:inherit;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-primary,#e8eaed);background:rgba(128,128,128,.12);border:1px solid rgba(128,128,128,.25);border-radius:6px;padding:4px 6px;margin-top:4px;outline:none}",
			".dpb-note-input:focus{border-color:var(--dsw-alias-state-business-primary,#4c8dff);background:rgba(128,128,128,.18)}",
			".dpb-meta{display:flex;align-items:center;gap:5px;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8b8f95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-detail{margin-top:7px;padding:8px 9px;border-radius:8px;background:rgba(128,128,128,.1);font-size:11.5px;line-height:18px;color:var(--dsw-alias-label-secondary,#b6bac0);white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto;cursor:text}",
			".dpb-detail-anchor{margin-top:6px;color:var(--dsw-alias-label-tertiary,#8b8f95);font-size:10.5px}",
			".dpb-anchor{flex:none;color:var(--dsw-alias-state-business-primary,#4c8dff)}",
			".dpb-dot{opacity:.6}",
			".dpb-row-actions{flex:none;display:flex;align-items:center;gap:2px}",
			".dpb-switch{display:inline-flex;align-items:center;height:20px;padding:0;border:0;background:transparent;cursor:pointer;flex:none}",
			".dpb-switch[disabled]{cursor:default;opacity:.55}",
			".dpb-switch-track{position:relative;width:30px;height:17px;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));transition:background-color 120ms ease}",
			".dpb-switch[aria-checked=\"true\"] .dpb-switch-track{background:var(--dsw-alias-state-business-primary,#4c8bf5)}",
			".dpb-switch-knob{position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:var(--dsw-alias-bg-layer-1,#fff);transition:transform 120ms ease}",
			".dpb-switch[aria-checked=\"true\"] .dpb-switch-knob{transform:translateX(13px)}",
			".dpb-auto-fail{display:flex;align-items:center;gap:8px;margin-top:8px;padding:7px 9px;border-radius:8px;background:var(--dpb-error-bg);color:var(--dsw-alias-label-secondary,#b6bac0);font-size:11.5px;line-height:17px}",
			".dpb-auto-fail-text{flex:1;min-width:0}",
			".dpb-banner{display:flex;align-items:center;gap:8px}.dpb-banner-text{flex:1;min-width:0}"+
			".dpb-banner.bad{background:var(--dpb-error-bg)}",
			".dpb-banner.ok{background:var(--dpb-ok-bg)}",
			".dpb-banner{margin:0 12px 8px;padding:7px 9px;border-radius:8px;background:rgba(255,170,0,.12);color:var(--dsw-alias-label-secondary,#b6bac0);font-size:11.5px;line-height:17px}",
			".dpb-confirm{position:absolute;inset:0;z-index:2;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35)}",
			".dpb-confirm-card{width:min(320px,calc(100% - 40px));padding:14px;border-radius:12px;background:var(--dsw-alias-bg-layer-1,#1e1e1f);border:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.12));font-size:12.5px;line-height:18px}",
			".dpb-confirm-title{font-weight:600;margin-bottom:6px}",
			".dpb-confirm-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}",
			".dpb-mini{padding:0 7px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:11px;cursor:pointer}",
			".dpb-mini:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-mini:disabled{opacity:.45;cursor:default}",
			".dpb-foot{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-top:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.1));background:var(--dsw-specific-menu,rgba(255,255,255,.02))}",
			".dpb-summary{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".dpb-foot-actions{display:flex;align-items:center;gap:6px;flex:none}",
			".dpb-secondary{flex:none;height:28px;padding:0 12px;border:1px solid rgba(128,128,128,.4);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}",
			".dpb-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}",
			".dpb-secondary:disabled{opacity:.5;cursor:default}",
			".dpb-primary{flex:none;height:28px;padding:0 14px;border:0;border-radius:8px;background:var(--dsw-alias-button-info-fill,var(--dsw-alias-state-business-primary,#3964FE));color:var(--dsw-alias-label-on-color,#fff);font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:background-color 100ms ease}",
			".dpb-primary:hover:not(:disabled){background:var(--dsw-alias-button-info-hover,var(--dsw-alias-state-business-primary,#5580ff))}",
			".dpb-primary:disabled{opacity:.4;cursor:default}",
			".dpb-result{padding:6px 12px;border-bottom:1px solid var(--dsw-elevation-stroke-color,rgba(255,255,255,.08));font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bac0);word-break:break-word}",
			".dpb-result.ok{color:var(--dpb-ok)}",
			".dpb-result.bad{color:var(--dpb-error)}",
			".dpb-approval-wrap{display:flex;flex-direction:column;align-items:center;width:100%;box-sizing:border-box;padding:8px var(--dsh-composer-side-clearance,16px) 12px}",
			".dpb-approval-overlay{position:fixed;left:0;right:0;bottom:0;z-index:2000;display:flex;justify-content:center;padding:8px calc(var(--dsh-composer-side-clearance,0px) + 16px) 12px;pointer-events:none}",
			".dpb-approval-overlay .dpb-approval-card{pointer-events:auto}",
			".dpb-approval-card{pointer-events:auto;overflow:hidden;width:100%;max-width:var(--dsh-composer-card-max-width,912px);border:1px solid var(--dsw-alias-state-warn-secondary,#c08a3e);border-radius:var(--dsw-radius-xl,16px);background:var(--dsw-specific-input-major,var(--dsw-alias-bg-layer-1,#1e1e1f));box-shadow:var(--dsw-shadow-lv2,var(--dsw-elevation-panel,0 8px 28px rgba(0,0,0,.35)));color:var(--dsw-alias-label-primary,#e8eaed)}",
			".dpb-approval-card *{box-sizing:border-box}",
			".dpb-approval-strip{display:flex;align-items:center;gap:8px;padding:10px 16px;background:var(--dsw-alias-state-warn-tertiary,#3b2f1e);color:var(--dsw-alias-state-warn-primary,#e6a23c);font-size:13px;line-height:18px}",
			".dpb-approval-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-state-warn-primary,#e6a23c)}",
			".dpb-approval-body{padding:12px 16px 0}",
			".dpb-approval-title{color:var(--dsw-alias-label-primary,#e8eaed);font-size:15px;font-weight:500;line-height:24px}",
			".dpb-approval-error{margin:8px 16px 0;color:var(--dpb-error);font-size:12px;line-height:18px;word-break:break-word}",
			".dpb-approval-actions{display:flex;justify-content:flex-end;gap:8px;padding:14px 16px}",
			".dpb-approval-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:none;border-radius:var(--dsw-radius-md,10px);font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#e8eaed);background:transparent;cursor:pointer}",
			".dpb-approval-btn:disabled{cursor:not-allowed;opacity:.4}",
			".dpb-approval-reject{box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsh-button-outline-color,var(--dsw-alias-border-l3,rgba(128,128,128,.55)))}",
			".dpb-approval-allow{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-state-business-primary,#3964fe));color:var(--dsw-alias-label-primary-foreground,#fff)}",
			"@media (hover:hover){.dpb-approval-reject:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,rgba(128,128,128,.18));color:var(--dsw-alias-state-error-primary,#e5484d);box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) transparent}.dpb-approval-allow:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-state-business-primary,#5580ff))}}",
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
		const panelState = {
			open: false,
			pinnedId: null,
			jumpingId: null,
			notice: null,
			missingIds: new Set(),
			missingAt: new Map(),
			missingItemAt: new Map(),
		};
		const MISSING_KEY = "dsh-planbox-dyb:missing";

		// 自动重启后关闭旧标签页：新进程广播自己的 bootId，旧 bootId 的标签页自行退出。
		const BOOT_CHANNEL = "dsh-planbox-dyb:boot";
		let hostBootId = "";
		/** 宿主是不是 Desktop：用于区分「桌面窗口」和「连到 Desktop 宿主的浏览器标签」。 */
		let hostDesktopHint = false;
		// 本页第一次看到的 bootId；之后若连到更新的进程，说明本页是重启前的旧标签页。
		let initialBootId = "";
		let bootChannel = null;

		/** 把时间戳格式化成「MM-DD HH:MM」；无效值返回空串。 */
		function formatAutoTime(at) {
			const date = new Date(Number(at) || 0);
			if (!Number.isFinite(date.getTime()) || date.getTime() === 0) return "";
			const pad = (value) => String(value).padStart(2, "0");
			return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}

		/** bootId = `${pid}:${启动毫秒}`，取启动毫秒比较新旧。 */
		function bootStartedAt(bootId) {
			const ms = Number(String(bootId ?? "").split(":")[1]);
			return Number.isFinite(ms) ? ms : 0;
		}

		/** 对方进程是否比本页更新（本页已过期）。 */
		function isStaleBoot(mine, theirs) {
			return bootStartedAt(mine) > 0 && bootStartedAt(theirs) > bootStartedAt(mine);
		}

		/**
		 * 桌面端不能自己调 window.close()：Electron 会真的关掉整个窗口。
		 * Web 下才尝试关闭标签页（浏览器通常拒绝非脚本打开的窗口，随后退回全屏提示）。
		 * @param {Function | null} bridge - 桌面受控重启桥；null 表示 Web / CLI。
		 * @returns {boolean} 是否尝试关闭。
		 */
		function shouldCloseStaleTab(bridge) {
			return bridge === null;
		}

		/**
		 * 旧标签页尝试关闭；关不掉时给出全屏提示（中英双语，兼容两种界面语言）。
		 * @param {boolean} [desktopHost] - 宿主是不是 Desktop。Desktop 宿主 + 普通浏览器标签时，
		 *   浏览器里没有受控重启桥，但仍不能关闭用户标签，只提示切到桌面窗口。
		 */
		function retireStaleTab(desktopHost = hostDesktopHint) {
			const hasBridge = desktopRestartBridge() !== null;
			const browserOnDesktop = desktopHost && !hasBridge;
			const desktop = desktopHost || !hasBridge;
			// 桌面旧窗口也要尝试关闭：重启后新实例已起来，旧窗口留着会被误认为「没重启」。
			if (!browserOnDesktop) {
				try {
					window.close();
				} catch {
					/* Electron/浏览器可能拒绝关闭，下面还有失效提示兜底 */
				}
			}
			try {
				if (document.querySelector("[data-planbox-stale]") !== null) return;
				const overlay = document.createElement("div");
				overlay.setAttribute("data-planbox-stale", "1");
				overlay.style.cssText =
					"position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;gap:6px;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#fff;font:14px/1.6 system-ui,sans-serif;text-align:center;padding:24px;";
				const zh = document.createElement("div");
				zh.textContent = browserOnDesktop
					? "桌面端已重启，此页面已失效，请切回 DSH 窗口。"
					: desktop
						? "DSH 已重启，此窗口已失效。"
						: "DSH 已重启，此标签页已失效，请关闭。";
				const en = document.createElement("div");
				en.textContent = browserOnDesktop
					? "DSH restarted — this page is stale, switch back to the DSH window."
					: desktop
						? "DSH restarted — this window is stale."
						: "DSH restarted — this tab is stale, please close it.";
				en.style.cssText = "opacity:.72;font-size:12px;";
				overlay.append(zh, en);
				document.body.appendChild(overlay);
			} catch {
				/* 忽略 */
			}
		}

		/** 广播本页所连进程的 bootId；收到更新的 bootId 时关闭自己。 */
		function announceBoot(bootId) {
			if (typeof bootId !== "string" || bootId === "" || bootId === hostBootId) return;
			const previousBootId = hostBootId;
			hostBootId = bootId;
			// 重连/刷新自己发现新 bootId 时也要退役；否则只有收到别的标签页广播才会关。
			if (isStaleBoot(previousBootId, bootId)) {
				retireStaleTab();
				return;
			}
			if (typeof BroadcastChannel === "undefined") return;
			try {
				if (bootChannel === null) {
					bootChannel = new BroadcastChannel(BOOT_CHANNEL);
					bootChannel.addEventListener("message", (event) => {
						const data = event?.data;
						if (data === null || typeof data !== "object" || data.type !== "boot") return;
						if (isStaleBoot(hostBootId, data.bootId)) retireStaleTab();
					});
				}
				bootChannel.postMessage({ type: "boot", bootId });
			} catch {
				/* BroadcastChannel 不可用时忽略 */
			}
		}
		// 缺失标记 10 分钟过期；列表变化时也会清理，避免挂到同会话的新条目上。
		const MISSING_TTL_MS = 10 * 60 * 1000;

		function readStoredMissing() {
			const now = Date.now();
			try {
				const raw = window.localStorage?.getItem(MISSING_KEY);
				const values = raw === null || raw === undefined ? [] : JSON.parse(raw);
				const ids = new Set();
				const at = new Map();
				for (const entry of Array.isArray(values) ? values : []) {
					const id = typeof entry === "string" ? entry : entry?.id;
					if (typeof id !== "string") continue;
					const stamp = typeof entry === "string" ? now : Number(entry.at ?? 0) || now;
					if (now - stamp > MISSING_TTL_MS) continue;
					ids.add(id);
					at.set(id, stamp);
				}
				panelState.missingAt = at;
				return ids;
			} catch {
				return new Set();
			}
		}

		/**
		 * 计算清理后的缺失标记：条目消失、条目已刷新（updatedAt 变化）、或超过 TTL 都移除。
		 * @param {Set<string>} ids - 当前标记。
		 * @param {Map<string, number>} at - 标记时间。
		 * @param {Map<string, number>} itemAt - 标记时条目的 updatedAt。
		 * @param {object[]} items - 当前列表。
		 * @param {number} now - 当前时间。
		 * @param {number} [ttl] - 过期毫秒数。
		 * @returns {{ ids: Set<string>, at: Map<string, number>, itemAt: Map<string, number>, changed: boolean }} 清理结果。
		 */
		function pruneMissingState(ids, at, itemAt, items, now, ttl = MISSING_TTL_MS) {
			const live = new Map(
				(Array.isArray(items) ? items : []).map((item) => [item.id, Number(item.updatedAt ?? 0)]),
			);
			const nextIds = new Set();
			const nextAt = new Map();
			const nextItemAt = new Map();
			for (const id of ids) {
				if (!live.has(id)) continue; // 条目已消失
				const stamp = Number(at.get(id) ?? 0);
				if (stamp > 0 && now - stamp > ttl) continue; // 会话内过期
				const recorded = itemAt.get(id);
				if (recorded !== undefined && Number(recorded) !== live.get(id)) continue; // 条目已刷新
				nextIds.add(id);
				nextAt.set(id, stamp);
				nextItemAt.set(id, live.get(id));
			}
			return { ids: nextIds, at: nextAt, itemAt: nextItemAt, changed: nextIds.size !== ids.size };
		}

		function writeStoredMissing(ids) {
			try {
				const now = Date.now();
				const rows = [...ids]
					.slice(-100)
					.map((id) => ({ id, at: panelState.missingAt?.get(id) ?? now }));
				window.localStorage?.setItem(MISSING_KEY, JSON.stringify(rows));
			} catch {
				/* localStorage 不可用时只保留本次面板状态 */
			}
		}

		panelState.missingIds = readStoredMissing();
		const RECENT_KEY = "dsh-planbox-dyb:recent-sessions";

		function readRecentSessions() {
			const recent = new Map();
			try {
				const raw = globalThis.localStorage?.getItem(RECENT_KEY);
				if (typeof raw !== "string" || raw === "") return recent;
				const parsed = JSON.parse(raw);
				for (const [sessionId, at] of Object.entries(parsed ?? {})) {
					const value = Number(at);
					if (typeof sessionId === "string" && Number.isFinite(value)) recent.set(sessionId, value);
				}
			} catch {
				/* 读取失败就按内存顺序 */
			}
			return recent;
		}

		const recentSessions = readRecentSessions();

		function markSessionOpened(sessionId) {
			if (typeof sessionId !== "string" || sessionId === "") return;
			recentSessions.set(sessionId, Date.now());
			try {
				globalThis.localStorage?.setItem(
					RECENT_KEY,
					JSON.stringify(Object.fromEntries(recentSessions)),
				);
			} catch {
				/* 存不下就只保留内存顺序 */
			}
		}

		function emitJumping() {
			if (
				typeof window !== "undefined" &&
				typeof window.dispatchEvent === "function" &&
				typeof CustomEvent !== "undefined"
			) {
				window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:jumping"));
			}
		}

		function setJumping(id) {
			panelState.jumpingId = id;
			emitJumping();
		}

		function finishJump(id) {
			if (panelState.jumpingId !== id) return;
			panelState.jumpingId = null;
			emitJumping();
		}

		function kindOfItem(item) {
			if (item?.kind === "manual" || item?.kind === "auto" || item?.kind === "interrupted") {
				return item.kind;
			}
			if (item?.source === "abnormal") return "interrupted";
			// 模型登记入口已移除；历史 model 项也按「登记」展示，避免与扫描结果混淆。
			if (item?.source === "queue") return "manual";
			return "auto";
		}

		function tagFor(item) {
			const kind = kindOfItem(item);
			if (kind === "interrupted") return { key: "abnormalTag", className: "abnormal" };
			if (kind === "manual") return { key: "queueTag", className: "queue" };
			return { key: "scanTag", className: "scan" };
		}

		/** 结构化快照的第一条下一步 + 完整悬停内容（文案走 t()，EN 界面不再出现中文）。 */
		function nextStep(item, t) {
			const snapshot = item && item.snapshot;
			if (!snapshot || !Array.isArray(snapshot.nextSteps) || snapshot.nextSteps.length === 0) {
				return null;
			}
			const more = snapshot.nextSteps.length - 1;
			const files =
				Array.isArray(snapshot.filesTouched) && snapshot.filesTouched.length > 0
					? `\n${t("snapshotFiles", { list: snapshot.filesTouched.join('、') })}`
					: '';
			const verify = snapshot.verifyCommand
				? `\n${t("snapshotVerify", { command: snapshot.verifyCommand })}`
				: '';
			const failed = snapshot.lastFailedCommand
				? `\n${t("snapshotFailed", { command: snapshot.lastFailedCommand })}`
				: '';
			return {
				text: t("snapshotNextStep", {
					step: snapshot.nextSteps[0],
					more: more > 0 ? t("snapshotMore", { count: more }) : '',
				}),
				steps: snapshot.nextSteps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
				full: snapshot.nextSteps.map((step, index) => `${index + 1}. ${step}`).join('\n') + files + verify + failed,
			};
		}

		/** 任务对应的最近一次对话：第 N 轮 / 消息 #seq。 */
		function anchorText(t, item) {
			const anchor = item?.anchor;
			if (anchor === null || anchor === undefined) return "";
			if (anchor.turn > 0 && anchor.seq > 0) {
				return t("anchorTurnSeq", { turn: anchor.turn, seq: anchor.seq });
			}
			if (anchor.turn > 0) return t("anchorTurn", { turn: anchor.turn });
			if (anchor.seq > 0) return t("anchorSeq", { seq: anchor.seq });
			return "";
		}

		/** 已渲染时滚到回合开头：从 turn-tail 往前找到上一回合边界后的第一个节点。 */
		function scrollTurnStart(turn, root = document) {
			const scope = root ?? document;
			const tail = scope.querySelector?.(`[data-turn-tail="${turn}"]`);
			if (tail === null || tail === undefined) return false;
			let first = tail;
			let node = tail;
			while (node.previousElementSibling !== null) {
				const previous = node.previousElementSibling;
				if (previous.matches?.("[data-turn-tail]")) break;
				first = previous;
				node = previous;
			}
			first.scrollIntoView({ block: "start", behavior: "auto" });
			return true;
		}

		/** 回合导航是虚拟列表；目标回合不在可视区时先滚动导航轨，再点它的按钮。 */
		function nudgeTurnRail(root, turn) {
			const buttons = [...root.querySelectorAll("button[data-index][aria-label]")];
			if (buttons.length === 0) return false;
			let scroller = buttons[0].parentElement;
			while (scroller !== null) {
				const overflow =
					typeof getComputedStyle === "function"
						? getComputedStyle(scroller).overflowY
						: scroller.style.overflowY;
				if (
					scroller.scrollHeight > scroller.clientHeight &&
					(overflow === "auto" || overflow === "scroll")
				) {
					break;
				}
				scroller = scroller.parentElement;
			}
			if (scroller === null || scroller.clientHeight === 0) return false;
			let offset = null;
			for (const button of buttons) {
				const label = button.getAttribute("aria-label") || "";
				const labelTurn = /第\s*(\d+)\s*轮/.exec(label) ?? /turn\s+(\d+)/i.exec(label);
				const index = Number(button.getAttribute("data-index"));
				if (labelTurn !== null && Number.isFinite(index)) {
					offset = Number(labelTurn[1]) - index;
					break;
				}
			}
			if (offset === null) return false;
			const targetIndex = turn - offset;
			const targetTop = Math.max(
				0,
				Math.min(
					scroller.scrollHeight - scroller.clientHeight,
					targetIndex * 10 + 6 - scroller.clientHeight / 2,
				),
			);
			scroller.scrollTop = targetTop;
			return true;
		}

		/**
		 * 会话作用域根：优先精确匹配 `data-conversation-session`，
		 * 当前 DSH 只暴露 `data-conversation-scroll`，等新会话挂载一小段时间后退到它。
		 * @param {string} sessionId - 目标会话。
		 * @param {number} attempts - 已重试次数。
		 * @returns {{querySelector: Function, querySelectorAll: Function} | null} 作用域根。
		 */
		function resolveConversationRoot(sessionId, attempts, doc = document) {
			if (!sessionId) return doc;
			const exact = [...doc.querySelectorAll(`[data-conversation-session="${sessionId}"]`)].find(
				(element) => element.querySelector("[data-turn-tail], button[data-index]") !== null,
			);
			if (exact !== undefined) return exact;
			// 新会话还没挂载完：先等一会儿，避免误点旧会话的导航。
			if (attempts < 8) return null;
			return doc.querySelector("[data-conversation-scroll]") ?? doc;
		}

		/** 打开会话后尽量定位到锚点回合开头。 */
		function revealTurn(turn, sessionId, onDone) {
			let settled = false;
			const done = (found) => {
				if (settled) return;
				settled = true;
				if (typeof onDone === "function") onDone(found === true);
			};
			if (!(turn > 0) || typeof document === "undefined") {
				done(true);
				return;
			}
			let attempts = 0;
			let railNudged = false;
			const tick = () => {
				if (settled) return;
				const root = resolveConversationRoot(sessionId, attempts);
				if (root === null) {
					attempts += 1;
					if (attempts < 30) globalThis.setTimeout(tick, 120);
					else done(false);
					return;
				}
				const buttons = root.querySelectorAll("button[data-index][aria-label]");
				for (const button of buttons) {
					if (button.disabled || button.getAttribute("aria-busy") === "true") continue;
					const label = button.getAttribute("aria-label") || "";
					if (
						label.includes(`第 ${turn} 轮`) ||
						new RegExp(`\\bturn ${turn}\\b`, "i").test(label)
					) {
						button.click();
						// 按钮触发的是 DSH 自己的加载/滚动，留一点时间让指示器覆盖这段等待。
						globalThis.setTimeout(() => done(true), 1_200);
						return;
					}
				}
				if (!railNudged && nudgeTurnRail(root, turn)) {
					railNudged = true;
					attempts += 1;
					globalThis.setTimeout(tick, 180);
					return;
				}
				if (scrollTurnStart(turn, root)) {
					done(true);
					return;
				}
				attempts += 1;
				if (attempts < 30) globalThis.setTimeout(tick, 120);
				else done(false);
			};
			globalThis.setTimeout(tick, 180);
		}

		function Row(props) {
			const {
				item,
				t,
				busy,
				pinned,
				hideTitle,
				jumping,
				missing,
				expanded = false,
				autoFailure,
				onAckAuto,
				onOpen,
				onDismiss,
				onSuggest,
				onDetail,
				onEditNote,
			} = props;
			const queue = item.source === "queue";
			const tag = tagFor(item);
			// 所有任务：上方是可编辑备注（手动默认取续跑说明 prompt，发现/中断默认取自动摘要 snippet），
			// 下方详情始终保留自动生成的对话摘要（snippet）与锚点时间。
			const noteText = queue ? String(item.note || item.prompt || "") : String(item.note || item.snippet || "");
			const full = item.snippet;
			const anchor = anchorText(t, item);
			const detailTime = item.anchor?.at ? new Date(item.anchor.at).toLocaleString() : "";
			const next = nextStep(item, t);
			const detailParts = [];
			if (full !== "") detailParts.push(full);
			if (next !== null) detailParts.push(next.steps);
			if (item.snapshot?.filesTouched?.length) {
				detailParts.push(t("detailFiles", { list: item.snapshot.filesTouched.join("\n") }));
			}
			if (item.snapshot?.verifyCommand) {
				detailParts.push(t("snapshotVerify", { command: item.snapshot.verifyCommand }));
			}
			if (item.snapshot?.lastFailedCommand) {
				detailParts.push(t("snapshotFailed", { command: item.snapshot.lastFailedCommand }));
			}
			const detailText = detailParts.join("\n\n");
			const toggle = () => {
				if (typeof onDetail === "function") onDetail(item);
			};
			const open = () => onOpen(item.sessionId, item.id, item.anchor);
			return h(
				"div",
				{
					className: "dpb-row",
					"data-pinned": pinned ? "true" : undefined,
					role: "button",
					tabIndex: 0,
					"aria-label": t("view"),
					onClick: open,
					onKeyDown: (event) => {
						// 子按钮的 Enter/Space 会冒泡到整行；这里只处理行自身，避免吞掉「忽略/建议」。
						if (event.target !== undefined && event.currentTarget !== undefined && event.target !== event.currentTarget) {
							return;
						}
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
						hideTitle ? null : h("span", { className: "dpb-title" }, item.title),
						h("span", { className: "dpb-tag " + tag.className }, t(tag.key)),
						missing ? h("span", { className: "dpb-missing", title: t("missing") }, t("missing")) : null,
						jumping
							? h(
									"span",
									{ className: "dpb-jumping", "aria-live": "polite" },
									t("jumping"),
									h(
										"span",
										{ className: "dpb-dots", "aria-hidden": "true" },
										h("i", null),
										h("i", null),
										h("i", null),
									),
								)
							: null,
					),
					h("textarea", {
								className: "dpb-note-input",
								key: `${item.id}:${noteText}`,
								defaultValue: noteText,
								// 最多展示 3 行（3×17px + 上下 padding/边框 = 61px），超出在框内滚动；不可拖拽调整大小。
								rows: Math.min(3, Math.max(1, noteText.split("\n").length)),
								maxLength: 2000,
								readOnly: busy === true,
								placeholder: t("notePlaceholder"),
								"aria-label": t("noteLabel"),
								title: t("noteLabel"),
								onClick: (event) => event.stopPropagation(),
								onKeyDown: (event) => {
									event.stopPropagation();
									if (event.key === "Enter" && !event.shiftKey) {
										event.preventDefault();
										event.currentTarget.blur();
									}
								},
								onBlur: (event) => {
									const next = String(event.currentTarget.value ?? "").trim();
									if (next === noteText.trim()) return;
									if (typeof onEditNote === "function") onEditNote(item, next);
								},
					}),
					next ? h("div", { className: "dpb-next" }, next.text) : null,
					h(
						"div",
						{ className: "dpb-meta" },
						anchor !== "" ? h("span", { className: "dpb-anchor" }, anchor) : null,
						h("span", null, ago(t, item.updatedAt)),
						item.running ? h("span", { className: "dpb-dot" }, "·") : null,
						item.running ? h("span", null, t("running")) : null,
					),
					expanded
						? h(
								"div",
								{
									className: "dpb-detail",
									onClick: (event) => event.stopPropagation(),
								},
								h("div", { className: "dpb-detail-text" }, detailText === "" ? t("detailEmpty") : detailText),
								detailTime !== ""
									? h("div", { className: "dpb-detail-anchor" }, detailTime)
									: null,
							)
						: null,
				),
				expanded && typeof autoFailure === "string"
					? h(
							"div",
							{ className: "dpb-auto-fail", onClick: (event) => event.stopPropagation() },
							h("span", { className: "dpb-auto-fail-text" }, t("autoFailureHint", { message: autoFailure })),
							h(
								"button",
								{
									type: "button",
									className: "dpb-mini",
									onClick: (event) => {
										event.stopPropagation();
										if (typeof onAckAuto === "function") onAckAuto(item.id);
									},
								},
								t("autoFailureAck"),
							),
						)
					: null,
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
							title: t("view"),
							"aria-label": t("view"),
							onClick: (event) => {
								event.stopPropagation();
								toggle();
							},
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
			return items.filter((item) => kindOfItem(item) === "interrupted");
		}

		/** 按会话聚合，手动/发现/中断混排；最近点开过的会话优先，其余按任务最近更新。 */
		function groupSessions(items, recent = recentSessions) {
			const groups = new Map();
			for (const item of items) {
				const key = item.sessionId ?? "";
				const group = groups.get(key);
				if (group === undefined) groups.set(key, [item]);
				else group.push(item);
			}
			const latest = (group) => Math.max(...group.map((item) => Number(item.updatedAt ?? 0)));
			return [...groups.entries()]
				.map(([sessionId, group]) => ({
					sessionId,
					title: String(group[0]?.title ?? ""),
					openedAt: Number(recent?.get(sessionId) ?? 0),
					items: group.sort(
						(left, right) =>
							Number(left.anchor?.turn ?? 0) - Number(right.anchor?.turn ?? 0) ||
							Number(left.anchor?.at ?? left.updatedAt ?? 0) -
								Number(right.anchor?.at ?? right.updatedAt ?? 0) ||
							Number(left.updatedAt ?? 0) - Number(right.updatedAt ?? 0),
					),
				}))
				.sort(
					(left, right) =>
						(right.openedAt || latest(right.items)) - (left.openedAt || latest(left.items)),
				);
		}

		/** 把正在查看的任务单独置顶，其余按会话聚合。 */
		function orderPending(items, pinnedId, failures = {}) {
			// 自动续跑失败的条目排最前，方便用户先处理异常。
			const failed = items.filter((item) => failures[item.id] !== undefined);
			const rest = items.filter((item) => failures[item.id] === undefined);
			const ordered = [...failed, ...rest];
			const pinned = ordered.find((item) => item.id === pinnedId) ?? null;
			const remaining = pinned === null ? ordered : ordered.filter((item) => item.id !== pinnedId);
			const sessions = groupSessions(remaining);
			// 分组本身按最近活跃排序；把含失败项的分组提到最前。
			const failedGroups = sessions.filter((group) =>
				group.items.some((item) => failures[item.id] !== undefined),
			);
			if (failedGroups.length === 0) return { pinned, sessions };
			const otherGroups = sessions.filter((group) => !failedGroups.includes(group));
			return { pinned, sessions: [...failedGroups, ...otherGroups] };
		}

		/** 桌面版提供的受控重启桥；Web / CLI 下不存在，返回 null。 */
