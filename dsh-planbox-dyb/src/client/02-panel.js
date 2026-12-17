// 片段：02-panel（由 scripts/build-client.mjs 拼接为 client.js，勿直接改产物）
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
