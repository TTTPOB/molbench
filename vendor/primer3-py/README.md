# Maintained primer3-py 2.3.0

本包是 OpenCloning 使用的唯一 Primer3 Python 绑定源码，维护版本 **2.3.0+opencloning.1**。它基于[官方 2.3.0 sdist](https://pypi.org/project/primer3-py/2.3.0/#files) / [v2.3.0](https://github.com/libnano/primer3-py/tree/v2.3.0)，底层是该版本标注的 Primer3 2.6.1 派生实现。原作者、版权头、[GPL-2.0-or-later 许可证](<./LICENSE>)和 [klib 原许可](<./primer3/src/libprimer3/klib/khash.h>)保留。

保留范围是公共 Python/Cython 绑定、原设计/热力学扩展实际链接的 C 源和头、16 个必需参数文件及许可证。Python 扩展仍编译 [thalflex.c](<./primer3/src/libprimer3/thalflex.c>)；[thal.c](<./primer3/src/libprimer3/thal.c>)及其 [CLI 入口](<./primer3/src/libprimer3/thal_main.c>)供维护测试核对另一 C 路径，后端运行时使用同一个 Python 扩展。

## 构建与维护

在仓库根使用项目既有 uv 工作流：

```sh
uv sync --locked
uv run python -c "import sys, primer3; print(sys.executable); print(primer3.get_thermodynamic_limits())"
```

[uv sources](<../../pyproject.toml>)以非 editable path dependency 指向本包；[调用方声明](<../../services/algorithm-api/pyproject.toml>)要求准确维护版本。[标准 PEP 517 配置](<./pyproject.toml>)和 [扩展声明](<./setup.py>)构建上游同一组两个扩展。生成 C/对象文件进入临时构建目录。源修改后，如需强制舍弃旧 wheel 并重编本包，使用公开的包级缓存清理和重装命令：

```sh
uv cache clean primer3-py
uv sync --locked --reinstall-package primer3-py
```

以 `uv run` 报告的实际解释器和已加载扩展为准，不假定 uv 总使用目录内 `.venv`。既有服务进程加载的旧扩展需由服务协调者统一重启后更新。

## 编译能力与技术支持域

`primer3.__version__`、distribution 版本均为 `2.3.0+opencloning.1`。`primer3.get_thermodynamic_limits()`（亦位于 `primer3.thermoanalysis`）从当前已加载扩展的[共享编译头](<./primer3/src/libprimer3/thal_limits.h>)返回：

| 字段 | 含义 / 当前值 |
|---|---|
| `implementation_version` | `2.3.0+opencloning.1` |
| `max_alignment_length` | 两条**实际输入**中较短者的上限：1000 nt；不是实际配对碱基数 |
| `max_sequence_length` | 每条输入的上限：10000 nt |
| `max_loop` | 内部 / bulge loop 参数允许范围 0..30 |
| `parameter_set` | 支持证明所针对的固定默认表：`primer3-2.6.1-default` |

- 双链 THAL 要求每条输入 <=10000，且较短输入 <=1000。Hairpin / homodimer 的单条完整输入 <=1000。
- 最大 DP 为1000×10000格；仅两张 double 表就约160 MB。大输入的 HTTP/worker 时间预算由调用方协调，这个域不保证即时响应。
- 这是计算技术域，不是 DNA 的物理长度边界。长体系输出仍是 NN 单结构 / 两态估计，不是精确多态熔解曲线。内部/bulge loop 上限仍为30；上游 hairpin seed 对大于30的 loop 使用其30项值，未新增外推。
- `calc_tm` 保留上游策略：默认 `max_nn_length=60` 后转经验公式。调用方若要声明全长 NN，应显式设置域内 `max_nn_length` 并校验长度；THAL 上限不会自动改变这个独立 API 的方法。

发卡同样送入完整单链求解。原有 maxTm/外部结构选择可以选局部或多个较短结构，不能仅因输入由两段互补臂构成就断言全部预设 stem 必须成对。维护测试用确定性交替 GC stem 核长 stem 路径，也核混合序列的完整输入与两 C 路径一致性；这些控制与独立物理最优性证明不同。

## 有效熵与不可达状态的分离

修改集中在[共享状态域定义](<./primer3/src/libprimer3/thal_limits.h>)。两个 C 路径保留原来的 `H=0 / S=MinEntropy` 尚不可达格点、`H=+infinity` 禁止配对格点及选择/traceback 分支，只把有效累计熵与有限哨兵置于不相交域。NN 表、递推、优化目标、盐和浓度不变。

证明范围是本包固定默认表：8 类 `.ds` 的最大有限绝对标量 `M=4190`，`AT_S=6.9<M`，`abs(ILAS)=300/310.15<1`。非有限表项仍通过原来的焓可达性排除。逐分支新增项的绝对包络如下：

| 分支 | 新增结构熵项 |
|---|---|
| LSH/RSH 端点 | AT 加至多两个 dangling：3M |
| maxTM / maxTM2 stack | 一个 stack：M |
| 单碱基 bulge | loop 加 stack：2M |
| 多碱基 bulge | loop 加两端 AT：3M |
| 1×1 mismatch | 两个 stackmm：2M |
| 内部 loop（两个方向） | loop 加两个 terminal mismatch，加不超过30的 asymmetry：3M+30 |
| hairpin seed | loop 加 terminal/AT，加 tri/tetraloop：至多3M；大 loop 取原30项，不按其长度累计 |
| END5_1..4 / hairpin prefix | 已保存 prefix 加不相交 inner interval，另加 AT 和至多一个 dangling/terminal：2M |

双链索引严格单调，hairpin 内层严格收缩；END5 将 `[1,k]` prefix 与 `k` 之后的 inner interval 合并，不复制已消费碱基。总结构树可按新消费的碱基计费；上述每步至多3个表项和30 asymmetry，端点项随不相交结构增加。取总输入计费 `N<=2*THAL_MAX_SEQ`，每个碱基16份 `(M+30)` 并多留一个端点单位：

```text
B = 16 * (4190 + 30) * (2 * THAL_MAX_SEQ + 1)
cutoff = -2B
unreachable = -4B
```

`B` 大于全部有效持久状态及其端点/比较临时结构熵的绝对值；盐与浓度项不存入这些 DP 状态。有效 `S>=-B>-2B`；哨兵即使加最大正熵有效片段，`-4B+B=-3B` 仍小于 cutoff；多个哨兵相加只会更负。余量为 `B`，远大于 double 舍入，且保持原来的有限哨兵运算语义。任意自定义参数表不在此证明内；未来若开放该输入，应重新核定域。

## 改动与验证范围

本地维护修改是：共享技术上限/熵域、两个 C 入口的 loop 参数域拒绝、实际编译能力 API、准确维护版本，以及只构建所需绑定的标准构建元数据。原源码版权和授权保留，以上改动不代表上游发布。

[正式 native 测试](<../../services/algorithm-api/tests/test_long_thermo_engine.py>)核实际加载的扩展、原短例 ASCII 与 H/S/G/Tm、完整61/158/300及必要上界、真实长 hairpin、两 C 路径和域外拒绝。其 `maximum_two_input_domain` 是约160 MB矩阵的显式边界测试；普通回归可选排除，不能把排除后的单次结果称为包含该边界的整套验收：

```sh
uv run --locked pytest -q -s services/algorithm-api/tests/test_long_thermo_engine.py -k 'not maximum_two_input_domain'
```

具体执行结果和业务/UI验收统一放在[项目报告](<../../docs/REPORT.md>)；源码维护说明不替代实际加载/测试证据。
