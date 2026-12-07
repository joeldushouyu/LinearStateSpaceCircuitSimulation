#
# This file is licensed under the Apache License v2.0 with LLVM Exceptions.
# See https://llvm.org/LICENSE.txt for license information.
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception
#
# Copyright (C) 2024, Advanced Micro Devices, Inc.
# Modified by Alfred
# mlir-aie source checkout (only used by the trace targets)
MlirDIR ?= $(or $(Mlir_DIR),$(MLIR_AIE_DIR),$(HOME)/mlir-aie)

TemplateRepoDir := $(or $(TemplateRepoDir),$(TEMPLATE_REPO_DIR),$(abspath $(dir $(realpath $(firstword $(MAKEFILE_LIST))))../../Template))
TemplaeHostDir := $(TemplateRepoDir)/host

# create a dynamic link of /common folder, 
# ENABLE_CHESSCC ?= 1
# AIETOOLS_DIR = /tools/ryzen_ai-1.4.0/vitis_aie_essentials

DEVICE ?= npu2
HOME_DIR := $(shell dirname $(realpath $(firstword $(MAKEFILE_LIST))))
CPP_REFERENCE_DIR := ${HOME_DIR}/../../cppReadCircuitDataLibrary
PYTHO_DIR = ${HOME_DIR}/../..
# modify child makefile variable
# Append to HOST_O_DIR or modify it
EXTRA_HEADERS = $(filter-out ${TemplaeHostDir}/typedef.hpp, $(wildcard ${TemplaeHostDir}/*.hpp))
EXTRA_SRCS =  $(filter-out ${TemplaeHostDir}/host.cpp, $(wildcard ${TemplaeHostDir}/*.cpp))


COPIED_HEADERS := $(notdir $(wildcard ${CPP_REFERENCE_DIR}/*.hpp))
COPIED_HEADERS_IN_HOST := $(addprefix ./host/,$(COPIED_HEADERS))

COPIED_SRCS = :=   $(notdir $(wildcard ${CPP_REFERENCE_DIR}/*.cpp))
COPIED_SRCS_IN_HOST := $(addprefix ./host/,$(COPIED_SRCS))


EXCLUDE_CPP_FILES := ${CPP_REFERENCE_DIR}/circuitSimulation.cpp ${CPP_REFERENCE_DIR}/hdf5_reader.cpp  ${CPP_REFERENCE_DIR}/test.cpp
CPP_FILES_TO_COPY := $(filter-out $(EXCLUDE_CPP_FILES), $(wildcard ${CPP_REFERENCE_DIR}/*.cpp))



include $(TemplateRepoDir)/makefiles/common.mk
# Kernel makefile
include $(TemplateRepoDir)/makefiles/kernel.mk

# Bitstream makefile
include $(TemplateRepoDir)/makefiles/bitstream.mk
include $(TemplateRepoDir)/makefiles/mlir_bitstream.mk

# # Host makefile
# include $(TemplateRepoDir)/makefiles/host.mk
# # overide child 
# HOST_SRCDIR := ${HOME_DIR}/host
# HOST_HEADERS = $(wildcard ${HOST_SRCDIR}/*.hpp)
# HOST_SRCS = $(wildcard ${HOST_SRCDIR}/*.cpp)
# HOST_HEADERS := $(HOST_HEADERS) $(EXTRA_HEADERS)
# HOST_SRCS := $(HOST_SRCS) $(EXTRA_SRCS)

colshift ?= $(if $(filter npu,$(devicename)),1,0)

# Override child
HOST_SRCDIR := ${HOME_DIR}/host

# Print HOST_SRCDIR for debugging
$(info HOST_SRCDIR = $(HOST_SRCDIR))

HOST_HEADERS = $(wildcard ${HOST_SRCDIR}/*.hpp)
HOST_SRCS = $(wildcard ${HOST_SRCDIR}/*.cpp)

# Print HOST_HEADERS and HOST_SRCS before adding EXTRA_HEADERS and EXTRA_SRCS
$(info HOST_HEADERS (before EXTRA) = $(HOST_HEADERS))
$(info HOST_SRCS (before EXTRA) = $(HOST_SRCS))

override HOST_HEADERS := $(HOST_HEADERS) $(EXTRA_HEADERS)
override HOST_SRCS := $(HOST_SRCS) $(EXTRA_SRCS)

# Print HOST_HEADERS and HOST_SRCS after adding EXTRA_HEADERS and EXTRA_SRCS
$(info HOST_HEADERS (after EXTRA) = $(HOST_HEADERS))
$(info HOST_SRCS (after EXTRA) = $(HOST_SRCS))
CXXFLAGS += -I$(TemplaeHostDir)
CXXFLAGS += -I$(TemplateRepoDir)/common


EIGEN_INCLUDE ?= /usr/include/eigen3
JSON_INCLUDE ?= /usr/include/nlohmann
CXXFLAGS += -I${CPP_REFERENCE_DIR}/../highfive/include -I/usr/include/hdf5/serial -I$(EIGEN_INCLUDE) -I$(JSON_INCLUDE)

$(info CXXFLAGS (after EXTRA) = $(CXXFLAGS))

LDFLAGS += -L/usr/lib/x86_64-linux-gnu/hdf5/serial
LIBS += -lhdf5_cpp -lhdf5

include $(TemplateRepoDir)/makefiles/host.mk


CXX_HOST_TEST = g++
CXXFLAGS_HOST_TEST = -std=c++17 -Wall -O2
TARGET_HOST_TEST = test_host
SRC_TEST = test.cpp kernel/circuitSimulation.cc

.PHONY: test_host_run


.PHONY: run all kernel link bitstream host clean instructions route
all: config_stage ${XCLBIN_TARGETS} ${INSTS_TARGETS} ${HOST_C_TARGET}



${TARGET_HOST_TEST}: ${SRC_TEST}
	$(CXX_HOST_TEST) $(CXXFLAGS_HOST_TEST) -o $@ $^
test_host_run: ${TARGET_HOST_TEST}
	./${TARGET_HOST_TEST}

clean_test:
	-@rm -f ${TARGET_HOST_TEST}


clean:clean_test 
	-@rm -rf build 
	-@rm -rf log
	-@rm -rf *.exe
	-@rm -rf trace*
	-@rm -rf circutSimulation.json
	-@rm -rf route.json
	-@rm -rf generated.txt
	-@rm -rf route*.txt
	-@rm -f $(TARGET_HOST_TEST)
	-@rm -f ./npuSim.csv
	
clean_config:
	-@rm -f ./iron/final_config.json
	-@rm -f  ./Metadata_half_bridge_llc_2.h5
	-@rm -f  ./Metadata_half_bridge_llc_0.4.h5
	-@rm -f  ./Metadata_half_bridge_llc_0.04.h5
	-@rm -f  ./Metadata_half_bridge_llc_0.004.h5
	-@rm -f ./host/circuitConfig.hpp
	-@rm -f ./kernel/circuitConfig.hpp
	-@rm -f ${COPIED_HEADERS_IN_HOST}
	-@rm -f ${COPIED_SRCS_IN_HOST}
	-@rm -f ./kernel/circuitSimCore.hpp
	-@rm -f ./kernel/common_macro.hpp

config_stage:
	${clean}
	${clean_config}
	ln -sfr ${CPP_REFERENCE_DIR}/final_config.json ./iron/final_config.json
	ln -sfr ${PYTHO_DIR}/Metadata_half_bridge_llc_2.h5         ./Metadata_half_bridge_llc_2.h5
	ln -sfr ${PYTHO_DIR}/Metadata_half_bridge_llc_0.4.h5        ./Metadata_half_bridge_llc_0.4.h5
	ln -sfr ${PYTHO_DIR}/Metadata_half_bridge_llc_0.04.h5       ./Metadata_half_bridge_llc_0.04.h5
	ln -sfr ${PYTHO_DIR}/Metadata_half_bridge_llc_0.004.h5      ./Metadata_half_bridge_llc_0.004.h5   
	ln -sfr ${CPP_REFERENCE_DIR}/circuitConfig.hpp  ./host/circuitConfig.hpp
	ln -sfr ${CPP_REFERENCE_DIR}/circuitConfig.hpp  ./kernel/circuitConfig.hpp
	for f in ${CPP_FILES_TO_COPY}; do ln -sfr $$f ./host/; done
	for f in ${CPP_REFERENCE_DIR}/*.hpp; do ln -sfr $$f ./host/; done
	ln -sfr  ${CPP_REFERENCE_DIR}/circuitSimCore.hpp ./kernel/circuitSimCore.hpp
	ln -sfr ${CPP_REFERENCE_DIR}/common_macro.hpp ./kernel/common_macro.hpp



kernel: ${KERNEL_OBJS} 


instructions: ${INSTS_TARGETS}


link: ${MLIR_TARGET} 


bitstream: ${XCLBIN_TARGETS} 


host: ${HOST_C_TARGET} 


clean_host:
	-@rm -rf build/host

ARGS ?= Metadata_half_bridge_llc_0.004.h5 ${HOME_DIR}/build/xclbins/mv.xclbin ${HOME_DIR}/build/insts/mv.txt
run: ${HOST_C_TARGET} ${XCLBIN_TARGETS} ${INSTS_TARGETS}
	./${HOST_C_TARGET} $(ARGS) | tee out.log
	
	-@rm -f  ${CPP_REFERENCE_DIR}/npuSim.csv
	cp -f ./npuSim.csv ${CPP_REFERENCE_DIR}/npuSim.csv
# compare the generated.txt with the insts, if not the same, say error
# @if diff -q generated.txt ${INSTS_TARGETS}; then \
# 	echo "PASS"; \
# else \
# 	echo "FAIL"; \
# 	exit 1; \
# fi


route: ${IRON_BOTH_MLIR_TARGET}
	aie-opt --aie-create-pathfinder-flows --aie-find-flows ${<} | aie-translate --aie-flows-to-json > route.json
	python ${TemplateRepoDir}/visualize.py -j route.json



trace: trace.txt
	${MlirDIR}/programming_examples/utils/parse_trace.py --input trace.txt --mlir build/mlir/mv.mlir --colshift ${colshift} --output circutSimulation.json
	${MlirDIR}/programming_examples/utils/get_trace_summary.py --input circutSimulation.json
