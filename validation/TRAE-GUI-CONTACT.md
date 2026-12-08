# 与 Trae 宝 / Trae IDE 助手通信的 GUI 方法（win 实测）

> 目的：不依赖插件、不依赖 Trae 内部 API，通过系统级 UI 自动化在 Trae 的聊天框里发消息并读回复。
> 适用：Windows（本文实测）；mac 见第二节等价做法。

## 一、Windows 实测步骤

### 1. 找到 Trae 主窗口

```powershell
# 从卸载注册表拿安装位置
Get-ChildItem "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" |
  ForEach-Object { $p = Get-ItemProperty $_.PSPath; if ($p.DisplayName -match 'Trae') { $p.DisplayName, $p.InstallLocation } }
# 进程
Get-Process -Name 'Trae CN' | Select-Object Id, MainWindowTitle, MainWindowHandle
```

用 `ShowWindow(hwnd, 9) + SetForegroundWindow(hwnd)` 把目标窗口带到前台。

### 2. 截屏定位聊天输入框

```powershell
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save("$env:TEMP\trae.png", [System.Drawing.Imaging.ImageFormat]::Png)
```

看截图找输入框坐标（1920×1080 下实测约 `(760, 855)`；不同布局要重新定位）。

### 3. 点击输入框

```powershell
[user32]::SetCursorPos($x, $y)
mouse_event(0x0002,0,0,0,[UIntPtr]::Zero)  # down
mouse_event(0x0004,0,0,0,[UIntPtr]::Zero)  # up
```

### 4. 写剪贴板（关键坑）

沙箱里 `Set-Clipboard` 会报 `ExternalException`；改用 Win32：

```powershell
OpenClipboard(IntPtr.Zero) → EmptyClipboard()
GlobalAlloc(0x0042, (len+1)*2) → GlobalLock
Marshal.Copy(text.ToCharArray(), 0, ptr, len); Marshal.WriteInt16(ptr, len*2, 0)
GlobalUnlock → SetClipboardData(13 /*CF_UNICODETEXT*/, h) → CloseClipboard
```

带 10 次重试，避免剪贴板被占用。

### 5. 粘贴并发送

```powershell
[System.Windows.Forms.SendKeys]::SendWait('^a')
[System.Windows.Forms.SendKeys]::SendWait('{DEL}')
[System.Windows.Forms.SendKeys]::SendWait('^v')
Start-Sleep -Milliseconds 700
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
```

### 6. 等回复、再截屏

等 20–25 秒，重复第 2 步截屏读回复。

## 二、macOS 等价做法

前提：给执行自动化的进程（DSH/Terminal）授权
**系统设置 → 隐私与安全性 → 辅助功能（Accessibility）**；否则 AppleScript 的按键会被静默拒绝。

```bash
# 1) 截屏（Retina 下坐标要乘 2；先跑一次看尺寸）
screencapture -x /tmp/trae.png

# 2) 激活 Trae 并粘贴
osascript <<'APPLESCRIPT'
tell application "Trae CN" to activate
delay 0.5
tell application "System Events"
  tell process "Trae CN"
    set frontmost to true
  end tell
  keystroke "v" using command down
end tell
APPLESCRIPT

# 3) 剪贴板写中文（mac 没有 Windows 的沙箱剪贴板问题）
printf '%s' '你好，Trae 宝！我是 mac 设备上的 DSH 助手。' | pbcopy

# 4) 点输入框：AppleScript 的 click at 需要辅助功能权限；
#    若不可用，装 cliclick（brew install cliclick）后：
#    cliclick c:760,855
#    或用 Python + Quartz（pyobjc）发 CGEvent 鼠标事件。

# 5) 发送
osascript -e 'tell application "System Events" to key code 36'   # Return
```

### mac 的坑

- **Retina 缩放**：`screencapture` 输出可能是 2x，点击坐标要与逻辑分辨率对齐（先截图量一下）；
- **AppleScript `keystroke` 中文**：直接 `keystroke "中文"` 可能被输入法吃掉；用 `pbcopy` + `Cmd+V`；
- **Electron 的 AX 树**：UIA/AX 往往拿不到聊天框元素，别指望 `set value of text area`，用坐标点击 + 剪贴板；
- **窗口可能多个**：先 `tell process "Trae CN" to set frontmost to true`，必要时按窗口标题切换；
- **首次会弹辅助功能授权**，要人工点允许。

## 三、验证

- 发送后截屏，应能看到自己的消息气泡和 Trae 的回复；
- 若输入框没反应：先确认点击坐标落在输入区（可用光标位置/截图差异判断），再确认辅助功能权限。

## 四、备注

- 这是“屏幕模拟操作”，不是 Trae 官方接口，窗口布局变化会失效；
- 与 `dsh-workbuddy-trae-qoder-connect` 插件无关：插件只提供模型调用，不提供聊天通道；
- 敏感内容不要发进去；自动化期间避免人工抢鼠标键盘。
