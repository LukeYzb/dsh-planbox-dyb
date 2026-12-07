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
				// SSE：宿主到点写桥时主动推给页面，避免隐藏窗口时 5 秒定时器被节流。
				let source = null;
				try {
					if (typeof window.EventSource === "function") {
						source = new window.EventSource(API + "/events");
						for (const name of ["state", "bridge", "countdown", "clear"]) {
							source.addEventListener(name, () => void load());
						}
					}
				} catch {
					source = null;
				}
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
					if (source !== null) source.close();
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

			// 倒计时/等待桥期间播放静音音频：Chromium 通常不会冻结“可听”页面，
			// 从而让隐藏/最小化窗口也能及时收到 SSE 或执行定时器。
			React.useEffect(() => {
				const active =
					Number(auto?.restartAt ?? 0) > 0 ||
					auto?.bridgeReady === true ||
					auto?.pendingRestart === true;
				if (!active) return undefined;
				let ctx = null;
				let osc = null;
				try {
					const AudioCtor = window.AudioContext || window.webkitAudioContext;
					if (typeof AudioCtor === "function") {
						ctx = new AudioCtor();
						osc = ctx.createOscillator();
						const gain = ctx.createGain();
						// 极低增益：技术上在播放，实际听不到。
						gain.gain.value = 0.0001;
						osc.connect(gain);
						gain.connect(ctx.destination);
						osc.start();
						void ctx.resume?.().catch(() => {});
					}
				} catch {
					ctx = null;
					osc = null;
				}
				return () => {
					try {
						osc?.stop();
					} catch {
						/* 已停止 */
					}
					try {
						void ctx?.close?.();
					} catch {
						/* 已关闭 */
					}
				};
			}, [auto?.restartAt, auto?.bridgeReady, auto?.pendingRestart]);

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

