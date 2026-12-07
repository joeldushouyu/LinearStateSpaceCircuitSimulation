# Environment for building and running the NPU designs. Source it from bash:
#
#   XRT_SETUP=/path/to/xrt/setup.sh IRON_VENV=/path/to/ironenv source NPUproject/env_setup.sh
#
# XRT_SETUP  XRT's setup.sh            (default /opt/xilinx/xrt/setup.sh)
# IRON_VENV  Python venv with the mlir_aie and llvm-aie wheels
#            (default <repo>/ironenv; see README "For running the npu code")

_repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
: "${XRT_SETUP:=/opt/xilinx/xrt/setup.sh}"
: "${IRON_VENV:=${_repo_dir}/ironenv}"

if [ ! -f "$XRT_SETUP" ]; then echo "env_setup.sh: XRT setup not found: $XRT_SETUP" >&2; return 1; fi
if [ ! -f "$IRON_VENV/bin/activate" ]; then echo "env_setup.sh: IRON venv not found: $IRON_VENV" >&2; return 1; fi

source "$XRT_SETUP" > /dev/null
source "$IRON_VENV/bin/activate"

_site="$(python -c 'import sysconfig; print(sysconfig.get_paths()["purelib"])')"
export MLIR_AIE_INSTALL_DIR="${_site}/mlir_aie"
export PEANO_INSTALL_DIR="${_site}/llvm-aie"
export PATH="${MLIR_AIE_INSTALL_DIR}/bin:${PATH}"
export PYTHONPATH="${MLIR_AIE_INSTALL_DIR}/python${PYTHONPATH:+:${PYTHONPATH}}"
export LD_LIBRARY_PATH="${MLIR_AIE_INSTALL_DIR}/lib:${XILINX_XRT}/lib${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
unset _repo_dir _site
