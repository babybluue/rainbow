# 檐上

桌面上的一层透明、点击穿透的天气。雪落在每扇窗口的上沿和屏幕底部，会慢慢堆起来；雨打在窗沿和玻璃上，溅开、起涟漪，再顺着玻璃往下淌；风会把雨丝和雪片吹斜。积雪多了，可以叫清雪车沿窗沿把雪推下去。

英文界面在设置页右上角切换。项目仓库：[babybluue/rainbow](https://github.com/babybluue/rainbow)。

雪、雪花和清雪车直接移植自 [Frostline](https://github.com/Yvsleyen00941/Frostline)（MIT，版权声明在 `NOTICE-FROSTLINE` 和 `src/engine/fl/`）。雨、分属雨雪的风、以及声音是檐上自己的。Windows 上每个显示器一块叠加层，窗口坐标用该显示器的物理像素比换成 DIP；叠加层是点击穿透的工具窗口，光标用 `GetCursorPos` 每帧读取。

## 运行

需要 Node.js 20 或更新。在 **Windows 桌面**上运行，不要在 WSL 里开这个窗口。

```bash
pnpm install
pnpm start
```

`pnpm` 10 默认不跑依赖的安装脚本。仓库里已经允许 `electron` 和 `koffi` 编译（`package.json` 的 `pnpm.onlyBuiltDependencies`，以及 `.npmrc`），这样新装不会再出现 “Electron failed to install correctly”。没有锁死 pnpm 的小版本，10.26 可以直接装。也可以用 `npm install`。

`npm start` 会打开设置窗口，并在托盘留下图标。关掉设置窗口不会退出，从托盘可以再打开。

只看效果、不枚举真实窗口：

```bash
npm run demo
```

浏览器打开 `http://127.0.0.1:8741/dev/harness.html`。演示里的窗口可以拖。场景参数：

- `?scene=snow&ui=0`
- `?scene=rain&ui=0`
- `?scene=rain-wind&ui=0`
- `?scene=snow-wind&ui=0`
- `?scene=plow&ui=0`

在演示页上移动鼠标会拨开雪片和雨丝；快速划过积雪会把雪扫下去，划过玻璃上的水滴会把它溅开。

`pnpm test`（或 `npm test`）检查互斥规则和积雪、降雨、刮风、清雪、鼠标。

## 规则

- 雨和雪不会同时出现。打开其中一个会关掉另一个。
- 风不是单独的一项。下雪和下雨各自有风力开关、风力大小和风向，只在那种天气开着的时候生效。
- 以前保存过单独的“刮风”时，会同时记到雨和雪的风里。

声音是 Web Audio 合成的，不需要音频文件，断网也能响。雨声跟随降水强度，风声跟随风力，清雪车出动时有很低的引擎声。

## 设置

设置页分成五块：

| 区块 | 可以调什么 |
| --- | --- |
| 天气 | 下雪 / 下雨，降水强度。雨和雪各自的风：开关、风力、风向（自然、向左、向右） |
| 声音 | 音量，清雪车引擎声 |
| 积雪 | 堆积速度，窗沿厚度，地面厚度，下雨时是否融化，一键融化 |
| 清雪车 | 自动出动和间隔（15 / 30 / 60 / 120 分钟），车速，立即出动 |
| 画面 | 玻璃水滴，涟漪，画质（流畅 / 均衡 / 省电） |

清雪车从窗沿一端开到另一端：轮子在转，车顶有琥珀色警灯，前面有车灯，铲刀把雪堆到车头，扬起雪粉，车尾冒烟，到头后把雪块甩下去。地上的车更大一号。

## Windows 安装包

在能访问网络的机器上：

```bash
npm run dist:win
```

产物是 `dist/Eaves-Windows-x64-Portable.exe`。没有代码签名，SmartScreen 可能提示“仍要运行”。

## 限制

- Windows 10/11 会通过 Win32 / DWM 读取窗口位置和大小，不读取窗口内容。
- Linux 若装了 `wmctrl` 会用它列窗口，没有叠放顺序。macOS 目前只在屏幕底部堆雪。
- 叠加层要盖住整个桌面，所以请在 Windows 本机运行，而不是 WSL。
- 演示页用假窗口，方便在没有桌面枚举的环境里看效果。
