# 食序

食序是一款安卓饮食记录 App，根据 **R哥的傻瓜公式**，用晨起体重和当天的运动计划计算碳水、蛋白质和脂肪目标。你可以手输营养标签，也可以拍下餐盘，和 AI 核对菜品、份量后记入当天的饮食记录。

## 下载与安装

用 Android 8.0 及以上的手机下载安装包，打开 `shixu.apk` 并按系统提示安装。已有同签名版本的用户可以直接覆盖更新，保留本机的饮食记录。[下载最新版 APK](https://github.com/bigbigbabybaby/shixu/releases/latest/download/shixu.apk) · [查看版本说明](https://github.com/bigbigbabybaby/shixu/releases/latest)

## 每日目标

在「今日」输入体重，选好当天是否运动。三项营养分别累计，修改运动计划后会立即重算目标。下表中体重的单位是 kg。

| 当天计划 | 碳水目标 | 蛋白质目标 | 脂肪目标 |
| --- | --- | --- | --- |
| 休息日 | 体重 × 1.5 g/kg | 体重 × 1.5 g/kg | 40 g |
| 运动日 | 体重 × 2 g/kg | 体重 × 2 g/kg | 50 g |

例如体重 70 kg，休息日的碳水和蛋白质目标各为 105 g。绿叶菜本身可以跳过，炒菜油、酱汁或配料可另记。

## 记一餐

| 你掌握的信息 | 记录方式 |
| --- | --- |
| 包装标签或食物重量 | 在「记一餐」里选食物，或录入标签上每 100 g 的三项含量，再填实吃重量。保存后可在「我的食物」复用。米饭、面条要选与称重时一致的生熟状态。 |
| 食堂称重价格 | 可在份量栏直接输入「10 元/500 g，实付 4 元」，手机按实付金额 ÷ 标价 × 计价重量算出 200 g。 |
| 一碗、一勺或某款饮品 | 「AI 估算」接受菜名、做法和自然份量。饮品可以写明品牌、品名、杯型、温度和甜度，点「估算并记入」。 |
| 一张餐盘照片 | 「拍照记餐」支持拍照或从相册选图。可以告诉 AI「左上那格是豆腐」，也可手动调整各项克数、按价换算或取消某道菜，核对后点「确认记入」。 |
| 已在聊天里查过的食物 | 在「AI 聊天」的回答下选择餐次，点「记入这一餐」，或发消息「帮我把刚才这杯记入午餐」。 |

## 接入 DeepSeek API

手动记账、食物库和按价换算都能离线使用。要启用 AI 功能，请准备自己的 DeepSeek API Key。

1. 登录 DeepSeek 开放平台，进入 **API keys**，创建一把密钥并复制完整内容。[DeepSeek 密钥管理](https://platform.deepseek.com/api_keys)
2. 在平台查看 API 账户的可用余额，余额不足时按需充值。接口调用按该账户的实际用量计费。[DeepSeek 开放平台](https://platform.deepseek.com/) · [模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
3. 在手机上打开「食序 → AI 聊天 → 密钥设置」，粘贴密钥并保存。同一把密钥用于聊天、估算和照片识别，可从此入口更换或移除。
4. 在聊天中发一句「怎样按包装上的每 100 g 换算？」检查连接。遇到密钥错误可重新粘贴密钥。余额不足时可到开放平台充值，超时可检查手机网络后重试。

App 通过 HTTPS 直接访问 `POST https://api.deepseek.com/responses`，使用 Bearer 密钥认证。文字聊天和食物估算用 `deepseek-v4-pro`，品牌营养查询可调用联网搜索。拍照识别和后续的照片核对用支持图片输入的 `deepseek-flash`。[DeepSeek Responses API 文档](https://api-docs.deepseek.com/zh-cn/guides/responses_api/)

### 数据保存与传输

体重、饮食记录、食物库和聊天记录保存在应用的本地存储中。使用文字 AI 时会发送本次食物描述或相关对话。拍照时会发送所选图片的压缩版本，追问时还会发送之前的核对清单和相关对话。密钥用 Android Keystore 管理的密钥加密，保存在本机。卸载 App 或清除应用数据会删除本地记录。

## 单独调整配比

配比工具作为独立 Python 文件随源码提供。手机安装包使用上表的默认配比。单独下载脚本即可在电脑上试算，和 APK 分开下载。若要在手机上使用新配比，请下载完整源码，再应用设置并构建自己的 APK。[下载配比工具](https://github.com/bigbigbabybaby/shixu/releases/latest/download/ratios.py) · [查看脚本源码](tools/ratios.py)

用 Python 3 在脚本所在目录按 70 kg 试算。每组三个数字依次表示碳水（g/kg）、蛋白质（g/kg）、脂肪（g/日）。

```sh
python3 ratios.py --weight 70 --rest 1.7 1.6 42 --exercise 2.2 1.8 52
```

确认数值后，在项目根目录执行同一命令，将 `ratios.py` 换为 `tools/ratios.py` 并追加 `--apply`，即可更新源码中的默认配比。使用新 APK 打开历史日期时，会按新配比显示当天目标，已记录食物的摄入克数保持原值。

## 从源码构建

仓库的构建脚本支持 **Apple Silicon Mac**，使用 Python 3 标准库、JDK 17 和 Android SDK 34。在项目根目录运行以下命令，首次初始化会下载工具到项目目录，构建产物为 `build/shixu.apk`。

```sh
python3 scripts/project.py setup
.venv/bin/python scripts/project.py build
```

使用 VS Code 时可运行任务「食序 · 初始化本地环境」，然后按 `⌘⇧B` 构建。开启手机 USB 调试并连接电脑后，任务「食序 · 安装到安卓手机并启动」会完成安装。源码构建使用自己的应用签名，请私下备份 `.signing/`，后续更新需用相同签名才能覆盖安装。

## 营养数据与许可

内置参考值来自美国农业部 FoodData Central 的 SR Legacy 数据集，按 CC0 1.0 发布。可以在食物条目中点「查看参考来源」核对原始数据。包装食品请优先使用所购产品的标签值，AI 提供的份量与菜品营养值均为估算。[USDA FoodData Central](https://fdc.nal.usda.gov/)

项目代码使用 [MIT 许可证](LICENSE)。
