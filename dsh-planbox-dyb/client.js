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
		function Panel(props) {
			const { t, items, loading, busy, busyAction, error, result, notice, missingIds, pinnedId, jumpingId, undoCount, auto, autoFailures, onToggleAutoResume, onAckAuto, onAckAutoBanner, onRestartNow, onRestartCancel, onClose, onRefresh, onResume, onOpen, onDismiss, onSuggest, onDismissAll, onUndo, onEditNote } = props;
			// 翻译函数由 slot 宿主每次渲染传入新引用：让回调依赖稳定，避免 React #185。
			// 渲染层继续直接用 t；异步回调（openSettings/saveSettings）改走 tRef 读最新翻译。
			const tRef = React.useRef(t);
			tRef.current = t;
			const [confirmAuto, setConfirmAuto] = React.useState(false);
			const [confirmResume, setConfirmResume] = React.useState(false);
			// 只由宿主决定何时真的重启（写 desktopBridge → 横幅读到 bridgeReady 才调桥），
			// 页面不再按本地时间到点就重启，否则新轮次开始时倒计时还没撤就会被误触发。
			const [detailId, setDetailId] = React.useState(null);
			const [settingsOpen, setSettingsOpen] = React.useState(false);
			const [settingsBusy, setSettingsBusy] = React.useState(false);
			const [settingsLoaded, setSettingsLoaded] = React.useState(false);
			const [settingsSaved, setSettingsSaved] = React.useState(false);
			const settingsSavedTimer = React.useRef(0);
			const [settingsError, setSettingsError] = React.useState(null);
			const [settingsDraft, setSettingsDraft] = React.useState({ keywords: "", excludeKeywords: "", chatNotice: true });
			const [settingsDefaults, setSettingsDefaults] = React.useState({ keywords: "", excludeKeywords: "" });

			React.useEffect(
				() => () => {
					window.clearTimeout(settingsSavedTimer.current);
				},
				[],
			);
			// 「中断恢复」只处理异常中断项，其余任务由用户自己审核。
			const interrupted = restorableItems(items);
			const lastAuto = auto?.lastAuto ?? null;
			const lastAutoBad =
				lastAuto !== null &&
				(lastAuto.status === "error" || Number(lastAuto.failed ?? 0) > 0);
			const lastAutoText =
				lastAuto === null
					? ""
					: lastAutoBad
						? t("autoRestartFailed", {
								time: formatAutoTime(lastAuto.at),
								message: String(lastAuto.message ?? ""),
							})
						: t("autoRestartDone", {
								time: formatAutoTime(lastAuto.at),
								resumed: Number(lastAuto.resumed ?? 0),
							});

			React.useEffect(() => {
				if (detailId !== null && !items.some((item) => item.id === detailId)) {
					setDetailId(null);
				}
			}, [detailId, items]);

			const toggleDetail = React.useCallback((item) => {
				setDetailId((current) => (current === item.id ? null : item.id));
			}, []);

			const linesOf = (value) => joinKeywordLines(value);

			const openSettings = React.useCallback(async () => {
				setSettingsOpen(true);
				setSettingsError(null);
				setSettingsSaved(false);
				window.clearTimeout(settingsSavedTimer.current);
				setSettingsBusy(true);
				setSettingsLoaded(false);
				try {
					const data = await request(`${API}/config`);
					const config = data?.config ?? {};
					const defaults = data?.defaults ?? {};
					setSettingsDraft({
						// 默认词直接填进输入框，用户能看到并直接编辑。
						keywords: linesOf(config.keywords),
						excludeKeywords: linesOf(config.excludeKeywords),
						chatNotice: config.chatNotice !== false,
					});
					setSettingsDefaults({
						keywords: linesOf(defaults.keywords),
						excludeKeywords: linesOf(defaults.excludeKeywords),
					});
					setSettingsLoaded(true);
				} catch (cause) {
					setSettingsError(tRef.current("settingsLoadFailed", { message: String(cause?.message ?? cause) }));
				} finally {
					setSettingsBusy(false);
				}
			}, []);

			const saveSettings = React.useCallback(async () => {
				if (settingsBusy || !settingsLoaded) return;
				setSettingsBusy(true);
				setSettingsError(null);
				const parseLines = (value) => splitKeywordLines(value);
				try {
					for (const pattern of [...parseLines(settingsDraft.keywords), ...parseLines(settingsDraft.excludeKeywords)]) {
						try {
							new RegExp(pattern);
						} catch {
							setSettingsError(tRef.current("invalidRegex", { pattern }));
							setSettingsBusy(false);
							return;
						}
						if (!isSafeRegexSource(pattern)) {
							setSettingsError(tRef.current("unsafeRegex", { pattern }));
							setSettingsBusy(false);
							return;
						}
					}
					const data = await request(`${API}/config`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							keywords: parseLines(settingsDraft.keywords),
							excludeKeywords: parseLines(settingsDraft.excludeKeywords),
							chatNotice: settingsDraft.chatNotice !== false,
						}),
					});
					const config = data?.config ?? {};
					const nextKeywords = linesOf(config.keywords);
					const nextExclude = linesOf(config.excludeKeywords);
					setSettingsDraft({
						keywords: nextKeywords,
						excludeKeywords: nextExclude,
						chatNotice: config.chatNotice !== false,
					});
					setSettingsSaved(true);
					window.clearTimeout(settingsSavedTimer.current);
					settingsSavedTimer.current = window.setTimeout(() => setSettingsSaved(false), 2000);
					onRefresh();
				} catch (cause) {
					setSettingsError(tRef.current("settingsSaveFailed", { message: String(cause?.message ?? cause) }));
				} finally {
					setSettingsBusy(false);
				}
			}, [
				onRefresh,
				settingsBusy,
				settingsDraft.chatNotice,
				settingsDraft.excludeKeywords,
				settingsDraft.keywords,
				settingsLoaded,
			]);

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
				const { pinned, sessions } = orderPending(items, pinnedId, autoFailures);
				const nodes = [];
				if (pinned !== null) {
					nodes.push(
						h(
							"div",
							{ className: "dpb-section dpb-section-pinned", key: "section-pinned" },
							t("pinnedSection"),
						),
					);
					nodes.push(
						h(Row, {
							key: pinned.id,
							item: pinned,
							t,
							busy,
							pinned: true,
							missing: pinned.missing === true || missingIds.has(pinned.id),
							jumping: jumpingId === pinned.id,
							expanded: detailId === pinned.id,
							autoFailure: autoFailures?.[pinned.id],
							onAckAuto,
							onOpen,
							onDismiss,
							onSuggest,
							onDetail: toggleDetail,
						}),
					);
				}
				for (let index = 0; index < sessions.length; index += 1) {
					const group = sessions[index];
					const groupNodes = [
						h(
							"div",
							{ className: "dpb-session-head", key: "head" },
							h("span", { className: "dpb-session-title" }, group.title === "" ? t("title") : group.title),
							h("span", { className: "dpb-session-count" }, t("sessionCount", { n: group.items.length })),
						),
					];
					for (const item of group.items) {
						groupNodes.push(
							h(Row, {
								key: item.id,
								item,
								t,
								busy,
								hideTitle: true,
								missing: item.missing === true || missingIds.has(item.id),
								jumping: jumpingId === item.id,
								expanded: detailId === item.id,
								autoFailure: autoFailures?.[item.id],
								onAckAuto,
								onOpen,
								onDismiss,
								onSuggest,
								onEditNote,
								onDetail: toggleDetail,
							}),
						);
					}
					nodes.push(
						h(
							"div",
							{ className: "dpb-session", key: `session-${index}` },
							groupNodes,
						),
					);
				}
				body = nodes;
			}

			const settingsBody = h(
				"div",
				{ className: "dpb-settings" },
				h(
					"div",
					{ className: "dpb-field" },
					h("label", { className: "dpb-field-label", htmlFor: "dpb-keywords" }, t("keywords")),
					h("textarea", {
						id: "dpb-keywords",
						rows: 4,
						value: settingsDraft.keywords,
						placeholder: t("defaultKeywords"),
						disabled: settingsBusy,
						onChange: (event) => setSettingsDraft({ ...settingsDraft, keywords: event.target.value }),
					}),
					h("div", { className: "dpb-field-hint" }, t("keywordsHint")),
				),
				h(
					"div",
					{ className: "dpb-field" },
					h("label", { className: "dpb-field-label", htmlFor: "dpb-exclude-keywords" }, t("excludeKeywords")),
					h("textarea", {
						id: "dpb-exclude-keywords",
						rows: 4,
						value: settingsDraft.excludeKeywords,
						placeholder: t("defaultExclude"),
						disabled: settingsBusy,
						onChange: (event) => setSettingsDraft({ ...settingsDraft, excludeKeywords: event.target.value }),
					}),
					h("div", { className: "dpb-field-hint" }, t("excludeHint")),
				),
				h(
					"div",
					{ className: "dpb-field" },
					h(
						"label",
						{
							className: "dpb-field-label",
							htmlFor: "dpb-chat-notice",
							style: { display: "flex", alignItems: "center", gap: "6px", cursor: "pointer" },
						},
						h("input", {
							id: "dpb-chat-notice",
							type: "checkbox",
							checked: settingsDraft.chatNotice !== false,
							disabled: settingsBusy,
							onChange: (event) =>
								setSettingsDraft({ ...settingsDraft, chatNotice: event.target.checked }),
						}),
						t("chatNoticeLabel"),
					),
					h("div", { className: "dpb-field-hint" }, t("chatNoticeHint")),
				),
				h(
					"div",
					{ className: "dpb-settings-actions" },
					settingsSaved ? h("span", { className: "dpb-settings-ok", "aria-live": "polite" }, t("saved")) : null,
					h("span", { className: "dpb-spacer" }),
					h("button", { type: "button", className: "dpb-secondary", disabled: settingsBusy, onClick: () => setSettingsOpen(false) }, t("back")),
					h("button", { type: "button", className: "dpb-secondary", disabled: settingsBusy || !settingsLoaded, onClick: () => setSettingsDraft({ ...settingsDraft, keywords: settingsDefaults.keywords, excludeKeywords: settingsDefaults.excludeKeywords }) }, t("resetKeywords")),
					h("button", { type: "button", className: "dpb-primary dpb-save", disabled: settingsBusy || !settingsLoaded, onClick: () => void saveSettings() }, t("save")),
				),
				settingsError === null ? null : h("div", { className: "dpb-error" }, settingsError),
			);

			return h(
				React.Fragment,
				null,
				h("div", { className: "dpb-backdrop", onClick: onClose }),
				h(
					"div",
					{
						className: "dpb-panel",
						role: "dialog",
						"aria-modal": "false",
						"aria-label": t("title"),
					},
					h(
						"div",
						{ className: "dpb-head" },
						h("span", { className: "dpb-head-icon" }, ICON),
						h("span", { className: "dpb-head-title" }, settingsOpen ? t("settingsTitle") : t("title")),
						settingsOpen
							? null
							: h(
									"button",
									{
										type: "button",
										className: "dpb-switch",
										role: "switch",
										"aria-checked": auto?.autoResume === true ? "true" : "false",
										"aria-label": t("autoResume"),
										title: t("autoResumeHint"),
										disabled: busy,
										onClick: () => {
											if (busy) return;
											if (auto?.autoResume === true) {
												void onToggleAutoResume?.(false);
												return;
											}
											setConfirmAuto(true);
										},
									},
									h(
										"span",
										{ className: "dpb-switch-track" },
										h("span", { className: "dpb-switch-knob" }),
									),
								),
						h(
							"button",
							{
								type: "button",
								className: "dpb-iconbtn",
								title: t("settings"),
								"aria-label": t("settings"),
								"data-active": settingsOpen ? "true" : undefined,
								onClick: () => {
									if (settingsOpen) setSettingsOpen(false);
									else void openSettings();
								},
							},
							GEAR_ICON,
						),
						h(
							"button",
							{
								type: "button",
								className: "dpb-iconbtn",
								title: t("refresh"),
								"aria-label": t("refresh"),
								disabled: settingsOpen || loading || busy,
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
					settingsOpen
						? null
						: auto?.conflictPlugins?.length > 0
							? h(
									"div",
									{ className: "dpb-banner" },
									t("autoConflict", { plugins: auto.conflictPlugins.join("、") }),
								)
							: auto?.autoResume === true && Number(auto?.restartAt ?? 0) > 0
								// 倒计时已经由宿主投递为对话消息；面板不再重复一条横幅。
								? null
							: lastAuto !== null
									? h(
											"div",
											{ className: "dpb-banner " + (lastAutoBad ? "bad" : "ok") },
											h("span", { className: "dpb-banner-text" }, lastAutoText),
											h(
												"button",
												{
													type: "button",
													className: "dpb-mini",
													onClick: () => {
														if (typeof onAckAutoBanner === "function") onAckAutoBanner();
													},
												},
												t("autoFailureAck"),
											),
										)
									: null,
					confirmAuto
						? h(
								"div",
								{ className: "dpb-confirm", onClick: () => setConfirmAuto(false) },
								h(
									"div",
									{
										className: "dpb-confirm-card",
										onClick: (event) => event.stopPropagation(),
									},
								h("div", { className: "dpb-confirm-title" }, t("autoResumeConfirmTitle")),
								h("div", null, t("autoResumeConfirm")),
									h(
										"div",
										{ className: "dpb-confirm-actions" },
										h(
											"button",
											{ type: "button", className: "dpb-mini", onClick: () => setConfirmAuto(false) },
											t("autoResumeConfirmCancel"),
										),
										h(
											"button",
											{
												type: "button",
												className: "dpb-primary dpb-mini",
												disabled: busy,
												onClick: () => {
													setConfirmAuto(false);
													void onToggleAutoResume?.(true);
												},
											},
											t("autoResumeConfirmOk"),
										),
									),
								),
							)
						: null,
					confirmResume
						? h(
								"div",
								{ className: "dpb-confirm", onClick: () => setConfirmResume(false) },
								h(
									"div",
									{ className: "dpb-confirm-card", onClick: (event) => event.stopPropagation() },
									h("div", { className: "dpb-confirm-title" }, t("resumeConfirmTitle")),
									h("div", null, t("resumeConfirmText", { n: interrupted.length })),
									h(
										"div",
										{ className: "dpb-confirm-actions" },
										h("button", { type: "button", className: "dpb-mini", onClick: () => setConfirmResume(false) }, t("resumeConfirmCancel")),
										h(
											"button",
											{
												type: "button",
												className: "dpb-primary dpb-mini",
												onClick: () => {
													setConfirmResume(false);
													onResume(interrupted.map((item) => item.id));
												},
											},
											t("resumeConfirmOk"),
										),
									),
								),
							)
						: null,
					result === null || settingsOpen
						? null
						: h(
								"div",
								{ className: "dpb-result " + (result.bad ? "bad" : "ok") },
								result.text,
							),
					error === null || settingsOpen ? null : h("div", { className: "dpb-error" }, error),
					notice === null || settingsOpen ? null : h("div", { className: "dpb-notice" }, notice),
					h("div", { className: "dpb-body" }, settingsOpen ? settingsBody : body),
					settingsOpen
						? null
						: h(
								"div",
								{ className: "dpb-foot" },
								h(
									"span",
									{ className: "dpb-summary" },
									auto?.pendingRestart === true || Number(auto?.restartAt ?? 0) > 0
										? t("autoRestarting")
										: t("selected", { n: items.length }),
								),
								h(
									"div",
									{ className: "dpb-foot-actions" },
									busyAction === "undo"
										? h(
												"span",
												{ className: "dpb-jumping dpb-undoing", "aria-live": "polite" },
												t("undoing"),
												h(
													"span",
													{ className: "dpb-dots", "aria-hidden": "true" },
													h("i", null),
													h("i", null),
													h("i", null),
												),
											)
										: null,
									h(
										"button",
										{
											type: "button",
											className: "dpb-secondary",
											disabled: busy || undoCount === 0,
											title: undoCount === 0 ? t("nothingToUndo") : undefined,
											onClick: () => onUndo(),
										},
										t("undo"),
									),
									h(
										"button",
										{
											type: "button",
											className: "dpb-secondary",
											disabled: busy || items.length === 0,
											onClick: () => onDismissAll(items.map((item) => item.id)),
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
											onClick: () => {
											if (interrupted.length > 1) setConfirmResume(true);
											else onResume(interrupted.map((item) => item.id));
										},
										},
										resumeButtonLabel(t, busy, busyAction, interrupted.length),
									),
								),
							),
				),
			);
		}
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