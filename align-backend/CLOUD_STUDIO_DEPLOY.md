# EchoArchive Align Backend — 腾讯云 Cloud Studio 部署与迁移指南

本指南用于在 **腾讯云 Cloud Studio（Linux + GPU 工作空间）** 上部署、更新及迁移 `align-backend` 服务，已收录所有国内网络环境下踩过的坑与一键绕过方案。

---

## 一、常用指令速查

### 1. 同步更新云平台后端代码（本地改完推 GitHub 后）

**本地 PowerShell 推送：**

```powershell
git add align-backend/; git commit -m "chore(align-backend): update backend"; git push origin main
```

**Cloud Studio 终端拉取更新（自动处理 `chmod +x` 权限位冲突）：**

```bash
cd /workspace/echo-archive && git checkout -- align-backend/start_cloudstudio.sh && git pull && chmod +x align-backend/start_cloudstudio.sh
```

### 2. 一步拉起后端

```bash
cd /workspace/echo-archive && chmod +x align-backend/start_cloudstudio.sh && ./align-backend/start_cloudstudio.sh
```

启动后在 Cloud Studio **「端口（Ports）」** 面板把 **`8765`** 设为 **「公开（Public）」**，复制生成的 `https://...` 地址填入 Vercel 前端即可。

---

## 二、换新课程 / 新工作空间快速部署指南（防踩坑版）

> 如果旧空间机时用完需要换新工作空间，按下面 **4 步** 即可在 2 分钟内完整复刻，全程避开国内下载被墙问题。

### 第 1 步：本地一键打包全部离线模型与词典

在本地 Windows PowerShell 运行一次打包（把 `tifa`、`separator` 元数据与权重、`unidic` 日语词典打成一个压缩包，省去在云端从 GitHub / AWS S3 下载失败的坑）：

```powershell
$stage = "$env:TEMP\echo_cs_models"
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path "$stage\separator","$stage\unidic" -Force | Out-Null

# 1. TIFA (~165 MB)
Copy-Item "D:\APP_Convenient\winui\backend\models\tifa" "$stage\tifa" -Recurse

# 2. Separator 权重 + 元数据 JSON（防 raw.githubusercontent.com 下载 0 字节报错 JSONDecodeError）
Copy-Item "D:\build\align-models\*" "$stage\separator\" -Recurse

# 3. UniDic 日语词典（防日本 AWS S3 下载断开导致日语对轴失败）
Copy-Item "D:\build\align-backend-venv\Lib\site-packages\unidic\dicdir" "$stage\unidic\dicdir" -Recurse

Compress-Archive -Path "$stage\*" -DestinationPath "$env:USERPROFILE\Desktop\echo_cs_models.zip" -Force
Remove-Item $stage -Recurse -Force
```

_(若只用 `fast` 预设不传 `hq` 模型，可把 `D:\build\align-models\model_bs_roformer_*.ckpt` 去掉，压缩包体积会小 ~610 MB。)_

### 第 2 步：新工作空间拉取代码并解压模型

1. 在新 Cloud Studio 终端克隆仓库：
   ```bash
   git clone https://github.com/LJK-sss/echo-archive.git /workspace/echo-archive
   ```
2. 把桌面的 `echo_cs_models.zip` 拖进 Cloud Studio 的 `align-backend/` 目录，然后解压到 `align-backend/models/`：
   ```bash
   mkdir -p /workspace/echo-archive/align-backend/models && unzip -o /workspace/echo-archive/align-backend/echo_cs_models.zip -d /workspace/echo-archive/align-backend/models/ && rm /workspace/echo-archive/align-backend/echo_cs_models.zip
   ```

### 第 3 步：一步启动（自动装依赖 + 下 Whisper + 挂 FFmpeg + 链接 UniDic）

```bash
cd /workspace/echo-archive && chmod +x align-backend/start_cloudstudio.sh && ./align-backend/start_cloudstudio.sh
```

脚本会自动：

- 通过国内镜像 `hf-mirror.com` 高速下载 `faster-whisper-large-v3`（约 3.09 GB，30 秒左右）；
- 安装 `requirements.txt`（含日语分词 `g2pflow[ja]`）；
- 自动将内置 `imageio-ffmpeg` 挂载到 `PATH`；
- 自动把 `align-backend/models/unidic/dicdir` 软链接进 `.venv` 的 `unidic` 目录；
- 启动 `uvicorn server.app:app --host 0.0.0.0 --port 8765`。

### 第 4 步：公开 8765 端口

在 Cloud Studio **「端口（Ports）」** 面板将 **`8765`** 设为 **「公开（Public）」**，把生成的 `https://...` 地址更新到 Vercel 前端即可。

---

## 三、常见报错与踩坑记录（已内置修复）

| 报错现象                                                                        | 原因                                                                       | 解决方案                                                                                    |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `FileNotFoundError: 'ffmpeg'`                                                   | Cloud Studio（TencentOS）默认未装系统 `ffmpeg`                             | `start_cloudstudio.sh` 已自动调用 `AlignConfig().ensure_ffmpeg_on_path()` 注入内置 `ffmpeg` |
| `JSONDecodeError: Expecting value`                                              | 国内访问 `raw.githubusercontent.com` 失败，生成了 0 字节模型元数据 `.json` | 随模型一起上传 `vr_model_data.json`、`mdx_model_data.json`、`download_checks.json`          |
| `TIFA 分窗对齐未生成任何有效 TextGrid`（日语 `ja`）                             | 缺少 `g2pflow[ja]` 或下载 `unidic-3.1.0.zip`（AWS S3）被断开               | `requirements.txt` 已改用 `g2pflow[ja]`；离线上传 `unidic/dicdir` 到 `models/unidic/dicdir` |
| `git pull` 报 `Your local changes to start_cloudstudio.sh would be overwritten` | 之前执行过 `chmod +x` 改变了文件权限位                                     | 先执行 `git checkout -- align-backend/start_cloudstudio.sh` 再 `git pull`                   |
