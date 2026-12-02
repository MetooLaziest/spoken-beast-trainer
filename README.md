# 口语驯兽师 · Spoken Beast Trainer

用声音带怪兽去冒险，也把读过的词句带回来。伙伴出击时，读一个单词可以轻击，读完整句可以重击。对手反击时，招式决定你必须读哪道题才能闪避。游戏致敬传奇精灵训练家 Ash（小智），沿用《回声原野》的怪兽和场景美术。

![口语驯兽师的全屏冒险画面](docs/arena.webp)

[下载 Android ARM64 演示版](https://github.com/MetooLaziest/spoken-beast-trainer/releases/latest) · [原作《回声原野》](https://github.com/MetooLaziest/echo-wilds)

## 玩一场

打开游戏，看到「正在听」后说 **「开始冒险」**。桌面浏览器首次需要点「开启语音」并允许录音。每句说完稍作停顿，麦克风会持续监听。「已收到声音」表示检测到发声，「正在判断」表示正在识别；显示「已录入」才会增加练习次数。

- **出击**　直接读屏幕上任意一道题。单词造成 14 点伤害，整句造成 28 点。
- **回避**　对手轻击时指定一个单词，读对后受到 5 点伤害。对手重击时指定一个句子，读对可以完全闪开。窗口结束仍未答对会受到本次攻击的完整伤害。
- **难度**　六档对手对应三档教材。例如初阶读 *Stone* 或 *Stay safe.*，后面会遇到 *Camouflage* 和 *Find protection before the thunderstorm reaches us.* 对手越强，体力和攻击力越高，重招也更频繁。
- **练习本**　说「打开练习本」，最近需要重练的题排在前面。说「下一条」选题、「开始跟读」练习，或说「返回营地」。次数、成功次数、最近结果按语种保存在本机。
- **嘈杂场地**　说「开启专注」。先说「伙伴听我说」，停顿一下，在六秒内开始下一句，一次唤醒处理一次指令或练习。说「普通模式」恢复。系统先估计底噪，过滤低频隆隆声、短促冲击和低可信片段。远处人声仍可能触发监听指示，多人同时开口时可能误判。

首版提供 32 条英语和 24 条日语教材、3 只伙伴与 3 种异色野生形态。英语是默认课程。说「切换日语」或「切换英语」即可切换教材；游戏操作口令统一使用普通话。

| 想做什么 | 可以说 |
| --- | --- |
| 开始、暂停、继续 | 开始冒险、暂停战斗、继续战斗 |
| 听当前题目 | 听示范、听单词、听句子 |
| 进入复习 | 打开练习本、下一条、上一条、开始跟读 |
| 回到营地或换伙伴 | 返回营地、更换伙伴 |
| 查看其他操作或停止收音 | 语音帮助、关闭帮助、关闭麦克风 |

## 免费离线语音

ASR 使用 Vosk，在本地识别内容、核对词序和逐词置信度；未知词、漏词、调序和低置信度会影响判定。这提供词句可懂度反馈，逐音素诊断和口音打分超出本版范围。普通话导航、英语和日语都有独立模型。游玩没有按次费用，不需要 API Key。试听直接播放随游戏附带的示范音频。原始录音仅在处理期间位于内存，存档只保留教材 ID 和练习结果。[模型与许可证](licenses/NOTICE.md)

## 在电脑运行

需要 Python 3.10 或 3.11 和可用的麦克风。首次安装依赖和获取模型需要网络，之后可以离线玩。

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python tools/fetch.py
python server.py
```

打开 [本机游戏](http://127.0.0.1:8767)。桌面录音在你的电脑上处理，服务只监听回环地址。若只玩英语，可分别执行 `python tools/fetch.py --lang en` 和 `python tools/fetch.py --lang zh` 下载课程和普通话操作模型。

## 机器人胸屏 Demo

发布包面向采用 RK3568 胸屏、Orin 与机身音频桥的 ARM64 小方。APK 内含三套识别模型，和原作并排安装。胸屏运行游戏及识别引擎，Orin 连接机身麦克风阵列并将教材音频送到机身扬声器。首次系统录音授权后，进入游戏会自动监听。切到后台会释放录音。

在能够访问胸屏的 Orin 上下载发布页的 APK 和音频配套包，确保原机身媒体桥已经就绪。使用源码目录也可以直接运行配对脚本。用实际 ADB 序列号替换 SERIAL。配对脚本生成本应用的本地凭据，启用独立的 `spoken-beast-trainer-mic.service`。示范音频来自此版本的 `web/audio/`。

```sh
tar -xzf spoken-beast-robot-audio.tar.gz
adb -s SERIAL install -r spoken-beast-trainer-arm64.apk
sh android/orin-mic/pair.sh SERIAL
adb -s SERIAL shell am start --display 0 -n org.spokenbeast.trainer/.MainActivity
```

源码构建需要 JDK 17、Android Platform 35、Build Tools 35、Python 3、Bash 与 zip/unzip。设置 `JAVA_HOME` 和 `ANDROID_HOME` 后运行 `bash android/build.sh`。依赖和模型下载后会校验 SHA-256。输出为 `dist/spoken-beast-trainer-arm64.apk`，使用本机 Android debug key 签名。

## 共建

欢迎通过 Pull Request 添加课程、怪兽或演示音频。教材在 `web/en.json` 和 `web/ja.json`；每条包含 ID、文字、释义、攻防场景、单词或句子、难度 1–3。日语教材另附假名和模型分词。相同 ID 的 WAV 放在 `web/audio/`。请标明新素材的创作者和可分发授权。

运行 `node --test tests/*.test.mjs` 验证题库、攻防规则、词句匹配和噪声筛选。游戏源码与原作美术使用 MIT 许可证，语音组件归属见 [第三方声明](licenses/NOTICE.md)。
