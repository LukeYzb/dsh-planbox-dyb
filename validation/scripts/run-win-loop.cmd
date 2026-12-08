@echo off
rem Windows 无人值守轮询：自动拉取、执行本设备任务、推送结果。
rem 用法：双击或 `validation\scripts\run-win-loop.cmd`
cd /d "%~dp0..\.."
node validation\scripts\validate-device.mjs --device win --loop --push
