# Host stuff
HOST_SRCDIR := ${HOME_DIR}/host
HOST_O_DIR := build/host
HOST_C_TARGET := run.exe

HOST_HEADERS = $(wildcard ${HOST_SRCDIR}/*.hpp)
HOST_SRCS = $(wildcard ${HOST_SRCDIR}/*.cpp)

NPU_UTILS_SRCS = ${HOME_DIR}/common/npu_utils.cpp
NPU_INSTR_UTILS_SRCS = ${HOME_DIR}/common/npu_instr_utils.cpp
NPU_UTILS_HEADERS = ${HOME_DIR}/common/npu_utils.hpp
NPU_UTILS_HEADERS += ${HOME_DIR}/common/vector_view.hpp
NPU_INSTR_UTILS_HEADERS += ${HOME_DIR}/common/debug_utils.hpp
NPU_INSTR_UTILS_HEADERS += ${HOME_DIR}/common/npu_instr_utils.hpp
NPU_INSTR_UTILS_HEADERS += ${wildcard ${HOME_DIR}/common/instr_utils/*.hpp}
NPU_UTILS_OBJS = ${HOST_O_DIR}/npu_utils.o
NPU_INSTR_UTILS_OBJS = ${HOST_O_DIR}/npu_instr_utils.o
HOST_OBJS = $(patsubst $(HOST_SRCDIR)/%.cpp,$(HOST_O_DIR)/%.o,$(HOST_SRCS))

HOST_DEPS = $(HOST_OBJS:.o=.d)
NPU_UTILS_DEPS = $(NPU_UTILS_OBJS:.o=.d)
NPU_INSTR_UTILS_DEPS = $(NPU_INSTR_UTILS_OBJS:.o=.d)
VERBOSE := 0

# Host compiler and XRT install (setup.sh of XRT exports XILINX_XRT)
CXX := $(or $(HOST_CXX),g++)
XRT_DIR ?= $(or $(XILINX_XRT),/opt/xilinx/xrt)
ifeq ($(DEVICE),npu1)
	CXXFLAGS += -c
	CXXFLAGS += -std=c++23
	CXXFLAGS += -ggdb
	CXXFLAGS += -I${XRT_DIR}/include -I${XRT_DIR}/include/xrt
	CXXFLAGS += -I/usr/include/boost
	CXXFLAGS += -I${HOME_DIR}/host
	CXXFLAGS += -I${HOME_DIR}/common
	CXXFLAGS += -MMD -MP
	CXXFLAGS += -DVERBOSE=$(VERBOSE)

	LDFLAGS += -lm
	LDFLAGS += -L${XRT_DIR}/lib
	LDFLAGS += -Wl,-rpath,${XRT_DIR}/lib
	LDFLAGS += -lxrt_coreutil
	LDFLAGS += -lboost_program_options -lboost_filesystem
else ifeq ($(DEVICE),npu2)
	CXXFLAGS += -c
	CXXFLAGS += -std=c++23
	CXXFLAGS += -ggdb
	CXXFLAGS += -I${XRT_DIR}/include -I${XRT_DIR}/include/xrt
	CXXFLAGS += -I/usr/include/boost
	CXXFLAGS += -I${HOME_DIR}/host
	CXXFLAGS += -I${HOME_DIR}/common
	CXXFLAGS += -MMD -MP
	CXXFLAGS += -DVERBOSE=$(VERBOSE)
	LDFLAGS += -lm
	LDFLAGS += -L${XRT_DIR}/lib
	LDFLAGS += -Wl,-rpath,${XRT_DIR}/lib
	LDFLAGS += -lxrt_coreutil
	LDFLAGS += -lboost_program_options -lboost_filesystem
endif



${HOST_C_TARGET}: ${HOST_OBJS} ${NPU_UTILS_OBJS} ${NPU_INSTR_UTILS_OBJS}
	mkdir -p ${HOST_O_DIR}
	echo ${HOST_OBJS}
	$(CXX) -o "$@" $(+) $(LDFLAGS) ${LIBS}

$(HOST_O_DIR)/%.o: $(HOST_SRCDIR)/%.cpp
	-@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -o "$@" "$<"

$(HOST_O_DIR)/npu_utils.o: $(NPU_UTILS_SRCS)
	-@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -o "$@" "$<"

$(HOST_O_DIR)/npu_instr_utils.o: $(NPU_INSTR_UTILS_SRCS) $(NPU_INSTR_UTILS_HEADERS)
	-@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -o "$@" "$<"

-include $(HOST_DEPS)
-include $(NPU_UTILS_DEPS)
-include $(NPU_INSTR_UTILS_DEPS)