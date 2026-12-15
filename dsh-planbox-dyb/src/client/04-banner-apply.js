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

		function RestartBanner(props) {
			const t = typeof props?.t === "function" ? props.t : fallbackT();
			const [auto, setAuto] = React.useState(null);

			React.useEffect(() => {
				let alive = true;
				let timer = null;
				let pickup = null;
				let at = 0;
				const schedule = () => {
					if (!alive || timer !== null || at <= 0) return;
					// 只在倒计时临近时唤醒一次，不做常驻轮询。
					timer = window.setTimeout(() => {
						timer = null;
						void load();
					}, Math.max(500, at - Date.now() + 800));
				};
				// Desktop 桥必须由页面调起：宿主写 desktopBridge 后没有推送通道，
				// 只能在页面可见时低频拾取一次（不参与重启判断，只负责把桥接住）。
				const startPickup = () => {
					if (pickup !== null) return;
					pickup = window.setInterval(() => {
						if (document.visibilityState === "visible") void load();
					}, 5000);
				};
				const stopPickup = () => {
					if (pickup === null) return;
					window.clearInterval(pickup);
					pickup = null;
				};
				const load = async () => {
					pingBridge();
					try {
						const data = await request(`${API}/state`);
						if (!alive) return;
						if (typeof data?.bootId === "string") announceBoot(data.bootId);
						checkHotReload(data);
						at = Number(data.restartAt) || 0;
						hostDesktopHint = data.desktop === true;
						setAuto({
							autoResume: data.autoResume === true,
							desktop: data.desktop === true,
							restartAt: at,
							pendingRestart: data.pendingRestart === true,
							bridgeReady: data.bridgeReady === true,
							bridgeAt: Number(data.bridgeAt) || 0,
						});
					} catch {
						/* 网络抖动忽略；下一次桥拾取再试 */
					}
					schedule();
				};
				void load();
				startPickup();
				const onChanged = () => void load();
				const onVisible = () => {
					if (document.visibilityState === "visible") {
						void load();
						startPickup();
					} else {
						stopPickup();
					}
				};
				window.addEventListener("dsh-planbox-dyb:changed", onChanged);
				document.addEventListener("visibilitychange", onVisible);
				return () => {
					alive = false;
					if (timer !== null) window.clearTimeout(timer);
					stopPickup();
					window.removeEventListener("dsh-planbox-dyb:changed", onChanged);
					document.removeEventListener("visibilitychange", onVisible);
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

			// 倒计时由宿主作为会话消息投递；客户端不再渲染全屏横幅或按钮。
			// 返回一个隐藏节点而不是 null：部分宿主对返回 null 的 overlay 不会挂载，
			// React effect 就不会运行，desktopBridge 永远接不住。
			return h("div", {
				className: "dpb-bridge-sentinel",
				"aria-hidden": "true",
				style: { display: "none" },
			});
		}

		const CLIENT_RUNTIME_KEY = Symbol.for("dsh-planbox-dyb:client-runtime");
		const BOOT_POLL_KEY = Symbol.for("dsh-planbox-dyb:boot-poll");

		// 页面级 boot 轮询必须是 window 单例：重复 apply 只能保留一份，旧的一份先停掉。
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
						message: String(message ?? "").slice(0, 400),
						stack: String(stack ?? "").slice(0, 1500),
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
			globalThis[KEY] = () => {
				window.removeEventListener("error", onError);
				window.removeEventListener("unhandledrejection", onRejection);
			};
		}

		function stopBootPoll() {
			const host = typeof window !== "undefined" ? window : globalThis;
			const current = host[BOOT_POLL_KEY];
			if (typeof current !== "function") return;
			host[BOOT_POLL_KEY] = null;
			try {
				current();
			} catch {
				/* 清理失败不阻塞新实例 */
			}
		}

		// 宿主热重载后页面需要重载一次：热重载会打断会话实时更新（实测「回复完成但界面不显示」），
		// 重载后从会话存储重放即可正常显示。用 sessionStorage 记住已处理过的热重载时刻，避免反复刷新。
		const HOT_RELOAD_KEY = "dsh-planbox-dyb:seenHotReloadAt";
		let hotReloadScheduled = false;
		function checkHotReload(data) {
			const at = Number(data?.hotReloadedAt ?? 0) || 0;
			if (at <= 0 || hotReloadScheduled) return;
			let seen = 0;
			try {
				seen = Number(window.sessionStorage?.getItem(HOT_RELOAD_KEY) ?? 0) || 0;
			} catch {
				/* sessionStorage 不可用时按未见过处理 */
			}
			if (at <= seen) return;
			try {
				window.sessionStorage?.setItem(HOT_RELOAD_KEY, String(at));
			} catch {
				/* 存不了就靠 hotReloadScheduled 防重入 */
			}
			hotReloadScheduled = true;
			window.setTimeout(() => {
				try {
					window.location.reload();
				} catch {
					hotReloadScheduled = false;
				}
			}, 800);
		}

		function startBootPoll() {
			stopBootPoll();
			if (typeof window === "undefined" || typeof window.setInterval !== "function") return;
			const host = window;
			const timer = host.setInterval(() => {
				if (document.visibilityState !== "visible") return;
				void (async () => {
					try {
						const data = await request(`${API}/state`);
						if (typeof data?.bootId === "string") announceBoot(data.bootId);
						checkHotReload(data);
					} catch {
						/* 页面关闭/重启中忽略 */
					}
				})();
			}, 5000);
			const stop = () => {
				host.clearInterval(timer);
				if (host[BOOT_POLL_KEY] === stop) host[BOOT_POLL_KEY] = null;
			};
			host[BOOT_POLL_KEY] = stop;
		}

		function apply(ctx) {
			pluginCtx = ctx;
			console.info(`[planbox-dyb] client v${CLIENT_VERSION}`);
			try {
				globalThis[CLIENT_RUNTIME_KEY]?.dispose?.();
			} catch {
				/* 旧实例清理失败不阻塞新实例 */
			}

			startBootPoll();
			installErrorReporter();
			let disposeBootPoll = null;
			if (typeof ctx.effect === "function") {
				disposeBootPoll = ctx.effect(() => () => stopBootPoll(), "planbox: boot poll");
			}

			globalThis[CLIENT_RUNTIME_KEY] = {
				dispose: () => {
					if (typeof disposeBootPoll === "function") {
						const dispose = disposeBootPoll;
						disposeBootPoll = null;
						try {
							dispose();
						} catch {
							/* 宿主清理失败不阻塞新实例 */
						}
					}
					stopBootPoll();
				},
			};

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
