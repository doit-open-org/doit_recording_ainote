# AI 录音卡 — 蓝牙协议与参考代码

[English](README.md) | 中文

通过自己的 BLE 客户端连接 Ai-M8 录音卡，控制录音、读取设备信息并下载音频。硬件协议不要求使用本仓库的 React Native 页面或特定 App；原生应用、桌面工具及其他 BLE 中心设备，都可以通过 GATT 接入。

<img src="docs/assets/ai-m8.png" alt="Ai-M8 录音卡" width="320" />

## 硬件能力

- 开始、暂停、继续和结束录音，适用于会议、访谈、课堂和语音备忘录。
- 查询、下载和删除录音卡中的文件。
- 读取电量、存储容量、固件、录音状态和设备标识。
- 设置降噪等级和录音分段时长。
- 通过 BLE 或设备 Wi-Fi 热点传输文件。
- 下载音频后接入自己的转写、总结或翻译服务。

录音和文件管理属于硬件能力，AI 处理需自行接入服务或模型。示例页面的实时翻译使用**手机麦克风**，本仓库尚未实现录音卡实时音频推流。

## 文档导航

| 资料 | 用途 |
| --- | --- |
| [中文协议指南](docs/protocol/BLE_PROTOCOL_zh.md) | 帧格式、参数、回包、设备标识及文件传输 |
| [English protocol guide](docs/protocol/BLE_PROTOCOL.md) | 英文协议指南 |
| [设备原始协议](docs/protocol/vendor-protocol.docx) | 设备方 Word 文档，请与实现说明对照阅读 |
| [协议编解码](src/utils/protocol.js) | 不依赖 React Native 的 JavaScript 构包和解析函数 |
| [设备会话参考](src/services/aiM8Ble.js) | 连接、通知和 BLE/Wi-Fi 传输流程 |
| [协议测试](tests/protocol.test.js) | 示例报文与预期解析结果 |

## 使用任意 BLE 客户端快速接入

参考设备广播名称为 `Ai-M8`。名称仅用于辅助发现，不能保证协议兼容，连接后应校验 GATT 服务。其他型号和固件需单独验证。

| 用途 | UUID |
| --- | --- |
| 主服务 | `0000d0d0-0000-1000-8000-00805f9b34fb` |
| 指令写入 | `0000d0d1-0000-1000-8000-00805f9b34fb` |
| 控制通知 | `0000d0d3-0000-1000-8000-00805f9b34fb` |
| 离线音频通知 | `0000d0d4-0000-1000-8000-00805f9b34fb` |

1. 扫描、连接并发现上述服务和特征。
2. 选择特征支持的写入方式，平台支持时协商 MTU，不要假设 Android/iOS 接口完全相同。
3. 订阅 `D0D3` 并等待订阅完成。
4. 向 `D0D1` 写入二进制字节 `CA AC 01 00`。
5. 从通知中解析 `AC CA 01 <长度> <数据>`，系统写入成功不等于设备已经响应。
6. 串行发送控制指令，下载前额外订阅 `D0D4`。

发送的是**二进制字节**，不是十六进制文本的 ASCII 编码。控制通知可能分片或包含多帧，需要缓存并按长度拆帧。

| 操作 | 请求字节（十六进制） |
| --- | --- |
| 设备信息 | `CA AC 01 00` |
| 文件列表 | `CA AC 02 00` |
| 开始 / 结束录音 | `CA AC 04 00` / `CA AC 05 00` |
| 暂停 / 继续录音 | `CA AC 06 00` / `CA AC 07 00` |
| 录音状态 | `CA AC 0D 00` |
| 停止传输 | `CA AC 09 00` |
| 完整设备标识 | `CA AC 52 01 00` |

不同指令的回包格式不同，解析前请阅读协议指南。

### 独立使用编解码函数

```js
const { COMMAND, buildRequest, createControlFrameDecoder, parseDeviceInfo }
  = require('./src/utils/protocol');

const decoder = createControlFrameDecoder();
const request = buildRequest(COMMAND.DEVICE_INFO); // Uint8Array: CA AC 01 00
// 使用自己的 BLE 库，将 request 写入 D0D1。
function onControlNotification(hexString) {
  for (const frame of decoder.push(hexString)) {
    if (frame.command === COMMAND.DEVICE_INFO) {
      console.log(parseDeviceInfo(frame.payload));
    }
  }
}
// 将 D0D3 通知转换为十六进制字符串，传入上述函数。
```

## 音频、存储与兼容范围

下载录音为 ADTS AAC（`.aac`）。依次追加二进制音频，校验总大小后才标记为完整文件。容量通过 `0x01` 读取，不应为所有设备写死：已采集的一张卡返回 `7,862,240 KB`，约 `7.5 GiB`，对应标称 8 GB 等级，但这不是所有录音卡的统一规格。

Wi-Fi 快传通过 `0xF3` 获取热点信息并使用 TCP 传输。参考实现默认地址为 `192.168.10.1:22000`，支持配置，其他硬件不一定相同。

已实现 `0x52` 标识读取。示例尚未实现 `D0D2` 实时音频、非零偏移续传、格式化、恢复出厂和固件升级。构包函数接受偏移参数，不代表已经验证固件续传能力。当前没有应用层 BLE 鉴权交换，目标固件的配对和安全要求需单独确认。

## 仓库结构

```text
docs/protocol/             双语协议指南与原始设备协议
docs/assets/               产品及联系二维码图片
src/utils/protocol.js      可独立使用的协议编解码
src/services/              设备会话与可选云服务示例
src/components/            可选 React Native 页面
src/assets/                页面运行时资源
specs/                     仅供 RN 示例使用的原生接口声明
tests/                     协议和应用回归测试
vendor/                    RN 示例依赖归档
App.tsx / index.js         保持原位置的 RN 入口
```

执行 `node --test tests/protocol.test.js` 验证编解码，或执行 `npm test` 运行全部测试。协议测试不需要编译手机应用。RN 示例不是独立硬件 SDK，也不是连接录音卡的前置条件；其中的平台桥接和云接口属于应用自身实现，保留原入口以兼容现有使用者。

当前源码目录不再跟踪 bundle、source map、ZIP 发布包和 `node_modules`，历史提交仍可能包含旧发布文件。

## Contact

Email:

lihonggang@doit.am

YOUTUBE:

https://www.youtube.com/watch?v=C_N8MEPzxOk

WeChat:

![WeChat](docs/assets/wechat.jpg)
