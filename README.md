# AI Recording Card — Bluetooth Protocol & Reference Code

English | [中文](README_zh.md)

Connect to an Ai-M8 recording card, control recording, read device information, and download audio with your own BLE client. The hardware protocol does not require this repository's React Native panel or a particular App. Native applications, desktop tools, and other BLE centrals can implement it through GATT.

<img src="docs/assets/ai-m8.png" alt="Ai-M8 recording card" width="320" />

## Hardware capabilities

- Start, pause, resume, and stop recordings for meetings, interviews, lectures, and voice notes.
- List, download, and delete recordings stored on the card.
- Read battery, storage capacity, firmware, recording state, and device identity.
- Configure noise reduction and recording segmentation.
- Transfer files over BLE or through the device's Wi-Fi hotspot.
- Feed downloaded audio into your own transcription, summary, or translation pipeline.

Recording and file management are device functions. AI processing requires your own service or model. The example panel's live translation uses the **phone microphone**; live audio streaming from the card is not implemented here.

## Documentation

| Resource | Purpose |
| --- | --- |
| [BLE protocol guide](docs/protocol/BLE_PROTOCOL.md) | Frames, command payloads, responses, file transfer, and identity |
| [中文协议指南](docs/protocol/BLE_PROTOCOL_zh.md) | Chinese protocol guide |
| [Original specification](docs/protocol/vendor-protocol.docx) | Vendor Word document; compare with implementation notes |
| [Protocol codec](src/utils/protocol.js) | Framework-independent JavaScript packet builders and parsers |
| [Session reference](src/services/aiM8Ble.js) | Connection lifecycle, notifications, and BLE/Wi-Fi transfer |
| [Protocol tests](tests/protocol.test.js) | Packet examples and expected decoded values |

## Quick start with any BLE client

The reference device advertises as `Ai-M8`. A name is only a discovery hint; validate the GATT service. Other models and firmware need separate verification.

| Role | UUID |
| --- | --- |
| Primary service | `0000d0d0-0000-1000-8000-00805f9b34fb` |
| Command write | `0000d0d1-0000-1000-8000-00805f9b34fb` |
| Control notifications | `0000d0d3-0000-1000-8000-00805f9b34fb` |
| Offline audio notifications | `0000d0d4-0000-1000-8000-00805f9b34fb` |

1. Scan, connect, and discover the service and characteristics.
2. Select a supported write mode. Negotiate MTU where supported; Android and iOS do not expose identical APIs.
3. Subscribe to `D0D3` and wait for subscription completion.
4. Write the binary bytes `CA AC 01 00` to `D0D1`.
5. Decode `AC CA 01 <length> <payload>` from notifications. A successful platform write alone is not a device response.
6. Send control commands sequentially. Subscribe to `D0D4` before downloading audio.

Send **binary bytes**, not the ASCII characters of a hex string. Buffer control notifications: frames may be fragmented or combined.

| Action | Request bytes (hex) |
| --- | --- |
| Device information | `CA AC 01 00` |
| File list | `CA AC 02 00` |
| Start / stop recording | `CA AC 04 00` / `CA AC 05 00` |
| Pause / resume recording | `CA AC 06 00` / `CA AC 07 00` |
| Recording state | `CA AC 0D 00` |
| Cancel transfer | `CA AC 09 00` |
| Full device identity | `CA AC 52 01 00` |

Responses are command-specific. See the protocol guide before interpreting payloads.

### Use the codec without React Native

```js
const { COMMAND, buildRequest, createControlFrameDecoder, parseDeviceInfo }
  = require('./src/utils/protocol');

const decoder = createControlFrameDecoder();
const request = buildRequest(COMMAND.DEVICE_INFO); // Uint8Array: CA AC 01 00
// Write request to D0D1 using your BLE library.
function onControlNotification(hexString) {
  for (const frame of decoder.push(hexString)) {
    if (frame.command === COMMAND.DEVICE_INFO) {
      console.log(parseDeviceInfo(frame.payload));
    }
  }
}
// Convert D0D3 notifications to hex strings and pass them to this function.
```

## Audio, storage, and compatibility

Downloaded recordings are ADTS AAC (`.aac`). Append binary audio in order and verify total size before publishing a complete file. Read capacity from `0x01`; do not hardcode it. One captured card reports `7,862,240 KB` (about `7.5 GiB`, an 8 GB class device), not a specification for every card.

Wi-Fi transfer obtains hotspot credentials through `0xF3` and uses TCP. The reference default is `192.168.10.1:22000`, configurable for other devices, not a universal endpoint.

`0x52` identity reading is implemented. `D0D2` live audio, nonzero-offset resume, formatting, factory reset, and firmware updates are not implemented here. Accepting an offset in a builder does not prove firmware resume support. No application-layer BLE authentication exchange is implemented here; verify pairing and security requirements on target firmware.

## Repository layout

```text
docs/protocol/             Bilingual guides and original specification
docs/assets/               Product and contact images
src/utils/protocol.js      Portable packet codec
src/services/              Device sessions and optional cloud-service examples
src/components/            Optional React Native UI
src/assets/                Runtime UI assets
specs/                     Native contracts used only by the RN example
tests/                     Protocol and application regression tests
vendor/                    Dependency archive used by the RN example
App.tsx / index.js         Existing RN entry points
```

Run `node --test tests/protocol.test.js` for the codec or `npm test` for all tests. Protocol tests do not require a mobile build. The RN example is not a standalone hardware SDK or a prerequisite for card access; its bridges and cloud APIs are application-specific. Existing entry points are preserved.

Generated bundles, source maps, ZIP releases, and `node_modules` are excluded from the current source tree. Historical commits may still contain previous release files.

## Contact
Shop:

https://www.doiting.com/product/audio-recording-card/

Email:

lihonggang@doit.am

YOUTUBE:

https://www.youtube.com/watch?v=C_N8MEPzxOk

WeChat:

![WeChat](docs/assets/wechat.jpg)
