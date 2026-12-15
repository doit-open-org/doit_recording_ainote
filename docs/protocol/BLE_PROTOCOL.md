# Ai-M8 BLE Protocol Guide

[Home](../../README.md) · [中文](BLE_PROTOCOL_zh.md)

This guide documents the behavior implemented in [protocol.js](../../src/utils/protocol.js) and [aiM8Ble.js](../../src/services/aiM8Ble.js). It is a practical subset, not a claim that all vendor commands or firmware variants are supported. The [original specification](vendor-protocol.docx) remains available.

## Transport and framing

Discover service `D0D0`; write commands to `D0D1`, subscribe to control notifications on `D0D3`, and subscribe to offline file bytes on `D0D4`. Expand short UUIDs with `0000xxxx-0000-1000-8000-00805f9b34fb`. Verify characteristic properties and subscription completion.

```text
Request:  CA AC CMD LEN PAYLOAD...
Response: AC CA CMD LEN PAYLOAD...
```

CMD and LEN are each one byte; LEN counts payload bytes only. This implementation does not append a checksum or terminator. Multi-byte integer fields below are unsigned big-endian. All hex values in this guide represent binary bytes.

Reassemble fragmented control frames and decode consecutive frames. Audio notifications on D0D4 are raw file data, not this control-frame structure. Use one outstanding control transaction at a time and discard replies belonging to an obsolete connection.

## Commands

| Cmd | Request payload | Function / 功能 |
| --- | --- | --- |
| `01` | Empty / 空 | Device information / 设备信息 |
| `02` | Empty / 空 | File list / 文件列表 |
| `03` | `YY MM DD hh mm ss` (6 bytes) | Local time; year minus 2000 / 本地时间，年份减 2000 |
| `04` | Empty / 空 | Start recording / 开始录音 |
| `05` | Empty / 空 | Stop and save / 结束并保存 |
| `06` | Empty / 空 | Pause / 暂停 |
| `07` | Empty / 空 | Resume / 继续 |
| `08` | 14-byte ASCII filename + uint32 BE offset | Download / 下载 |
| `09` | Empty / 空 | Stop transfer / 停止传输 |
| `0A` | 14-byte ASCII filename | Delete device file / 删除设备文件 |
| `0D` | Empty / 空 | Recording information / 录音信息 |
| `0E` | 1 byte: `00/01/02/03` | Split: 30/60/120/180 minutes / 分段分钟数 |
| `0F` | 1 byte: `00/05/0A/0F` | Noise reduction: off/low/medium/high / 降噪关、低、中、高 |
| `10` | `00` in this implementation / 当前实现 | Set phone type / 设置手机类型 |
| `44` | Device notification / 设备通知 | Device status / 设备状态 |
| `52` | `00` | Full manufacture identity / 完整设备标识 |
| `F3` | `01` enable, `00` disable | Wi-Fi hotspot / 热点开关 |

Start, stop, pause, and resume replies also carry recording information on supported firmware; physical button actions may produce the same notifications. Do not treat a transport write callback as confirmation of a recording state transition. Device deletion is separate from downloading; retain the original unless the caller explicitly requests deletion.

## Device information: 0x01

Request: `CA AC 01 00`. The parser requires at least 52 payload bytes. Offsets below start at the payload, excluding the four-byte frame header.

| Offset | Size | Meaning |
| --- | --- | --- |
| 0 | 4 | Total storage, KB |
| 4 | 4 | Free storage, KB |
| 8 | 1 | Charging: 1 = yes |
| 9 | 1 | Battery percentage |
| 10 | 1 | Device recording-state field |
| 11–13 | 3 | Firmware major/minor/patch |
| 14 | 1 | USB enabled |
| 15 | 1 | Recording type |
| 16 | 1 | Indicator light enabled |
| 17–37 | 21 | Model area; preserve raw bytes if not needed |
| 38 | 1 | Auto-shutdown minutes |
| 39 | 1 | Noise-reduction level |
| 40 | 1 | Voice-control flag |
| 41 | 1 | Recording split setting |
| 42–51 | 10 | Not interpreted by this implementation |

