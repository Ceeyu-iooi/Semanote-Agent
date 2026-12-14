# 双模型生产候选服务

生产仅对 80 码点以内的短文运行 UIE Base，长文走 HanLP 2。

使用 [HanLP 2.1.8](https://hanlp.hankcs.com/docs/api/hanlp/pretrained/mtl.html) 的 20220626 ELECTRA Small 多任务模型 ner/msra 提议人名、地名、机构，[PaddleNLP UIE Base v1.1](https://github.com/PaddlePaddle/PaddleNLP/tree/develop/slm/model_zoo/uie) 提议组织机构名、时间、金额。Base 复用 NumPy 推理实现，尚未和原生 Paddle 逐分数校准。构建入口 Dockerfile 使用 dual-requirements.txt 与 fetch-dual.py，校验上游模型摘要，仅服务器构建时下载，不随仓库分发。模型适用范围及许可遵循各自上游，重新分发前另核验。详见[部署](../../docs/server-deployment.md)。

以下仅供旧 Mini 离线回归，生产不走这条路径。

## UIE Mini 本地候选实验

本机默认关闭；旧版通过 Compose 侧车启用，不增加公网监听口。它仅提议显式时间和金额的 Unicode 码点区间；Node 从原文反取、验证边界和类别，随后作为候选交给现有标注模型。它不能把关系、事件或实体图层直接保存为成功。勾选了命名实体的任务会调用这个候选服务，超过 480 码点、超时、不可用或本地服务正忙时都使用常规路径。模型只监听 `127.0.0.1:8089`，不要将它发布到公网。

## CPU 兼容与回归

旧版使用 PaddlePaddle 3.2.2，在无 AVX 的 x86-64 环境可在导入阶段触发非法指令（退出码 132），此时尚未监听 8089。现用 NumPy、SciPy 和 WordPiece 分词器直接运行同一套 UIE Mini v1.1 权重：六层 ERNIE、自注意力、起止概率和原文码点区间。没有用正则结果代替模型预测。只支持这组固定摘要的模型，不接受请求指定权重或文件路径。

镜像构建阶段以非 root 身份断网运行 `test_mini_cpu.py`。它核对离线参考样例的区间与分数、含 emoji 和 CRLF 的重复句、无实体及摘要拒绝。示例用于兼容回归，不是质量评估。部署流程还会在切换 Web 前后分别用原有 Node 探针核对真实的时间和金额候选。

## 隔离试用

1. 使用 Linux x86_64、Python 3.12，在项目之外建虚拟环境；安装 `tools/uie/requirements.txt`。不要求前端用户装 Python。
2. 仅从 [PaddleNLP Taskflow 官方资源表](https://paddlenlp.readthedocs.io/en/stable/_modules/paddlenlp/taskflow/information_extraction.html)下载 `uie-mini` v1.1 的模型，以及同资源表的配置、词表文件到本地目录。服务会在载入前校验 5 个文件的固定 SHA-256，不自动下载权重。不将权重、原文或本地配置提交到仓库，打包或分发前另确认许可。
3. 可先用 `UIE_TEST_MODEL_DIR=<模型目录> python tools/uie/test_mini_cpu.py` 做离线回归。运行 `python tools/uie/serve.py --model-dir <模型目录>`；启动后同一网络命名空间的 Semanote 后端设置 `SEMANOTE_UIE_HINTS=1` 再启动。留空或设为 0 即关闭，无需改数据库。
4. 选一篇公开或自拟短文本，在自动标注中勾选实体层。执行栏显示传给标注模型的新增 UIE 候选数量；0 也可能是规则已有同一候选。用原文位置和类型判断，不把候选数量当准确率。补跑仍是独立选项。

试用版的 HTTP 示例只接受回环请求，不接受浏览器 Origin。不要把两套模型和线程压进生产 web 容器的现有内存配额。若在容器测试，先为独立 worker 验证资源预算与同一回环网络；不要将 endpoint 改成互联网地址。
