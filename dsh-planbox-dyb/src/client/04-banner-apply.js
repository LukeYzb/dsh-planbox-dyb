// 片段：04-banner-apply（由 scripts/build-client.mjs 拼接为 client.js，勿直接改产物）
		function RestartBanner(props) {
			const t = typeof props?.t === "function" ? props.t : fallbackT();
			const [auto, setAuto] = React.useState(null);
			const [clock, setClock] = React.useState(() => Date.now());
			const [busy, setBusy] = React.useState(false);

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
					try {
						const data = await request(`${API}/state`);
						if (!alive) return;
						if (typeof data?.bootId === "string") announceBoot(data.bootId);
						at = Number(data.restartAt) || 0;
						hostDesktopHint = data.desktop === true;
						setAuto({
							autoResume: data.autoResume === true,
							desktop: data.desktop === true,
							restartAt: at,
							pendingRestart: data.pendingRestart === true,
							bridgeReady: data.bridgeReady === true,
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

			const restartAt = Number(auto?.restartAt ?? 0);
			const seconds = restartAt > 0 ? Math.max(0, Math.ceil((restartAt - clock) / 1000)) : 0;

			// 宿主要求重启（desktopBridge 已写入）时，由页面把桥调起来——面板关着也生效。
			const bridgeFired = React.useRef(false);
			React.useEffect(() => {
				if (auto?.bridgeReady !== true || auto?.desktop !== true) return undefined;
				if (bridgeFired.current) return undefined;
				const restart = desktopRestartBridge();
				if (restart === null) return undefined;
				bridgeFired.current = true;
				try {
					restart();
				} catch {
					bridgeFired.current = false;
				}
				return undefined;
			}, [auto?.bridgeReady, auto?.desktop]);

			React.useEffect(() => {
				if (restartAt <= 0) return undefined;
				const timer = window.setInterval(() => setClock(Date.now()), 500);
				return () => window.clearInterval(timer);
			}, [restartAt]);

			if (auto === null) return null;
			if (restartAt <= 0 && auto.pendingRestart !== true && auto.bridgeReady !== true) return null;

			const restart = async () => {
				setBusy(true);
				try {
					const bridge = desktopRestartBridge();
					if (bridge !== null) {
						await bridge();
						return;
					}
					await request(`${API}/restart`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ action: "now" }),
					});
				} catch {
					/* 状态由下一轮轮询刷新 */
				} finally {
					setBusy(false);
				}
			};

			const cancel = async () => {
				setBusy(true);
				try {
					await request(`${API}/restart`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ action: "cancel" }),
					});
					setAuto((state) => (state === null ? state : { ...state, restartAt: 0 }));
					window.dispatchEvent(new CustomEvent("dsh-planbox-dyb:changed"));
				} catch {
					/* 忽略，等下一轮刷新 */
				} finally {
					setBusy(false);
				}
			};

			return h(
				"div",
				// 倒计时文本每秒更新：不能让读屏跟着每秒播报，文字节点设 aria-hidden，
				// 另放一段不变的 role=status 说明。
				{ className: "dpb-topbanner" },
				h(
					"span",
					{ className: "dpb-topbanner-text", "aria-hidden": "true" },
					restartAt > 0 ? t("autoRestartCountdown", { time: formatCountdown(seconds) }) : t("autoRestarting"),
				),
				h("span", { className: "dpb-sr-only", role: "status" }, t("autoRestartBannerLabel")),
				h(
					"button",
					{ type: "button", className: "dpb-topbanner-btn", disabled: busy, onClick: restart },
					t("autoRestartNow"),
				),
				h(
					"button",
					{ type: "button", className: "dpb-topbanner-btn ghost", disabled: busy, onClick: cancel },
					t("autoRestartCancel"),
				),
			);
		}

		const CLIENT_RUNTIME_KEY = Symbol.for("dsh-planbox-dyb:client-runtime");
		const BOOT_POLL_KEY = Symbol.for("dsh-planbox-dyb:boot-poll");

		// 页面级 boot 轮询必须是 window 单例：重复 apply 只能保留一份，旧的一份先停掉。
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
			},
		};
	},
});