Do not reuse 0x0D's status mapping blindly for other status fields. For 0x44 notifications, the current parser requires 37 bytes and reads charging at 0, battery at 1, recording type at 3, ANC at 5, voice-control at 6, split at 8, total/free KB at 9/13.

## File list and recording state

A 0x02 file entry has at least 24 payload bytes:

| Offset | Size | Meaning |
| --- | --- | --- |
| 0 | 1 | Entry marker: 0 |
| 1–14 | 14 | ASCII filename, typically YYYYMMDDhhmmss, without extension |
| 15–18 | 4 | File size, bytes |
| 19–22 | 4 | Duration, seconds |
| 23 | 1 | Recording type; the UI maps 0 to call and other values to note |

For one-byte 0x02 payloads, `02` ends the list and `01` indicates failure; `00` alone does not end the list.

Captured example:

```text
ACCA02180032303236303931353130323131350001B22D0000001B00
filename = 20260915102115
size = 111149 bytes
duration = 27 seconds
type = 0
```

For 0x0D, the current parser maps a 24-byte-or-longer payload with byte 0 = 0 to recording, byte 0 = 2 to paused, and other values to idle. Short payloads are treated as idle with no file by the reference parser. Bytes 1–23 share the file-record layout. For 0x04/05/06/07, the command identifies start/stop/pause/resume, so byte 0 must not be interpreted using 0x0D's rule.

## Download over BLE

1. Get the filename and expected size from the file list; do not include `.aac` in the request.
2. Subscribe to D0D4.
3. Send 0x08 with a 14-byte ASCII filename and a four-byte big-endian offset. The example always downloads from offset zero.
4. Wait for the original five-byte start payload: `00 <uint32 size>`.
5. Append D0D4 audio bytes to a temporary file, in order.
6. On `AC CA 08 01 02`, drain pending data writes and verify the received size against the expected size before finalizing `.aac`.
7. To cancel, send `CA AC 09 00` and stop accepting data for that transfer.

Example request for `20260915102115` at offset zero:

```text
CAAC0812323032363039313531303231313500000000
```

Do not rename partial files as completed recordings. Nonzero-offset resume is not verified by this example. To delete a completed recording explicitly, use 0x0A with its 14-byte filename; the current implementation expects a one-byte zero success response.

## Identity: 0x52

Request: `CA AC 52 01 00`. The parser accepts either exactly 18 identity bytes or 19 bytes beginning with a zero success prefix.

| Identity offset | Size | Meaning |
| --- | --- | --- |
| 0–1 | 2 | Manufacturer field |
| 2–7 | 6 | MAC field |
| 8–17 | 10 | Printable ASCII serial number |

`manufacture` is the uppercase hexadecimal representation of all 18 bytes, not only the serial number. Preserve the full value. iOS peripheral identifiers and OS BLE addresses are not substitutes for this field.

## Wi-Fi transfer

Enable with `CA AC F3 01 01`. The current parser expects a zero success byte followed by ASCII `SSID,password` (optional trailing NUL bytes). Connect to that hotspot and establish a TCP socket. The reference endpoint defaults to `192.168.10.1:22000`; configure it for the target firmware.

The reference implementation sends file request frames over TCP and parses control headers, the announced size, audio bytes, and completion separately. TCP reads are a stream, not packet boundaries: do not save the entire socket stream as AAC. See `handleWifiControlBytes` and the Wi-Fi receive logic in [aiM8Ble.js](../../src/services/aiM8Ble.js).

Serialize recording and transfer operations. When closing fast transfer, send `CA AC F3 01 00` over BLE and release the local socket/network connection. A failed close must not be silently treated as success. Switching transport restarts the unfinished file in this implementation.

## Validation checklist

- First connection and reconnection both wait for services and notifications.
- Command replies and physical-button state updates are handled.
- Empty lists, multiple entries, fragmented frames, and disconnects are handled.
- Downloaded size matches the expected bytes; completed AAC plays correctly.
- Cancellation does not restart an old request; delete requires explicit intent.
- Wi-Fi stream framing, timeout, and close/retry are verified on target hardware.

`D0D2` live streaming format/start requirements, firmware upgrade, format/reset, and nonzero-offset resume need additional firmware confirmation or implementation. This repository does not establish support for arbitrary hardware commands.
